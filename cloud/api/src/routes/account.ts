import { createECDH } from "node:crypto";
import type { FastifyBaseLogger, FastifyInstance } from "fastify";
import { z } from "zod";
import { type Context, holdAccount, type Session, parse, Refusal, requireSession } from "../app.js";
import { bytes, type Db } from "../db.js";
import { canonicalBase64, hashLoginSecret, hmac, newCode, newID, newToken, random, sameBytes, sha256, uuidFrom } from "../crypto.js";
import { deviceListHash, deviceListSchema, deviceListSignedBytes, email, type Envelope, envelopeMethod, envelopesSchema, formatNumber, type KitProof, type LoginProof, loginProofSchema, loginSecret, uuidString } from "../formats.js";
import { codeMessage, deliverable, type Language, languages, mailbox, mailFailure, takenMessage } from "../mail.js";
import { tell } from "../notices.js";
import { loginStatement, Purpose, verifySigned } from "../signatures.js";
import { totpURI, verifyTOTP } from "../totp.js";
import { kitOf } from "./chains.js";

/** Rounds of PBKDF2 a new account is given (KeysCore's `MasterPassword.iterations`). */
export const iterations = 650_000;
/** Authenticator codes tried after a right login secret, and login secrets with the kit's word, per window, before the account waits. */
const maximumTries = 10;
const tryWindowMinutes = 15;
/** How long the code sent to an address is good for, and what comes after it. */
const codeMinutes = 15, signupMinutes = 30;
/** Wrong codes taken for one sign-up. */
const maximumCodes = 5;
/** Messages sent to one mailbox, whoever asks, and in a day to a domain that isn't a provider's. */
const mailsPerMailbox = [{ hours: 1, maximum: 5 }, { hours: 24, maximum: 15 }], mailsPerDomain = 50;
/** Stands in for the kit of an email without an account, so checking takes the same work. */
const nobodysKey = createECDH("prime256v1").generateKeys();
const nobody = "00000000-0000-0000-0000-000000000000";
/** How far a device's clock may be from the server's when it signs in. */
const proofDriftSeconds = 300;

const uuid = uuidString.transform((text) => text.toLowerCase());
/** The password and the authenticator again, for what can't be undone. */
const confirmation = z.object({ loginSecret, totpCode: z.string() });

