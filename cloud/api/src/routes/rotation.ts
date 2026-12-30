import type { FastifyInstance } from "fastify";
import { type Context, holdAccount, parse, Refusal, requireSession, signedIn } from "../app.js";
import { bytes, type Db } from "../db.js";
import { type ChainHead, confirmedRotationSchema, MiB, type Rotation } from "../formats.js";
import { tell } from "../notices.js";
import { kitRotationStatement, Purpose } from "../signatures.js";
import { holdPassed, kitFactor, newLogin, replaceEnvelopes, secondFactor } from "./account.js";
import { append, checkNext, headOf, listChain, vaultChain } from "./chains.js";
import { recipientsOf, replaceDeliveries } from "./deliveries.js";
import { forgetReceiptsAfter } from "./receipts.js";

/** Each begins the count of what lists and links may take again (`chains.ts`), and nothing frees what came before: this bounds it. */
const rotationsPerDay = 10;

/**
 * A device removed, or the keys changed with nobody leaving (`KeyRotation`), in one write and with
 * the password and the authenticator again, or the recovery kit in force for whoever lost that
 * (often with the phone being removed): the device list without who left, the vault under the
 * new key, the envelopes that open it, the new keys to each device that stays, and what signs in
 * from here on. All of it or none. A new key taken without the vault under it, or without a way to
 * reach it, would lock someone out, so no other route takes one.
 *
 * The devices that stay are those the keys are sent to. The server forgets every other: their
 * sessions end, one signed in and never trusted included, and nothing they sign is taken any more.
 *
 * It follows on from the newest there is, or goes `around` the last of it, which its device says no
 * device takes (`goBack`): one that is leaving wrote it, and would block its own removal.
 */
export async function rotationRoutes(app: FastifyInstance, ctx: Context): Promise<void> {
  app.post("/rotation", {
    config: { rateLimit: { max: ctx.config.authPerMinute, timeWindow: "1 minute" } },
    // The vault's limit, the device list's, and a thousand deliveries.
    bodyLimit: 56 * MiB,
    preParsing: signedIn,
  }, async (request) => {
    const session = requireSession(request);
    const { rotation, around, totpCode, kit } = parse(confirmedRotationSchema, request.body);
    const staying = recipientsOf(rotation.deliveries, session, rotation.blob.link.list);
    /** Whether this can be written now, once nothing else can: the point it goes back to, if it does, and who leaves. */
    const check = async (db: Db): Promise<{ point?: Point; removed: string[] }> => {
      await holdAccount(db, session);
      const point = around && (await checkAround(db, session.accountID, rotation, around, staying));
      if (!around) await checkNext(db, session.accountID, listChain, rotation.adding ?? rotation.list);
      const [begun] = await db.query<{ times: number }>(
        "SELECT count(*)::integer AS times FROM (SELECT 1 FROM device_lists WHERE account_id = $1 AND key_epoch > 1 GROUP BY key_epoch HAVING min(created_at) > $2) epochs",
        [session.accountID, new Date(ctx.now().getTime() - 24 * 60 * 60 * 1000)],
      );
      if (begun!.times >= rotationsPerDay) throw new Refusal(429, "tooManyRotations");
      const known = (await db.query<{ device_id: string }>("SELECT device_id FROM devices WHERE account_id = $1", [session.accountID])).map((row) => row.device_id);
      const missing = staying.filter((id) => !known.includes(id));
      if (missing.length > 0) throw new Refusal(404, "noSuchDevice", { devices: missing });
      return { point, removed: known.filter((id) => !staying.includes(id)) };
    };
    // Before the code is spent, so it serves for the next try: another device wrote first, say.
    await ctx.db.transaction(check);
    const passed = kit
      ? await kitFactor(ctx, session.accountID, { loginSecret: rotation.loginSecret, kit }, Purpose.kitRotation, kitRotationStatement(rotation, kit.timestamp))
      : await secondFactor(ctx, session.accountID, { loginSecret: rotation.loginSecret, totpCode: totpCode! });
    const login = await newLogin(ctx, rotation.newLoginSecret);

    const written = await ctx.db.transaction(async (db) => {
      const { point, removed } = await check(db);
      if (point) await goBack(db, session.accountID, point);
      for (const id of removed) await db.query("DELETE FROM devices WHERE account_id = $1 AND device_id = $2", [session.accountID, id]);

      // By the kit in force, which can add one device and change nothing else.
      if (rotation.adding) await append(db, ctx, session, listChain, rotation.adding, "adding");
      const list = await append(db, ctx, session, listChain, rotation.list, "rotating");
      const vault = await append(db, ctx, session, vaultChain, rotation.blob, "rotating");
      await replaceEnvelopes(db, session.accountID, rotation.envelopes);
      await replaceDeliveries(db, ctx, session.accountID, rotation.deliveries);
      // After the chains, so losing to another rotation still says where they stand.
      await holdPassed(db, passed);
      await db.query("UPDATE accounts SET login_salt = $2, login_hash = $3 WHERE id = $1", [session.accountID, login.salt, login.hash]);
      await tell(db, ctx, session.accountID, "keys", !!kit);
      return { list, vault, removed };
    });
    void app.sendNotices();
    return written;
  });
}

