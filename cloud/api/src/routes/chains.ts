import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { type Context, holdAccount, parse, Refusal, requireSession, type Session } from "../app.js";
import { bytes, type Db } from "../db.js";
import { canonicalBase64, sha256 } from "../crypto.js";
import { type Blob, blobSchema, type ChainHead, type DeviceList, deviceListSchema, deviceListSignedBytes, MiB, type RecoveryKit, vaultLinkSignedBytes } from "../formats.js";
import { Purpose, verifySigned } from "../signatures.js";

/** What one read returns at most, in bytes (always at least one version). */
const readBytes = 8 * MiB;

type Table = "vault_versions" | "device_lists";

/** What the server checks of a version of either chain. */
interface Link {
  accountID: string;
  version: number;
  previousHash: string;
  epoch: number;
  signerID: string;
  signature: string;
  signedBytes: Buffer;
  /** Where the other chain stood when this was written. */
  other: ChainHead;
  /** The recovery kit a device list names. */
  kit?: RecoveryKit;
}

interface Chain {
  table: Table;
  path: string;
  field: string;
  schema: z.ZodType<Blob | DeviceList>;
  link: (item: never) => Link;
  purpose: string;
  bodyLimit: number;
  /** The chain its versions name the head of, and what to call it in an answer. */
  other: { table: Table; name: "list" | "vault" };
}

export const vaultChain: Chain = {
  table: "vault_versions", path: "/vault", field: "blob", schema: blobSchema, purpose: Purpose.blob, bodyLimit: 48 * MiB,
  link: ({ link }: Blob) => ({ ...link, epoch: link.list.epoch, signerID: link.deviceID, signedBytes: vaultLinkSignedBytes(link), other: link.list }),
  other: { table: "device_lists", name: "list" },
};

export const listChain: Chain = {
  table: "device_lists", path: "/devices", field: "list", schema: deviceListSchema, purpose: Purpose.deviceList, bodyLimit: 2 * MiB,
  link: (list: DeviceList) => ({ ...list, epoch: list.keyEpoch, signedBytes: deviceListSignedBytes(list), other: list.vault }),
  other: { table: "vault_versions", name: "vault" },
};

/**
 * The vault's versions and the device list, each a chain (see `append` for what is taken). Devices
 * check all of it again themselves; the server keeps it honest for them and keeps anyone with only
 * a session token from writing.
 */
export async function chainRoutes(app: FastifyInstance, ctx: Context): Promise<void> {
  for (const chain of [vaultChain, listChain]) {
    app.get(chain.path, async (request) => {
      const session = requireSession(request);
      const query = parse(pageQuery, request.query);
      const page = await readPage(ctx.db, chain, session.accountID, query);
      // Asking for what follows N says this device holds N (never past the head): the vault
      // versions before what every device holds can go.
      if (chain.table === "vault_versions") {
        await ctx.db.query("UPDATE devices SET vault_seen = GREATEST(vault_seen, $3) WHERE account_id = $1 AND device_id = $2", [
          session.accountID, session.deviceID, Math.min(query.after, page.head.version),
        ]);
      }
      return page;
    });

    app.post(chain.path, { bodyLimit: chain.bodyLimit }, async (request) => {
      const session = requireSession(request);
      const item = parse(z.object({ [chain.field]: chain.schema }), request.body)[chain.field]!;
      return ctx.db.transaction(async (db) => {
        await holdAccount(db, session);
        return { head: await append(db, ctx, session, chain, item) };
      });
    });
  }
}

/** What follows version `after`, at most `limit` of them. */
export const pageQuery = z.object({ after: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(50).default(20) });

/** The head, and a chain's versions in order, until the next would pass the read's size (the first always fits). */
export async function readPage(db: Db, chain: Chain, accountID: string, { after, limit }: z.infer<typeof pageQuery>): Promise<{ head: ChainHead } & Record<string, unknown>> {
  const head = await headOf(db, chain.table, accountID);
  const rows = await db.query<{ body: string }>(
    `SELECT body FROM (
       SELECT version, body, size, sum(size) OVER (ORDER BY version) - size AS before
       FROM ${chain.table} WHERE account_id = $1 AND version > $2 ORDER BY version LIMIT $3
     ) page WHERE before = 0 OR before + size <= $4 ORDER BY version`,
    [accountID, after, limit, readBytes],
  );
  return { head, [`${chain.field}s`]: rows.map((row) => JSON.parse(row.body)) };
}