export async function accountRoutes(app: FastifyInstance, ctx: Context): Promise<void> {
  const authLimit = { config: { rateLimit: { max: ctx.config.authPerMinute, timeWindow: "1 minute" } } };
  const fakeKey = sha256(`keys-cloud/unknown-email/1|${ctx.config.secretsKey}`);
  const codeKey = sha256(`keys-cloud/email-code/1|${ctx.config.secretsKey}`);
  const mailKey = sha256(`keys-cloud/mail-count/1|${ctx.config.secretsKey}`);

  const codeHash = (accountID: string, code: string): Buffer => hmac(codeKey, `${accountID}|${code}`);

  /**
   * Starts an account: sends a code to the address, which only who reads its mail can give back.
   * One that already has an account gets a message that says so instead, and whoever asked gets the
   * same answer, after the same work: only the address's owner is told.
   */
  app.post("/signup/start", { config: { rateLimit: { max: ctx.config.signupsPerHour, timeWindow: "1 hour" } } }, async (request) => {
    const body = parse(z.object({ email, language: z.enum(languages).catch("en") }), request.body);
    const to = deliverable(body.email);
    if (!to) throw new Refusal(400, "badEmail");
    const accountID = newID(), code = newCode();
    const owner = await ctx.db.transaction(async (db) => {
      await reserveMail(db, ctx, mailKey, to, request.log);
      await db.query("INSERT INTO signups (account_id, email, language, server_salt, totp_secret, code_hash, expires_at) VALUES ($1, $2, $3, $4, $5, $6, $7)", [
        accountID, body.email, body.language, random(32), ctx.totpBox.seal(random(20), accountID), codeHash(accountID, code), new Date(ctx.now().getTime() + codeMinutes * 60_000),
      ]);
      return (await db.query<{ language: Language }>("SELECT language FROM accounts WHERE email = $1", [body.email]))[0];
    });
    try {
      await ctx.mailer.send(to, owner ? takenMessage(owner.language) : codeMessage(code, body.language));
    } catch (error) {
      request.log.error({ mail: mailFailure(error) }, "mail not sent");
      throw new Refusal(503, "mailNotSent");
    }
    return { format: formatNumber, accountID };
  });

  /**
   * The code from the message, for the account's salt and rounds (what the device derives with,
   * along with the password and the secret key) and an authenticator seed. Each wrong one is
   * counted as it is checked, so many at once get no more than one after another. The right one
   * can be sent again, for an answer that was lost.
   */
  app.post("/signup/confirm", authLimit, async (request) => {
    const body = parse(z.object({ accountID: uuid, code: z.string().regex(/^\d{8}$/) }), request.body);
    const now = ctx.now();
    const [signup] = await ctx.db.query<{ email: string; server_salt: unknown; totp_secret: unknown; given: boolean }>(
      `UPDATE signups SET
         tries = tries + CASE WHEN code_hash = $2 THEN 0 ELSE 1 END,
         expires_at = CASE WHEN code_hash = $2 AND NOT confirmed THEN $3 ELSE expires_at END,
         confirmed = confirmed OR code_hash = $2
       WHERE account_id = $1 AND expires_at > $4 AND tries < $5
       RETURNING email, server_salt, totp_secret, code_hash = $2 AS given`,
      [body.accountID, codeHash(body.accountID, body.code), new Date(now.getTime() + signupMinutes * 60_000), now, maximumCodes],
    );
    if (!signup) throw new Refusal(404, "signupExpired");
    if (!signup.given) throw new Refusal(400, "wrongCode");
    const seed = ctx.totpBox.open(bytes(signup.totp_secret), body.accountID);
    return { serverSalt: bytes(signup.server_salt).toString("base64"), iterations, totp: { uri: totpURI(seed, signup.email) } };
  });

  /**
   * Finishes it once the address is confirmed and the device has derived the login secret, sealed the vault key in a password
   * and a recovery envelope, written and signed the first device list, proved it holds its signing
   * key, and the authenticator gave a code.
   */
  app.post("/signup/finish", authLimit, async (request) => {
    const body = parse(z.object({ accountID: uuid, email, loginSecret, totpCode: z.string(), device: loginProofSchema, envelopes: envelopesSchema, deviceList: deviceListSchema }), request.body);
    const [signup] = await ctx.db.query<{ language: Language; server_salt: unknown; totp_secret: unknown }>(
      "SELECT language, server_salt, totp_secret FROM signups WHERE account_id = $1 AND email = $2 AND confirmed AND expires_at > $3",
      [body.accountID, body.email, ctx.now()],
    );
    if (!signup) throw new Refusal(404, "signupExpired");
    const serverSalt = bytes(signup.server_salt);
    const seed = ctx.totpBox.open(bytes(signup.totp_secret), body.accountID);
    const step = verifyTOTP(seed, body.totpCode, ctx.now(), 0);
    if (step === null) throw new Refusal(400, "wrongCode");
    const device = checkProof(ctx, body.device, body.accountID);
    checkEnvelopes(body.envelopes, body.accountID, serverSalt, 1);
    const list = body.deviceList;
    const firstList = list.accountID.toLowerCase() === body.accountID && list.version === 1 && list.keyEpoch === 1
      && list.kit.kitID.toLowerCase() !== device.deviceID && !sameBytes(canonicalBase64(list.kit.signingKey)!, device.signingKey)
      && list.vault.version === 0 && list.vault.epoch === 0 && [list.previousHash, list.vault.hash].every((hash) => canonicalBase64(hash)!.every((byte) => byte === 0)) && list.signerID.toLowerCase() === device.deviceID
      && verifySigned(Purpose.deviceList, deviceListSignedBytes(list), canonicalBase64(list.signature)!, device.signingKey);
    if (!firstList) throw new Refusal(400, "badRequest");

    const login = await newLogin(ctx, body.loginSecret);
    try {
      return await ctx.db.transaction(async (db) => {
        const taken = await db.query("SELECT 1 FROM accounts WHERE email = $1", [body.email]);
        if (taken.length > 0) throw new Refusal(409, "emailTaken");
        await db.query(
          "INSERT INTO accounts (id, email, language, server_salt, iterations, login_salt, login_hash, totp_secret, totp_last_step, totp_window, kit_window, kit_rotation_window, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10, $10, $10)",
          [body.accountID, body.email, signup.language, serverSalt, iterations, login.salt, login.hash, ctx.totpBox.seal(seed, body.accountID), step, ctx.now()],
        );
        await db.query("INSERT INTO devices (account_id, device_id, signing_key) VALUES ($1, $2, $3)", [body.accountID, device.deviceID, device.signingKey]);
        await storeEnvelopes(db, body.accountID, body.envelopes);
        const text = JSON.stringify(list);
        await db.query("INSERT INTO device_lists (account_id, version, hash, key_epoch, sender_id, other_version, size, body) VALUES ($1, 1, $2, 1, $3, 0, $4, $5)", [body.accountID, deviceListHash(list), device.deviceID, text.length, text]);
        await db.query("DELETE FROM signups WHERE account_id = $1", [body.accountID]);
        return startSession(db, ctx, body.accountID, device.deviceID);
      });
    } catch (error) {
      // Two sign-ups for one email at once: the second meets the unique index.
      if ((error as { code?: string }).code === "23505") throw new Refusal(409, "emailTaken");
      throw error;
    }
  });

  /**
   * What a device needs to derive the login secret: the account's id, salt and rounds, and the
   * number of its formats, so an app too old for them says so, not that the password is wrong. For an email
   * without an account, made-up values that stay the same for that email, so the answer doesn't
   * say whether an account exists.
   */
  app.post("/login/start", authLimit, async (request) => {
    const body = parse(z.object({ email }), request.body);
    const [account] = await ctx.db.query<{ id: string; server_salt: unknown; iterations: number }>("SELECT id, server_salt, iterations FROM accounts WHERE email = $1", [body.email]);
    if (account) return { format: formatNumber, accountID: account.id, serverSalt: bytes(account.server_salt).toString("base64"), iterations: Number(account.iterations) };
    return { format: formatNumber, accountID: uuidFrom(hmac(fakeKey, `account|${body.email}`)), serverSalt: hmac(fakeKey, `salt|${body.email}`).toString("base64"), iterations };
  });

  /**
   * Signs a device in: the login secret, an authenticator code, and the device's proof that it
   * holds its signing key, which the account then trusts it with (a device id keeps its key).
   * Every failure reads the same.
   */
  app.post("/login/finish", authLimit, async (request) => {
    const body = parse(z.object({ email, loginSecret, totpCode: z.string(), device: loginProofSchema }), request.body);
    const [account] = await ctx.db.query<{ id: string }>("SELECT id FROM accounts WHERE email = $1", [body.email]);
    const accountID = account?.id ?? null;
    const passed = await secondFactor(ctx, accountID, body, body.email);
    const device = checkProof(ctx, body.device, accountID!);
    const signedIn = await ctx.db.transaction(async (db) => {
      // A device removed meanwhile, or whoever has an authenticator just replaced, doesn't come back.
      await holdPassed(db, passed);
      const [known] = await db.query<{ device_id: string; signing_key: unknown }>(
        "SELECT device_id, signing_key FROM devices WHERE account_id = $1 AND (device_id = $2 OR signing_key = $3)",
        [accountID, device.deviceID, device.signingKey],
      );
      if (known && !(known.device_id === device.deviceID && sameBytes(bytes(known.signing_key), device.signingKey))) throw new Refusal(409, "deviceKeyChanged");
      if (!known) {
        const added = await db.query("INSERT INTO devices (account_id, device_id, signing_key) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING device_id", [
          accountID, device.deviceID, device.signingKey,
        ]);
        // Two sign-ins of the same new device at once, or one key under two ids.
        if (added.length === 0) throw new Refusal(409, "deviceKeyChanged");
        await tell(db, ctx, accountID!, "device");
      }
      return startSession(db, ctx, accountID!, device.deviceID);
    });
    void app.sendNotices();
    return signedIn;
  });

  app.post("/logout", async (request) => {
    const session = requireSession(request);
    await ctx.db.query("DELETE FROM sessions WHERE id = $1", [session.id]);
    return { ok: true };
  });

  app.get("/account", async (request) => {
    const session = requireSession(request);
    const [account] = await ctx.db.query<{ email: string; created_at: Date }>("SELECT email, created_at FROM accounts WHERE id = $1", [session.accountID]);
    return { accountID: session.accountID, deviceID: session.deviceID, email: account?.email, createdAt: account?.created_at };
  });

  app.get("/sessions", async (request) => {
    const session = requireSession(request);
    const rows = await ctx.db.query<{ id: string; device_id: string; created_at: Date; last_seen_at: Date; expires_at: Date }>(
      "SELECT id, device_id, created_at, last_seen_at, expires_at FROM sessions WHERE account_id = $1 AND expires_at > $2 ORDER BY last_seen_at DESC",
      [session.accountID, ctx.now()],
    );
    return { sessions: rows.map((row) => ({ id: row.id, deviceID: row.device_id, createdAt: row.created_at, lastSeenAt: row.last_seen_at, expiresAt: row.expires_at, current: row.id === session.id })) };
  });

  /** Signs out another session of the account, with the password and the authenticator again. */
  app.post("/sessions/:id/end", authLimit, async (request) => {
    const session = requireSession(request);
    const { id } = parse(z.object({ id: uuid }), request.params);
    const passed = await secondFactor(ctx, session.accountID, parse(confirmation, request.body));
    await ctx.db.transaction(async (db) => {
      await holdAccount(db, session);
      await holdPassed(db, passed);
      const removed = await db.query("DELETE FROM sessions WHERE id = $1 AND account_id = $2 RETURNING id", [id, session.accountID]);
      if (removed.length === 0) throw new Refusal(404, "notFound");
      await tell(db, ctx, session.accountID, "signedOut");
    });
    void app.sendNotices();
    return { ok: true };
  });

  /**
   * Forgets a device, with the password and the authenticator again: its sessions end, and nothing
   * it signs is taken any more. That is all it takes for one that signed in and was never trusted
   * with the keys. One that holds them leaves by a rotation, which changes them (`rotation.ts`):
   * forgetting it first only stops it from writing meanwhile.
   */
  app.post("/devices/:id/remove", authLimit, async (request) => {
    const session = requireSession(request);
    const { id } = parse(z.object({ id: uuid }), request.params);
    const passed = await secondFactor(ctx, session.accountID, parse(confirmation, request.body));
    await ctx.db.transaction(async (db) => {
      await holdAccount(db, session);
      await holdPassed(db, passed);
      const removed = await db.query("DELETE FROM devices WHERE account_id = $1 AND device_id = $2 RETURNING device_id", [session.accountID, id]);
      if (removed.length === 0) throw new Refusal(404, "notFound");
      await tell(db, ctx, session.accountID, "signedOut");
    });
    void app.sendNotices();
    return { ok: true };
  });

  app.get("/envelopes", async (request) => {
    const session = requireSession(request);
    const rows = await ctx.db.query<{ body: string }>("SELECT body FROM envelopes WHERE account_id = $1 ORDER BY position", [session.accountID]);
    return { envelopes: rows.map((row) => JSON.parse(row.body)) };
  });

  /**
   * Replaces the envelopes, with the password and the authenticator again (a passkey added, say):
   * all at once, all at the device list's epoch, so no one can push it out of reach.
   */
  app.put("/envelopes", authLimit, async (request) => {
    const session = requireSession(request);
    const body = parse(confirmation.extend({ envelopes: envelopesSchema }), request.body);
    const passed = await secondFactor(ctx, session.accountID, body);
    await ctx.db.transaction(async (db) => {
      await holdAccount(db, session);
      await holdPassed(db, passed);
      await replaceEnvelopes(db, session.accountID, body.envelopes);
      await tell(db, ctx, session.accountID, "access");
    });
    void app.sendNotices();
    return { ok: true };
  });
}

