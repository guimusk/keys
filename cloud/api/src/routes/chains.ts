import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { type Context, holdAccount, parse, Refusal, requireSession, type Session, signedIn } from "../app.js";
import { bytes, type Db } from "../db.js";
import { canonicalBase64, sha256 } from "../crypto.js";
import { type Blob, blobSchema, type ChainHead, type DeviceList, deviceListSchema, deviceListSignedBytes, MiB, type RecoveryKit, type VaultLink, vaultLinkSignedBytes } from "../formats.js";
import { whatGoes } from "../history.js";
import { Purpose, verifySigned } from "../signatures.js";

/** What one read of the device lists returns at most, in bytes (always at least one). */
const readBytes = 8 * MiB;

export type Table = "vault_versions" | "device_lists";

/** What the server checks of a version of either chain. */
interface Link {
  accountID: string;
  version: number;
  previousHash: string;
  epoch: number;
  signerID: string;
  signature: string;
  signedBytes: Uint8Array;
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
  /** What is kept of one, by column: a vault version's contents apart, since they go in time. */
  stored: (item: never, session: Session) => { body: string; sealed?: string; sender_key?: Uint8Array };
  purpose: string;
  bodyLimit: number;
  /** The chain its versions name the head of, and what to call it in an answer. */
  other: { table: Table; name: "list" | "vault" };
}

export const vaultChain: Chain = {
  table: "vault_versions", path: "/vault", field: "blob", schema: blobSchema, purpose: Purpose.blob, bodyLimit: 48 * MiB,
  link: ({ link }: Blob) => ({ ...link, epoch: link.list.epoch, signerID: link.deviceID, signedBytes: vaultLinkSignedBytes(link), other: link.list }),
  stored: ({ link, sealed }: Blob, { signingKey }: Session) => ({ body: JSON.stringify(link), sealed, sender_key: signingKey }),
  other: { table: "device_lists", name: "list" },
};

export const listChain: Chain = {
  table: "device_lists", path: "/devices", field: "list", schema: deviceListSchema, purpose: Purpose.deviceList, bodyLimit: 2 * MiB,
  link: (list: DeviceList) => ({ ...list, epoch: list.keyEpoch, signedBytes: deviceListSignedBytes(list), other: list.vault }),
  stored: (list: DeviceList) => ({ body: JSON.stringify(list) }),
  other: { table: "vault_versions", name: "vault" },
};

/**
 * The vault's versions and the device list, each a chain (see `append` for what is taken). Devices
 * check all of it again themselves; the server keeps it honest for them and keeps anyone with only
 * a session token from writing.
 */
