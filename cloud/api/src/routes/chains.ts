import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { type Context, parse, Refusal, requireSession } from "../app.js";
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

const chains: Chain[] = [
  {
    table: "vault_versions", path: "/vault", field: "blob", schema: blobSchema, purpose: Purpose.blob, bodyLimit: 48 * MiB,
    link: ({ link }: Blob) => ({ ...link, epoch: link.list.epoch, signerID: link.deviceID, signedBytes: vaultLinkSignedBytes(link), other: link.list }),
    other: { table: "device_lists", name: "list" },
  },
  {
    table: "device_lists", path: "/devices", field: "list", schema: deviceListSchema, purpose: Purpose.deviceList, bodyLimit: 2 * MiB,
    link: (list: DeviceList) => ({ ...list, epoch: list.keyEpoch, signedBytes: deviceListSignedBytes(list), other: list.vault }),
    other: { table: "vault_versions", name: "vault" },
  },
];

/**
 * The vault's versions and the device list, each a chain: a version is taken only if it is the
 * next one (its number one up, naming the hash of the one before) and names where the other chain
 * stands, so the two have one order; at its list's epoch for the vault, at the same epoch or the
 * next for a list; and signed by the device whose session sends it with the key it proved at
 * sign-in. A list may be signed by the account's recovery kit instead (a new device, signed in,
 * getting itself trusted), and changes the kit exactly when it changes the epoch. Two devices
 * writing at once can't both win: the second is told both heads, reads what it missed and writes
 * again. Devices check all of this again themselves; the server keeps it honest for them and keeps
 * anyone with only a session token from writing.
 */
export async function chainRoutes(app: FastifyInstance, ctx: Context): Promise<void> {
  for (const chain of chains) {
    app.get(chain.path, async (request) => {
      const session = requireSession(request);
      const query = parse(z.object({ after: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(50).default(20) }), request.query);
      const head = await headOf(ctx.db, chain.table, session.accountID);
      // Asking for what follows N says this device holds N (never past the head): older vault
      // versions every device has gone past can go.
      if (chain.table === "vault_versions") {
        await ctx.db.query("UPDATE devices SET vault_seen = GREATEST(vault_seen, $3) WHERE account_id = $1 AND device_id = $2", [
          session.accountID, session.deviceID, Math.min(query.after, head.version),
        ]);
      }
      // Versions in order, until the next would pass the read's size (the first always fits).
      const rows = await ctx.db.query<{ body: string }>(
        `SELECT body FROM (
           SELECT version, body, size, sum(size) OVER (ORDER BY version) - size AS before
           FROM ${chain.table} WHERE account_id = $1 AND version > $2 ORDER BY version LIMIT $3
         ) page WHERE before = 0 OR before + size <= $4 ORDER BY version`,
        [session.accountID, query.after, query.limit, readBytes],
      );
      return { head, [`${chain.field}s`]: rows.map((row) => JSON.parse(row.body)) };
    });

    app.post(chain.path, { bodyLimit: chain.bodyLimit }, async (request) => {
      const session = requireSession(request);
      const item = parse(z.object({ [chain.field]: chain.schema }), request.body)[chain.field];
      const link = chain.link(item as never);
      if (link.accountID.toLowerCase() !== session.accountID) throw new Refusal(400, "otherAccount");
      const hash = sha256(link.signedBytes);
      const text = JSON.stringify(item);
      return ctx.db.transaction(async (db) => {
        await db.query("SELECT id FROM accounts WHERE id = $1 FOR UPDATE", [session.accountID]);
        const kit = link.kit && (await kitOf(db, session.accountID));
        const signer = link.signerID.toLowerCase();
        const byKit = kit !== undefined && signer === kit.kitID.toLowerCase();
        const signingKey = byKit ? canonicalBase64(kit.signingKey)! : signer === session.deviceID ? session.signingKey : null;
        if (!signingKey || !verifySigned(chain.purpose, link.signedBytes, canonicalBase64(link.signature)!, signingKey)) {
          throw new Refusal(403, "notSignedByThisDevice");
        }
        const head = await headOf(db, chain.table, session.accountID);
        const other = await headOf(db, chain.other.table, session.accountID);
        const follows = link.version === head.version + 1 && link.previousHash === head.hash
          && link.other.version === other.version && link.other.hash === other.hash && link.other.epoch === other.epoch
          // (A vault version's is the list's, which only goes up.) One step at a time, as KeysCore reads it.
          && link.epoch >= head.epoch && (chain.table === "vault_versions" || link.epoch <= head.epoch + 1);
        if (!follows) throw new Refusal(409, "notNext", { head, [chain.other.name]: other });
        if (kit && link.kit) {
          const kept = link.kit.kitID.toLowerCase() === kit.kitID.toLowerCase() && link.kit.signingKey === kit.signingKey;
          const right = link.epoch === head.epoch ? kept : !byKit && link.kit.signingKey !== kit.signingKey;
          if (!right) throw new Refusal(400, "wrongKit");
        }
        // (The head goes too once this one replaces it; refused, the transaction puts it all back.)
        if (chain.table === "vault_versions") await pruneVault(db, session.accountID, link.version);
        await checkQuota(db, ctx, session.accountID, text.length);
        await db.query(`INSERT INTO ${chain.table} (account_id, version, hash, key_epoch, size, body) VALUES ($1, $2, $3, $4, $5, $6)`, [
          session.accountID, link.version, hash, link.epoch, text.length, text,
        ]);
        // The device that wrote it holds it.
        if (chain.table === "vault_versions") {
          await db.query("UPDATE devices SET vault_seen = $3 WHERE account_id = $1 AND device_id = $2", [session.accountID, session.deviceID, link.version]);
        }
        return { head: { version: link.version, hash: hash.toString("base64"), epoch: link.epoch } };
      });
    });
  }
}

/**
 * Drops the vault versions no device needs any more: those every registered device has gone past
 * (a device walks only what follows the version it holds), never the head. A device that never
 * comes back holds them until it is removed.
 */
export async function pruneVault(db: Db, accountID: string, headVersion: number): Promise<void> {
  await db.query(
    `DELETE FROM vault_versions WHERE account_id = $1 AND version < $2
       AND version <= (SELECT COALESCE(min(vault_seen), 0) FROM devices WHERE account_id = $1)`,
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

/** The recovery kit in use: the one the newest device list names (every account has a list from its start). */
async function kitOf(db: Db, accountID: string): Promise<RecoveryKit> {
  const [row] = await db.query<{ body: string }>("SELECT body FROM device_lists WHERE account_id = $1 ORDER BY version DESC LIMIT 1", [accountID]);
  return (JSON.parse(row!.body) as DeviceList).kit;
}

/** Refuses what would take the account past its quota (call inside a transaction holding the account). */
export async function checkQuota(db: Db, ctx: Context, accountID: string, adding: number): Promise<void> {
  const [row] = await db.query<{ used: string }>(
    `SELECT (COALESCE((SELECT sum(size) FROM vault_versions WHERE account_id = $1), 0)
           + COALESCE((SELECT sum(size) FROM device_lists WHERE account_id = $1), 0)
           + COALESCE((SELECT sum(size) FROM deliveries WHERE account_id = $1), 0))::text AS used`,
    [accountID],
  );
  if (Number(row?.used ?? 0) + adding > ctx.config.quotaBytes) throw new Refusal(413, "quotaReached");
}