/** All the envelopes at once, at exactly the device list's epoch (inside a transaction holding the account). */
export async function replaceEnvelopes(db: Db, accountID: string, list: Envelope[]): Promise<void> {
  const [account] = await db.query<{ server_salt: unknown; list_epoch: string | null }>(
    "SELECT a.server_salt, (SELECT key_epoch FROM device_lists d WHERE d.account_id = a.id ORDER BY version DESC LIMIT 1)::text AS list_epoch FROM accounts a WHERE a.id = $1",
    [accountID],
  );
  if (!account) throw new Refusal(404, "notFound");
  checkEnvelopes(list, accountID, bytes(account.server_salt), Number(account.list_epoch ?? 1));
  await db.query("DELETE FROM envelopes WHERE account_id = $1", [accountID]);
  await storeEnvelopes(db, accountID, list);
}

/** What someone was let through on: the login secret's hash and the authenticator's seed, as kept. */
export interface Passed { accountID: string; hash: Buffer; seed: Buffer }

/**
 * Holds the account until the transaction ends, or refuses, once either was replaced: what was
 * checked before it no longer lets anyone through (a removal replaces the login secret, say).
 */
export async function holdPassed(db: Db, { accountID, hash, seed }: Passed): Promise<void> {
  const [current] = await db.query<{ login_hash: unknown; totp_secret: unknown }>("SELECT login_hash, totp_secret FROM accounts WHERE id = $1 FOR UPDATE", [accountID]);
  if (!current || !sameBytes(bytes(current.login_hash), hash) || !sameBytes(bytes(current.totp_secret), seed)) throw new Refusal(401, "loginFailed");
}

