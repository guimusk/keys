import type { FastifyInstance } from "fastify";
import { type Context, holdAccount, parse, Refusal, requireSession } from "../app.js";
import { canonicalBase64 } from "../crypto.js";
import { authenticatorSchema } from "../formats.js";
import { tell } from "../notices.js";
import { authenticatorStatement, Purpose } from "../signatures.js";
import { verifyTOTP } from "../totp.js";
import { holdPassed, kitFactor, secondFactor } from "./account.js";

/**
 * Sets a new authenticator (`AuthenticatorChange`), with the password and either a code from the
 * old one or the recovery kit's word, for whoever lost it.
 *
 * The kit takes no session: someone who lost everything is signed in nowhere, and can't sign in
 * without a code. Whoever has the old authenticator can, so the code does take one, and signing in
 * spent another code before it: a single code given away is not the whole account.
 *
 * It is one call, with a seed the device made, so there is nothing to answer before all of it is
 * checked: a start of its own would tell whoever guesses passwords which one was right.
 */
export async function authenticatorRoutes(app: FastifyInstance, ctx: Context): Promise<void> {
  app.post("/authenticator", { config: { rateLimit: { max: ctx.config.authPerMinute, timeWindow: "1 minute" } } }, async (request) => {
    const { email, kit, totpCode, loginSecret, newCode, ...body } = parse(authenticatorSchema, request.body);
    const session = kit ? null : requireSession(request);
    // The new one works, or its owner would be locked out. It says nothing about the account: who asks sent both.
    const seed = canonicalBase64(body.seed)!;
    const step = verifyTOTP(seed, newCode, ctx.now(), 0);
    if (step === null) throw new Refusal(400, "wrongCode");

    const [account] = await ctx.db.query<{ id: string }>("SELECT id FROM accounts WHERE email = $1", [email]);
    const accountID = account?.id ?? null;
    if (session && session.accountID !== accountID) throw new Refusal(401, "loginFailed");
    const passed = kit
      ? await kitFactor(ctx, accountID, { loginSecret, kit }, Purpose.authenticator, authenticatorStatement(accountID ?? "", seed, kit.timestamp), email)
      : await secondFactor(ctx, accountID, { loginSecret, totpCode: totpCode! }, email);

    await ctx.db.transaction(async (db) => {
      if (session) await holdAccount(db, session);
      await holdPassed(db, passed);
      // The kit's word is good once, and only if given after the last change (by the clock of
      // whoever gave it), so requests that come late, or again, don't undo it. Refused by name: the
      // password and the kit were right, and it may be this very request, taken before. The last
      // code's time never goes back either: no code is freed.
      const set = await db.query(
        `UPDATE accounts SET totp_secret = $2, totp_last_step = GREATEST(totp_last_step, $3), totp_attempts = 0, totp_set_at = GREATEST(totp_set_at, $4)
         WHERE id = $1 AND ($5 OR totp_set_at < $4) RETURNING id`,
        [passed.accountID, ctx.totpBox.seal(seed, passed.accountID), step, kit?.timestamp ?? Math.floor(ctx.now().getTime() / 1000), !kit],
      );
      if (set.length === 0) throw new Refusal(409, "setJustNow");
      await tell(db, ctx, passed.accountID, "authenticator", !!kit);
    });
    void app.sendNotices();
    return { ok: true };
  });
}