export async function chainRoutes(app: FastifyInstance, ctx: Context): Promise<void> {
  app.get("/devices", async (request) => readLists(ctx.db, requireSession(request).accountID, parse(pageQuery, request.query)));

  /**
   * The links of the versions after N, whole however old they are, and which of them still have
   * their contents. The contents are asked for one version at a time: catching up takes only the
   * newest one's.
   */
  app.get("/vault", async (request) => {
    const { accountID } = requireSession(request), { after, limit } = parse(linksQuery, request.query);
    const head = await headOf(ctx.db, "vault_versions", accountID);
    const rows = await ctx.db.query<{ body: string; kept: boolean }>(
      "SELECT body, sealed IS NOT NULL AS kept FROM vault_versions WHERE account_id = $1 AND version > $2 ORDER BY version LIMIT $3", [accountID, after, limit],
    );
    const links = rows.map((row) => JSON.parse(row.body) as VaultLink);
    return { head, links, kept: links.filter((_, i) => rows[i]!.kept).map((link) => link.version) };
  });

  app.get("/vault/:version", async (request) => {
    const { accountID } = requireSession(request), { version } = parse(z.object({ version: z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER) }), request.params);
    const [row] = await ctx.db.query<{ body: string; sealed: string }>("SELECT body, sealed FROM vault_versions WHERE account_id = $1 AND version = $2 AND sealed IS NOT NULL", [accountID, version]);
    if (!row) throw new Refusal(404, "notKept");
    return { blob: { link: JSON.parse(row.body), sealed: row.sealed } };
  });

  for (const chain of [vaultChain, listChain]) {
    app.post(chain.path, { bodyLimit: chain.bodyLimit, preParsing: signedIn }, async (request) => {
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

/** The same for the vault's links, which weigh well under a kilobyte each. */
const linksQuery = pageQuery.extend({ limit: z.coerce.number().int().min(1).max(1000).default(1000) });

/** The head, and the device lists in order, until the next would pass the read's size (the first always fits). */
export async function readLists(db: Db, accountID: string, { after, limit }: z.infer<typeof pageQuery>): Promise<{ head: ChainHead; lists: DeviceList[] }> {
  const head = await headOf(db, "device_lists", accountID);
  const rows = await db.query<{ body: string }>(
    `SELECT body FROM (
       SELECT version, body, size, sum(size) OVER (ORDER BY version) - size AS before
       FROM device_lists WHERE account_id = $1 AND version > $2 ORDER BY version LIMIT $3
     ) page WHERE before = 0 OR before + size <= $4 ORDER BY version`,
    [accountID, after, limit, readBytes],
  );
  return { head, lists: rows.map((row) => JSON.parse(row.body)) };
}

/**
 * Takes `item` as the next version of its chain, inside a transaction holding the account, or
 * refuses it. It must be the next one and name where the other chain stands (`checkNext`), at its
 * list's epoch for the vault; and be signed by the device whose session sends it with the key it
 * proved at sign-in. A list may be signed by the account's recovery kit instead (a new device,
 * signed in, getting itself trusted). It keeps the epoch and the kit, or, as a rotation's own and
 * only there (`rotating`), has the next epoch and a kit never used before, which the kit can't sign.
 * (A rotation may bring a list before its own: `adding`.)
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
    if (!(rotating ? !byKit && !(await kitKeys(db, session.accountID)).includes(link.kit.signingKey) : kept)) throw new Refusal(400, "wrongKit");
  }
  const hash = sha256(link.signedBytes), stored = chain.stored(item as never, session);
  const row = {
    account_id: session.accountID, version: link.version, hash, key_epoch: link.epoch, sender_id: session.deviceID, other_version: link.other.version,
    size: stored.body.length, created_at: ctx.now(), ...stored,
  };
  const columns = Object.keys(row);
  await db.query(`INSERT INTO ${chain.table} (${columns.join(", ")}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")})`, Object.values(row));
  if (!part) await checkChainRoom(db, ctx, session.accountID, chain, link.epoch, byKit);
  await makeRoom(db, ctx, session.accountID, part ? extraRoom.rotation : byKit ? extraRoom.kit : 0);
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
 * The signing key of every recovery kit the account ever had: a device removed may know any of them.
 * One list of each epoch says it, since the kit changes with the keys and only then.
 */
async function kitKeys(db: Db, accountID: string): Promise<string[]> {
  const rows = await db.query<{ key: string }>(
    `SELECT body::json -> 'kit' ->> 'signingKey' AS key FROM device_lists
     JOIN (SELECT min(version) AS version FROM device_lists WHERE account_id = $1 GROUP BY key_epoch) firsts USING (version) WHERE account_id = $1`,
    [accountID],
  );
  return rows.map((row) => row.key);
}

/**
 * How far past its quota an account may go, as a part of it. A device that filled it can still be
 * removed, whoever else is far behind. And someone who lost every device can still get a new one
 * trusted, with room left for the removal even if a stolen one has the recovery kit too.
 */
export const extraRoom = { rotation: 1 / 4, kit: 1 / 32 };

/** How much of the quota the device lists since the last change of keys may take, and the vault's links as much again. Neither is ever dropped. */
const chainRoom = 1 / 8;

/** How much of it the contents of the vault's older versions may take. */
const historyRoom = 1 / 2;

/**
 * Refuses a device list, or a vault version, once those since the last change of keys fill their
 * part of the quota. Lists and links are never dropped, since a device new or far behind reads them
 * all: without this, a stolen device could fill the account with them, and push out what the vault's
 * older versions held. (Not for a rotation, which begins the count again.)
 */
async function checkChainRoom(db: Db, ctx: Context, accountID: string, chain: Chain, epoch: number, byKit: boolean): Promise<void> {
  const [row] = await db.query<{ used: string }>(`SELECT sum(size)::text AS used FROM ${chain.table} WHERE account_id = $1 AND key_epoch = $2`, [accountID, epoch]);
  if (Number(row!.used) > ctx.config.quotaBytes * (chainRoom + (byKit ? extraRoom.kit : 0))) throw new Refusal(413, "quotaReached");
}

/**
 * Keeps the account within its quota once something was written, or refuses it when that takes more
 * than the quota and `extra` of it (`extraRoom`). What older versions of the vault held gives way
 * first (`whatGoes`), so nothing is ever refused for the history. Call inside a transaction holding
 * the account.
 */
export async function makeRoom(db: Db, ctx: Context, accountID: string, extra: number): Promise<void> {
  const quota = ctx.config.quotaBytes;
  const rows = await db.query<{ version: string; sender: string; present: boolean; created_at: Date | string; size: number }>(
    `SELECT version::text, encode(sender_key, 'hex') AS sender, sender_key IN (SELECT signing_key FROM devices WHERE account_id = $1) AS present, created_at, octet_length(sealed) AS size
     FROM vault_versions WHERE account_id = $1 AND sealed IS NOT NULL ORDER BY vault_versions.version`, [accountID],
  );
  const kept = rows.map(({ created_at, ...row }) => ({ ...row, version: Number(row.version), at: new Date(created_at).getTime() }));
  const rest = (await staysFor(db, accountID)) + (kept.at(-1)?.size ?? 0);
  if (rest > quota * (1 + extra)) throw new Refusal(413, "quotaReached");
  const gone = whatGoes(kept, Math.min(quota * historyRoom, quota - rest), ctx.now().getTime());
  if (gone.length > 0) await db.query("UPDATE vault_versions SET sealed = NULL WHERE account_id = $1 AND version = ANY($2::bigint[])", [accountID, gone]);
}

/**
 * The bytes an account takes that can't give way, the vault's newest contents aside: the lists and
 * links since the last change of keys, and the keys it sent. Those from before it stay too, and
 * don't count: nothing ever frees them, so a device that filled its part of the quota each time
 * would leave the account full for good. What bounds them is how often the keys can change.
 */
async function staysFor(db: Db, accountID: string): Promise<number> {
  const [row] = await db.query<{ used: string }>(
    `SELECT (COALESCE((SELECT sum(size) FROM vault_versions WHERE account_id = $1 AND key_epoch = newest.key_epoch), 0)
           + COALESCE((SELECT sum(size) FROM device_lists WHERE account_id = $1 AND key_epoch = newest.key_epoch), 0)
           + COALESCE((SELECT sum(size) FROM deliveries WHERE account_id = $1), 0))::text AS used
     FROM (SELECT key_epoch FROM device_lists WHERE account_id = $1 ORDER BY version DESC LIMIT 1) newest`,
    [accountID],
  );
  return Number(row!.used);
}