/** The account (null for an email without one) and whether the login secret is its own. The slow hash runs either way. */
async function readLogin(ctx: Context, accountID: string | null, secret: string, email: string): Promise<(Passed & { right: boolean }) | null> {
  // The same query either way, so a known email takes no longer to refuse than an unknown one.
  const [account] = await ctx.db.query<{ login_salt: unknown; login_hash: unknown; totp_secret: unknown }>("SELECT login_salt, login_hash, totp_secret FROM accounts WHERE id = $1", [accountID ?? nobody]);
  const hash = await hashLoginSecret(canonicalBase64(secret)!, account ? bytes(account.login_salt) : sha256(`unknown|${email}`).subarray(0, 16), ctx.config.loginHashCost);
  return account && accountID ? { accountID, hash, seed: bytes(account.totp_secret), right: sameBytes(hash, bytes(account.login_hash)) } : null;
}

/**
 * Counts a message about to go to `to`, or refuses once too many went to its mailbox, its domain
 * or everyone (inside a transaction, so one refused counts nowhere). They count before they are sent,
 * so many asked for at once are no more than one after another.
 */
async function reserveMail(db: Db, ctx: Context, key: Buffer, to: string, log: FastifyBaseLogger): Promise<void> {
  const reserve = async (name: string, hours: number, maximum: number): Promise<boolean> => {
    const now = ctx.now();
    const reserved = await db.query(
      `INSERT INTO mail_counts (key, began, sent) VALUES ($1, $2, 1)
       ON CONFLICT (key) DO UPDATE SET
         sent = CASE WHEN mail_counts.began <= $3 THEN 1 ELSE mail_counts.sent + 1 END,
         began = CASE WHEN mail_counts.began <= $3 THEN $2 ELSE mail_counts.began END
       WHERE mail_counts.began <= $3 OR mail_counts.sent < $4 RETURNING sent`,
      [hmac(key, name), now, new Date(now.getTime() - hours * 3_600_000), maximum],
    );
    return reserved.length > 0;
  };
  // Everyone's first, always: two at once wait for each other in the same order.
  if (!(await reserve("everyone", 24, ctx.config.mailsPerDay))) {
    log.error("no more mail today: MAILS_PER_DAY");
    throw new Refusal(503, "mailNotSent");
  }
  const { name, domain } = mailbox(to);
  if (domain && !(await reserve(`domain|${domain}`, 24, mailsPerDomain))) throw new Refusal(429, "tooManyCodes");
  for (const { hours, maximum } of mailsPerMailbox) {
    if (!(await reserve(`${hours}|${name}`, hours, maximum))) throw new Refusal(429, "tooManyCodes");
  }
}