/**
 * Takes `item` as the next version of its chain, inside a transaction holding the account, or
 * refuses it. It must be the next one and name where the other chain stands (`checkNext`), at its
 * list's epoch for the vault; and be signed by the device whose session sends it with the key it
 * proved at sign-in. A list may be signed by the account's recovery kit instead (a new device,
 * signed in, getting itself trusted). It keeps the epoch and the kit, or, as a rotation's own and
 * only there (`rotating`), has the next epoch and another kit, which the kit can't sign. (A
 * rotation may bring a list before its own: `adding`.)
 */
export async function append(db: Db, ctx: Context, session: Session, chain: Chain, item: Blob | DeviceList, part?: "adding" | "rotating"): Promise<ChainHead> {
  const rotating = part === "rotating";
  const link = chain.link(item as never);
  if (link.accountID.toLowerCase() !== session.accountID) throw new Refusal(400, "otherAccount");
  const kit = link.kit && (await kitOf(db, session.accountID));
  if (link.kit && !kit) throw new Error("An account without a device list");
  const signer = link.signerID.toLowerCase();
  const byKit = kit !== undefined && signer === kit.kitID.toLowerCase();
  const signingKey = byKit ? canonicalBase64(kit.signingKey)! : signer === session.deviceID ? session.signingKey : null;
  if (!signingKey || !verifySigned(chain.purpose, link.signedBytes, canonicalBase64(link.signature)!, signingKey)) {
    throw new Refusal(403, "notSignedByThisDevice");
  }
  const head = await checkNext(db, session.accountID, chain, item);
  if (kit && link.kit) {
    if (link.epoch !== head.epoch + (rotating ? 1 : 0)) throw new Refusal(400, "wrongEpoch");
    const kept = link.kit.kitID.toLowerCase() === kit.kitID.toLowerCase() && link.kit.signingKey === kit.signingKey;
    if (!(rotating ? !byKit && link.kit.signingKey !== kit.signingKey : kept)) throw new Refusal(400, "wrongKit");
  }
  // (The head goes too once this one replaces it; refused, the transaction puts it all back.)
  if (chain.table === "vault_versions") await pruneVault(db, session.accountID, link.version);
  const text = JSON.stringify(item);
  if (kit && !part) await checkListRoom(db, ctx, session.accountID, head.epoch, text.length, byKit);
  await checkQuota(db, ctx, session.accountID, text.length, part ? extraRoom.rotation : byKit ? extraRoom.kit : 0);
  const hash = sha256(link.signedBytes);
  await db.query(`INSERT INTO ${chain.table} (account_id, version, hash, key_epoch, sender_id, other_version, size, body) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, [
    session.accountID, link.version, hash, link.epoch, session.deviceID, link.other.version, text.length, text,
  ]);
  // The device that wrote it holds it.
  if (chain.table === "vault_versions") {
    await db.query("UPDATE devices SET vault_seen = $3 WHERE account_id = $1 AND device_id = $2", [session.accountID, session.deviceID, link.version]);
  }
  return { version: link.version, hash: hash.toString("base64"), epoch: link.epoch };
}

/**
 * Where `item`'s chain stands, once it is the next one there (its number one up, naming the hash
 * of the one before) and names where the other chain stands, so the two have one order. Two devices
 * writing at once can't both win: the second is told both heads, reads what it missed and writes
 * again.
 */
export async function checkNext(db: Db, accountID: string, chain: Chain, item: Blob | DeviceList): Promise<ChainHead> {
  const link = chain.link(item as never);
  const head = await headOf(db, chain.table, accountID);
  const other = await headOf(db, chain.other.table, accountID);
  const follows = link.version === head.version + 1 && link.previousHash === head.hash
    && link.other.version === other.version && link.other.hash === other.hash && link.other.epoch === other.epoch;
  if (!follows) throw new Refusal(409, "notNext", { head, [chain.other.name]: other });
  return head;
}

/**
 * Drops the vault versions no device needs any more: those before the one every registered device
 * holds or has gone past (a device walks only what follows it), never the head. That one stays: it
 * is where a rotation goes back to when no device takes what came after. So may be any that a list
 * since the last change of keys names, which stay too: a stolen device that is the only one left
 * can't write until the last good one goes. A device that never comes back holds them all until it
 * is removed.
 */
async function pruneVault(db: Db, accountID: string, headVersion: number): Promise<void> {
  await db.query(
    `DELETE FROM vault_versions WHERE account_id = $1 AND version < $2
       AND version < (SELECT COALESCE(min(vault_seen), 0) FROM devices WHERE account_id = $1)
       AND version NOT IN (SELECT other_version FROM device_lists WHERE account_id = $1
         AND key_epoch = (SELECT max(key_epoch) FROM device_lists WHERE account_id = $1))`,
    [accountID, headVersion],
  );
}

/**
 * Where a chain stands. The order names the table's column: a bare `version` would be the text
 * selected here, which puts 9 after 10 and would stop every chain at its tenth version.
 */
export async function headOf(db: Db, table: Table, accountID: string): Promise<ChainHead> {
  const [row] = await db.query<{ version: string; hash: unknown; key_epoch: string }>(
    `SELECT version::text, hash, key_epoch::text FROM ${table} WHERE account_id = $1 ORDER BY ${table}.version DESC LIMIT 1`,
    [accountID],
  );
  return row
    ? { version: Number(row.version), hash: bytes(row.hash).toString("base64"), epoch: Number(row.key_epoch) }
    : { version: 0, hash: Buffer.alloc(32).toString("base64"), epoch: 0 };
}

/** The recovery kit in use: the one the newest device list names (every account has a list from its start; none, no account). */
export async function kitOf(db: Db, accountID: string): Promise<RecoveryKit | undefined> {
  const [row] = await db.query<{ body: string }>("SELECT body FROM device_lists WHERE account_id = $1 ORDER BY version DESC LIMIT 1", [accountID]);
  return row && (JSON.parse(row.body) as DeviceList).kit;
}

/**
 * How far past its quota an account may go, as a part of it. A device that filled it can still be
 * removed, whoever else is far behind. And someone who lost every device can still get a new one
 * trusted, with room left for the removal even if a stolen one has the recovery kit too.
 */
export const extraRoom = { rotation: 1 / 4, kit: 1 / 32 };

/** How much of the quota the lists since the last change of keys may take, rotations aside. */
const listRoom = 1 / 8;

/**
 * Refuses a device list once those since the last change of keys fill their part of the quota.
 * Lists are never dropped, since a new device reads them all: without this, a stolen device could
 * leave the account full of them, with no room for the vault even once it is removed.
 */
async function checkListRoom(db: Db, ctx: Context, accountID: string, epoch: number, adding: number, byKit: boolean): Promise<void> {
  const [row] = await db.query<{ used: string }>("SELECT COALESCE(sum(size), 0)::text AS used FROM device_lists WHERE account_id = $1 AND key_epoch = $2", [accountID, epoch]);
  if (Number(row!.used) + adding > ctx.config.quotaBytes * (listRoom + (byKit ? extraRoom.kit : 0))) throw new Refusal(413, "quotaReached");
}

/** Refuses what would take the account past its quota, and `extra` of it (`extraRoom`). Call inside a transaction holding the account. */
export async function checkQuota(db: Db, ctx: Context, accountID: string, adding: number, extra: number): Promise<void> {
  const [row] = await db.query<{ used: string }>(
    `SELECT (COALESCE((SELECT sum(size) FROM vault_versions WHERE account_id = $1), 0)
           + COALESCE((SELECT sum(size) FROM device_lists WHERE account_id = $1), 0)
           + COALESCE((SELECT sum(size) FROM deliveries WHERE account_id = $1), 0))::text AS used`,
    [accountID],
  );
  if (Number(row?.used ?? 0) + adding > ctx.config.quotaBytes * (1 + extra)) throw new Refusal(413, "quotaReached");
}