/** The version of each chain that `rotation` follows on from. */
interface Point { list: number; vault: number }

/**
 * Where a rotation that goes around the last of the chains goes back to, or a refusal. The server
 * can't tell what a device refuses, so it goes by the rest:
 *
 * - `around` is where both chains stand, so nothing its device hasn't seen is dropped (`notNext`).
 * - The point it follows on from is in both chains, at the epoch in force (a rotation isn't gone
 *   around: the keys changed), and stands on its own: neither names something dropped (`wrongBase`).
 * - Whoever wrote what is dropped leaves, all of them (`writerStays`): nobody who stays loses what
 *   they wrote, nor is left to do it again. That is who sent it: a device with the recovery kit
 *   can't sign with that and stay.
 *
 * Dropping something the devices did take gains nothing over what a rotation can already do, and
 * they notice: what follows doesn't follow on from what they hold.
 */
async function checkAround(db: Db, accountID: string, rotation: Rotation, around: { list: ChainHead; vault: ChainHead }, staying: string[]): Promise<Point> {
  const head = await headOf(db, "device_lists", accountID), vault = await headOf(db, "vault_versions", accountID);
  if (!sameHead(around.list, head) || !sameHead(around.vault, vault)) throw new Refusal(409, "notNext", { head, vault });

  const next = rotation.adding ?? rotation.list, { link } = rotation.blob;
  const point = { list: next.version - 1, vault: link.version - 1 };
  const [list] = await db.query<Kept>(`SELECT hash, key_epoch::text, other_version::text FROM device_lists WHERE account_id = $1 AND version = $2`, [accountID, point.list]);
  const [version] = point.vault === 0
    ? [{ hash: Buffer.alloc(32), key_epoch: "0", other_version: "0" }]
    : await db.query<Kept>(`SELECT hash, key_epoch::text, other_version::text FROM vault_versions WHERE account_id = $1 AND version = $2`, [accountID, point.vault]);
  const stands = list && version && bytes(list.hash).toString("base64") === next.previousHash && bytes(version.hash).toString("base64") === link.previousHash
    && Number(list.key_epoch) === head.epoch && Number(list.other_version) <= point.vault && Number(version.other_version) <= point.list;
  if (!stands) throw new Refusal(400, "wrongBase");

  const writers = await db.query<{ sender_id: string }>(
    `SELECT sender_id FROM device_lists WHERE account_id = $1 AND version > $2
     UNION SELECT sender_id FROM vault_versions WHERE account_id = $1 AND version > $3`,
    [accountID, point.list, point.vault],
  );
  const devices = writers.map((row) => row.sender_id).filter((id) => staying.includes(id));
  if (devices.length > 0) throw new Refusal(400, "writerStays", { devices });
  return point;
}

interface Kept { hash: unknown; key_epoch: string; other_version: string }

const sameHead = (a: ChainHead, b: ChainHead): boolean => a.version === b.version && a.hash === b.hash && a.epoch === b.epoch;

/** Drops what came after `point` in both chains. */
async function goBack(db: Db, accountID: string, point: Point): Promise<void> {
  await db.query("DELETE FROM device_lists WHERE account_id = $1 AND version > $2", [accountID, point.list]);
  await db.query("DELETE FROM vault_versions WHERE account_id = $1 AND version > $2", [accountID, point.vault]);
  await forgetReceiptsAfter(db, accountID, point);
}