/** Reserves one of the tries an account has per window, before what was tried is checked: a burst of requests at once gets no more than one after another. */
async function reserveTry(ctx: Context, accountID: string, kind: "totp" | "kit" | "kit_rotation"): Promise<void> {
  const now = ctx.now();
  const reserved = await ctx.db.query(
    `UPDATE accounts SET
       ${kind}_attempts = CASE WHEN ${kind}_window <= $2 THEN 1 ELSE ${kind}_attempts + 1 END,
       ${kind}_window = CASE WHEN ${kind}_window <= $2 THEN $3 ELSE ${kind}_window END
     WHERE id = $1 AND (${kind}_window <= $2 OR ${kind}_attempts < $4) RETURNING id`,
    [accountID, new Date(now.getTime() - tryWindowMinutes * 60_000), now, maximumTries],
  );
  if (reserved.length === 0) throw new Refusal(401, "loginFailed");
}

/**
 * The login secret and the recovery kit's word for `statement`, made about now, in place of an
 * authenticator code: by the kit the newest device list names, so one replaced confirms nothing. A
 * refusal reads the same whatever was wrong. Whoever has the sheet lacks only the password, so
 * with the kit's word each one tried counts (and without it none does: a stranger can't make an
 * account wait). They don't count with the codes (whoever used those up can still use the kit), and
 * those in a rotation, which takes a session, count apart: someone who found the sheet can't keep
 * its owner, still signed in somewhere, from the rotation that makes it worthless.
 */
