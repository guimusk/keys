import type { FastifyInstance } from "fastify";
import { type Context, holdAccount, parse, Refusal, requireSession } from "../app.js";
import { confirmedRotationSchema, MiB } from "../formats.js";
import { kitRotationStatement, Purpose } from "../signatures.js";
import { holdPassed, kitFactor, newLogin, replaceEnvelopes, secondFactor } from "./account.js";
import { append, checkNext, listChain, vaultChain } from "./chains.js";
import { recipientsOf, replaceDeliveries } from "./deliveries.js";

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
 */
export async function rotationRoutes(app: FastifyInstance, ctx: Context): Promise<void> {
  app.post("/rotation", {
    config: { rateLimit: { max: ctx.config.authPerMinute, timeWindow: "1 minute" } },
    // The vault's limit, the device list's, and a thousand deliveries.
    bodyLimit: 56 * MiB,
    // Before a body this size is read.
    onRequest: async (request) => { requireSession(request); },
  }, async (request) => {
    const session = requireSession(request);
    const { rotation, totpCode, kit } = parse(confirmedRotationSchema, request.body);
    // Another device wrote first: said before the code is spent, so it serves for the next try.
    await checkNext(ctx.db, session.accountID, listChain, rotation.list);
    const passed = kit
      ? await kitFactor(ctx, session.accountID, { loginSecret: rotation.loginSecret, kit }, Purpose.kitRotation, kitRotationStatement(rotation, kit.timestamp))
      : await secondFactor(ctx, session.accountID, { loginSecret: rotation.loginSecret, totpCode: totpCode! });
    const login = await newLogin(ctx, rotation.newLoginSecret);

    return ctx.db.transaction(async (db) => {
      await holdAccount(db, session);
      const staying = recipientsOf(rotation.deliveries, session, rotation.blob.link.list);
      const known = (await db.query<{ device_id: string }>("SELECT device_id FROM devices WHERE account_id = $1", [session.accountID])).map((row) => row.device_id);
      const missing = staying.filter((id) => !known.includes(id));
      if (missing.length > 0) throw new Refusal(404, "noSuchDevice", { devices: missing });
      const removed = known.filter((id) => !staying.includes(id));
      for (const id of removed) await db.query("DELETE FROM devices WHERE account_id = $1 AND device_id = $2", [session.accountID, id]);

      const list = await append(db, ctx, session, listChain, rotation.list, true);
      const vault = await append(db, ctx, session, vaultChain, rotation.blob, true);
      await replaceEnvelopes(db, session.accountID, rotation.envelopes);
      await replaceDeliveries(db, ctx, session.accountID, rotation.deliveries);
      // After the chains, so losing to another rotation still says where they stand.
      await holdPassed(db, passed);
      await db.query("UPDATE accounts SET login_salt = $2, login_hash = $3 WHERE id = $1", [session.accountID, login.salt, login.hash]);
      return { list, vault, removed };
    });
  });
}
