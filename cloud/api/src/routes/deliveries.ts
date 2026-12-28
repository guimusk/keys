import type { FastifyInstance } from "fastify";
import { type Context, parse, Refusal, type Session } from "../app.js";
import { canonicalBase64 } from "../crypto.js";
import type { Db } from "../db.js";
import { type ChainHead, type Delivery, deliverySignedBytes, loginProofSchema, uuidString } from "../formats.js";
import { Purpose, verifySigned } from "../signatures.js";
import { checkProof } from "./account.js";
import { checkQuota, extraRoom, listChain, pageQuery, readPage } from "./chains.js";

/**
 * The keys a rotation sent each device that stays (`rotation.ts`), sealed for it alone: the server
 * holds them until the next rotation sends others.
 *
 * A device collects its own with its proof, as at sign-in, and no session. Its session may have
 * ended before it heard of the rotation, and it can't sign in without them: the account secret key
 * changed. With them come the device lists after the one it holds, since it uses no key before
 * checking who sent it. There is nothing here for a stolen session token to take or delete.
 */
export async function deliveryRoutes(app: FastifyInstance, ctx: Context): Promise<void> {
  app.post("/deliveries/collect", { config: { rateLimit: { max: ctx.config.authPerMinute, timeWindow: "1 minute" } } }, async (request) => {
    const { accountID, device, ...query } = parse(pageQuery.extend({ accountID: uuidString.transform((text) => text.toLowerCase()), device: loginProofSchema }), request.body);
    const { deviceID, signingKey } = checkProof(ctx, device, accountID);
    const [known] = await ctx.db.query("SELECT 1 FROM devices WHERE account_id = $1 AND device_id = $2 AND signing_key = $3", [accountID, deviceID, signingKey]);
    if (!known) throw new Refusal(401, "loginFailed");
    const [row] = await ctx.db.query<{ body: string }>("SELECT body FROM deliveries WHERE account_id = $1 AND recipient_id = $2", [accountID, deviceID]);
    return { delivery: row ? JSON.parse(row.body) : null, ...(await readPage(ctx.db, listChain, accountID, query)) };
  });
}

/**
 * The devices a rotation's deliveries are for, the sender among them: one each, for the list it
 * comes with, signed by the sender with the key it proved at sign-in.
 */
export function recipientsOf(deliveries: Delivery[], session: Session, list: ChainHead): string[] {
  for (const delivery of deliveries) {
    const signed = delivery.senderID.toLowerCase() === session.deviceID && verifySigned(Purpose.keyDelivery, deliverySignedBytes(delivery), canonicalBase64(delivery.signature)!, session.signingKey);
    if (!signed) throw new Refusal(403, "notSignedByThisDevice");
  }
  const recipients = new Set(deliveries.map((delivery) => delivery.recipientID.toLowerCase()));
  const right = recipients.size === deliveries.length && recipients.has(session.deviceID)
    && deliveries.every(({ accountID, list: named }) => accountID.toLowerCase() === session.accountID && named.version === list.version && named.hash === list.hash && named.epoch === list.epoch);
  if (!right) throw new Refusal(400, "badDeliveries");
  return [...recipients];
}

/** Puts `deliveries` in place of the last rotation's: a device needs only the newest keys, which open the earlier ones. */
export async function replaceDeliveries(db: Db, ctx: Context, accountID: string, deliveries: Delivery[]): Promise<void> {
  await db.query("DELETE FROM deliveries WHERE account_id = $1", [accountID]);
  const bodies = deliveries.map((delivery) => JSON.stringify(delivery));
  await checkQuota(db, ctx, accountID, bodies.reduce((total, text) => total + text.length, 0), extraRoom.rotation);
  for (const [i, text] of bodies.entries()) {
    await db.query("INSERT INTO deliveries (account_id, recipient_id, size, body, created_at) VALUES ($1, $2, $3, $4, $5)", [
      accountID, deliveries[i]!.recipientID.toLowerCase(), text.length, text, ctx.now(),
    ]);
  }
}