export async function kitFactor(ctx: Context, account: string | null, body: { loginSecret: string; kit: KitProof }, purpose: typeof Purpose.kitRotation | typeof Purpose.authenticator, statement: Buffer, email = ""): Promise<Passed> {
  const login = await readLogin(ctx, account, body.loginSecret, email);
  const kit = await kitOf(ctx.db, account ?? nobody);
  const signed = verifySigned(purpose, statement, canonicalBase64(body.kit.signature)!, kit ? canonicalBase64(kit.signingKey)! : nobodysKey);
  if (!login || !signed || !isRecent(ctx, body.kit.timestamp)) throw new Refusal(401, "loginFailed");
  const kind = purpose === Purpose.kitRotation ? "kit_rotation" : "kit";
  await reserveTry(ctx, login.accountID, kind);
  if (!login.right) throw new Refusal(401, "loginFailed");
  await ctx.db.query(`UPDATE accounts SET ${kind}_attempts = 0 WHERE id = $1`, [login.accountID]);
  return login;
}

/**
 * The login secret and an authenticator code, or a refusal that reads the same whatever was wrong.
 * Only codes tried after a right login secret count toward the wait (a stranger can't make an
 * account wait).
 */
export async function secondFactor(ctx: Context, account: string | null, body: { loginSecret: string; totpCode: string }, email = ""): Promise<Passed> {
  const login = await readLogin(ctx, account, body.loginSecret, email);
  if (!login?.right) throw new Refusal(401, "loginFailed");
  const { accountID, seed } = login;
  await reserveTry(ctx, accountID, "totp");
  const [state] = await ctx.db.query<{ last: string }>("SELECT totp_last_step::text AS last FROM accounts WHERE id = $1", [accountID]);
  const step = verifyTOTP(ctx.totpBox.open(seed, accountID), body.totpCode, ctx.now(), Number(state?.last ?? 0));
  if (step === null) throw new Refusal(401, "loginFailed");
  // A code is good once: the same code again (replayed, or raced) is refused.
  const used = await ctx.db.query("UPDATE accounts SET totp_last_step = $2, totp_attempts = 0 WHERE id = $1 AND totp_last_step < $2 RETURNING id", [accountID, step]);
  if (used.length === 0) throw new Refusal(401, "loginFailed");
  return login;
}

/** A login secret as the server keeps it: a salt of its own and the slow hash. */
export async function newLogin(ctx: Context, secret: string): Promise<{ salt: Buffer; hash: Buffer }> {
  const salt = random(16);
  return { salt, hash: await hashLoginSecret(canonicalBase64(secret)!, salt, ctx.config.loginHashCost) };
}

/** Whether a proof's time is about now. */
export function isRecent(ctx: Context, timestamp: number): boolean {
  return Math.abs(ctx.now().getTime() / 1000 - timestamp) <= proofDriftSeconds;
}

/** The device and its key, once its proof is signed by that key, for this account, about now. */
export function checkProof(ctx: Context, proof: LoginProof, accountID: string): { deviceID: string; signingKey: Buffer } {
  const signingKey = canonicalBase64(proof.signingKey)!;
  if (!isRecent(ctx, proof.timestamp) || !verifySigned(Purpose.login, loginStatement(accountID, proof.deviceID, proof.timestamp), canonicalBase64(proof.signature)!, signingKey)) {
    throw new Refusal(401, "loginFailed");
  }
  return { deviceID: proof.deviceID.toLowerCase(), signingKey };
}

/**
 * Envelopes for this account at exactly `epoch`: one for the master password (with the account's
 * salt and rounds), one for the recovery kit (there is one kit at a time), and any for passkeys.
 */
function checkEnvelopes(list: Envelope[], accountID: string, serverSalt: Buffer, epoch: number): void {
  const methods = list.map(envelopeMethod);
  const ok = list.every((envelope) => envelope.accountID.toLowerCase() === accountID && envelope.keyEpoch === epoch)
    && methods.filter((method) => method === "password").length === 1
    && methods.filter((method) => method === "recoveryKey").length === 1
    && list.every((envelope) => !("password" in envelope.method) || (sameBytes(canonicalBase64(envelope.method.password.serverSalt)!, serverSalt) && envelope.method.password.iterations === iterations));
  if (!ok) throw new Refusal(400, "badEnvelopes");
}

async function storeEnvelopes(db: Db, accountID: string, list: Envelope[]): Promise<void> {
  for (const [position, envelope] of list.entries()) {
    await db.query("INSERT INTO envelopes (account_id, position, method, key_epoch, body) VALUES ($1, $2, $3, $4, $5)", [
      accountID, position, envelopeMethod(envelope), envelope.keyEpoch, JSON.stringify(envelope),
    ]);
  }
}

async function startSession(db: Db, ctx: Context, accountID: string, deviceID: string): Promise<Omit<Session, "signingKey"> & { token: string; expiresAt: Date }> {
  const { token, hash } = newToken();
  const id = newID();
  const expiresAt = new Date(ctx.now().getTime() + ctx.config.sessionDays * 86_400_000);
  await db.query("INSERT INTO sessions (id, account_id, token_hash, device_id, created_at, last_seen_at, expires_at) VALUES ($1, $2, $3, $4, $5, $5, $6)", [
    id, accountID, hash, deviceID, ctx.now(), expiresAt,
  ]);
  return { id, accountID, deviceID, token, expiresAt };
}
