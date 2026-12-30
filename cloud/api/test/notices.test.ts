import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Context } from "../src/app.js";
import { languages } from "../src/mail.js";
import { type Event, noticeMessage, NoticeSender } from "../src/notices.js";
import { sweep } from "../src/sweep.js";
import { totpURI } from "../src/totp.js";
import { type Account, advance, b64, codeFor, confirmation, envelopes, type Harness, harness, kitProof, logIn, newAuthenticator, rotate, rotation, signUp, TestDevice } from "./helpers.js";

let h: Harness;
let account: Account;
beforeEach(async () => { h = await harness(); account = await signUp(h, "dona@example.com", new TestDevice(), "pt"); h.mail.sent.length = 0; });
afterEach(async () => { await h.close(); });

/** `vi.waitFor`, patient enough for a busy machine. */
const until = (check: () => unknown) => vi.waitFor(check, { timeout: 30_000 });
/** Waits for what was left to be sent, which whoever left it has to have set off: the notices sent since the last time, as `to: subject`. */
async function told(): Promise<string[]> {
  await until(async () => expect(await h.db.query("SELECT 1 FROM notices WHERE next_try <= $1", [h.clock.now])).toEqual([]));
  await h.app.sendNotices();
  return h.mail.sent.splice(0).map(({ to, subject }) => `${to}: ${subject}`);
}
const signIn = async (device = new TestDevice(), of = account) => { advance(h, 30); return (await logIn(h, of, device)).statusCode; };
const call = (method: "POST" | "PUT", url: string, payload: object) => h.app.inject({ method, url: `/v1${url}`, headers: account.auth, payload });
const newDevice = "dona@example.com: Um aparelho novo entrou na sua conta do Keys", newSeed = "dona@example.com: A sua conta do Keys tem um autenticador novo";
const newKeys = "dona@example.com: As chaves da sua conta do Keys foram trocadas", newAccess = "dona@example.com: As formas de abrir o seu cofre do Keys mudaram", signedOut = "dona@example.com: Um aparelho foi desconectado da sua conta do Keys";
/** What a mail server that can't be reached is, one that doesn't take the API's password, and one that doesn't take an address. */
const unreachable = Object.assign(new Error("no route to dona@example.com"), { code: "ESOCKET" }), shut = Object.assign(new Error("535 not you"), { code: "EAUTH", responseCode: 535 });
const refused = Object.assign(new Error("550 who is dona@example.com"), { code: "EENVELOPE", responseCode: 550 });
const row = async () => (await h.db.query<{ tries: number; next_try: Date | null }>("SELECT tries, next_try FROM notices"))[0]!;

describe("the account's owner is told", () => {
  it("when a device it didn't know signs in, and not when one comes back", async () => {
    expect(await told()).toEqual([]);
    const pad = new TestDevice();
    expect(await signIn(pad)).toBe(200);
    expect(await told()).toEqual([newDevice]);
    expect(await signIn(pad)).toBe(200);
    expect(await signIn(account.device)).toBe(200);
    expect(await told()).toEqual([]);
  });

  it("when a new authenticator is set, and what with", async () => {
    advance(h, 30);
    const { change, uri } = newAuthenticator(h, account);
    expect((await call("POST", "/authenticator", { ...change, totpCode: codeFor(account.totpURI, h.clock.now) })).statusCode).toBe(200);
    await until(() => expect(h.mail.sent[0]?.text).toContain("com a sua senha mestra e um código do anterior."));
    expect(await told()).toEqual([newSeed]);

    account.totpURI = uri;
    advance(h, 30);
    const { change: next } = newAuthenticator(h, account);
    const byKit = { ...next, kit: kitProof(h, account.accountID, account.kit, next.seed) };
    expect((await h.app.inject({ method: "POST", url: "/v1/authenticator", payload: byKit })).statusCode).toBe(200);
    await until(() => expect(h.mail.sent[0]?.text).toContain("com a sua senha mestra e a sua folha de recuperação."));
    expect(await told()).toEqual([newSeed]);
    // Sent again, it changes nothing, and says nothing.
    expect((await h.app.inject({ method: "POST", url: "/v1/authenticator", payload: byKit })).statusCode).toBe(409);
    expect(await told()).toEqual([]);
  });

  it("when the keys change, and what with", async () => {
    const { kit } = account, first = rotation(account);
    advance(h, 30);
    expect((await call("POST", "/rotation", { rotation: first.rotation, kit: kit.confirm(first.rotation, h.clock.now) })).statusCode).toBe(200);
    await until(() => expect(h.mail.sent[0]?.text).toContain("com a sua senha mestra e a sua folha de recuperação."));
    expect(await told()).toEqual([newKeys]);
    account.loginSecret = first.rotation.newLoginSecret;
    expect((await rotate(h, account, rotation(account, { list: first.list, vault: first.vault }).rotation)).statusCode).toBe(200);
    await until(() => expect(h.mail.sent[0]?.text).toContain("com a sua senha mestra e um código do seu autenticador."));
    expect(await told()).toEqual([newKeys]);
  });

  it("when the envelopes are replaced", async () => {
    expect((await call("PUT", "/envelopes", { envelopes: envelopes(account.accountID, account.serverSalt), ...confirmation(h, account) })).statusCode).toBe(200);
    expect(await told()).toEqual([newAccess]);
  });

  it("when a device is forgotten, or another session ended", async () => {
    const [pad, phone] = [new TestDevice(), new TestDevice()], sessions: string[] = [];
    for (const device of [pad, phone]) { advance(h, 30); sessions.push((await logIn(h, account, device)).json().id); }
    expect(await told()).toEqual([newDevice, newDevice]);
    expect((await call("POST", `/devices/${pad.id}/remove`, confirmation(h, account))).statusCode).toBe(200);
    expect(await told()).toEqual([signedOut]);
    expect((await call("POST", `/sessions/${sessions[1]}/end`, confirmation(h, account))).statusCode).toBe(200);
    expect(await told()).toEqual([signedOut]);
    // One that is there no longer isn't signed out again, and signing oneself out takes no word to anyone.
    expect((await call("POST", `/devices/${pad.id}/remove`, confirmation(h, account))).statusCode).toBe(404);
    expect((await call("POST", "/logout", {})).statusCode).toBe(200);
    expect(await told()).toEqual([]);
  });

  it("or it doesn't happen", async () => {
    const pad = new TestDevice();
    advance(h, 30);
    const session = (await logIn(h, account, pad)).json().id as string;
    expect(await told()).toEqual([newDevice]);
    const state = async () => JSON.stringify(await Promise.all([
      "SELECT encode(login_hash, 'hex'), encode(totp_secret, 'hex') FROM accounts", "SELECT device_id FROM devices ORDER BY 1", "SELECT id FROM sessions ORDER BY 1", "SELECT body FROM envelopes ORDER BY position", "SELECT version FROM device_lists",
    ].map((sql) => h.db.query(sql))));
    const as = await state();
    await h.db.query("ALTER TABLE notices RENAME TO elsewhere");
    const { change } = newAuthenticator(h, account);
    const changes = {
      device: async () => { advance(h, 30); return logIn(h, account, new TestDevice()); },
      authenticator: async () => call("POST", "/authenticator", { ...change, kit: kitProof(h, account.accountID, account.kit, change.seed) }),
      keys: async () => rotate(h, account, rotation(account).rotation),
      access: async () => call("PUT", "/envelopes", { envelopes: envelopes(account.accountID, account.serverSalt).map((envelope) => ({ ...envelope, sealed: b64(60, 9) })), ...confirmation(h, account) }),
      forgotten: async () => call("POST", `/devices/${pad.id}/remove`, confirmation(h, account)),
      ended: async () => call("POST", `/sessions/${session}/end`, confirmation(h, account)),
    };
    for (const [name, change] of Object.entries(changes)) expect((await change()).statusCode, name).toBe(500);
    expect(await state()).toBe(as);
    // The same, with somewhere to write it down.
    await h.db.query("ALTER TABLE elsewhere RENAME TO notices");
    expect((await changes.access()).statusCode).toBe(200);
    expect(await state()).not.toBe(as);
  });

  it("of nothing that didn't happen", async () => {
    advance(h, 30);
    expect((await logIn(h, account, new TestDevice(), { totpCode: "000000" })).statusCode).toBe(401);
    // Past the password and the code, and refused as it is written.
    expect((await call("PUT", "/envelopes", { envelopes: envelopes(account.accountID, account.serverSalt, 2), ...confirmation(h, account) })).statusCode).toBe(400);
    expect(await signIn(Object.assign(new TestDevice(), { id: account.device.id }))).toBe(409);
    expect((await rotate(h, account, rotation(account, { epoch: 1 }).rotation)).statusCode).toBe(400);
    expect(await h.db.query("SELECT 1 FROM notices")).toEqual([]);
    expect(await told()).toEqual([]);
  });
});

describe("a notice", () => {
  it("keeps nobody waiting", async () => {
    let send = () => {};
    h.mail.held = new Promise((resolve) => { send = resolve; });
    expect(await signIn()).toBe(200);
    expect(await signIn()).toBe(200);
    await until(() => expect(h.mail.sent).toHaveLength(1));
    send();
    await until(() => expect(h.mail.sent).toHaveLength(2));
  });

  it("is tried again while the mail server is away, for three days, and says when it happened", async () => {
    h.mail.failure = unreachable;
    expect(await signIn()).toBe(200);
    for (const [tries, minutes] of [10, 20, 40, 60, 60].entries()) {
      await until(async () => expect(await row()).toEqual({ tries: tries + 1, next_try: new Date(h.clock.now.getTime() + minutes * 60_000) }));
      // Not a moment before.
      advance(h, minutes * 60 - 1);
      void h.app.sendNotices();
      expect(await told()).toEqual([]);
      expect((await row()).tries).toBe(tries + 1);
      advance(h, 1);
      if (tries < 4) void h.app.sendNotices();
    }
    // Cleaning up meanwhile doesn't drop it.
    advance(h, 2.8 * 86_400);
    await sweep(h.app, h.db, h.clock.now);
    await until(async () => expect((await row()).tries).toBe(6));
    advance(h, 3600);
    h.mail.failure = null;
    void h.app.sendNotices();
    await until(() => expect(h.mail.sent[0]?.text).toMatch(/^Quando: 2 de dezembro de 2026.{1,5}12:00 \(UTC\)$/m));
    expect(await told()).toEqual([newDevice]);
    expect(await row()).toEqual({ tries: 7, next_try: null });
  });

  it("is given up after that, and the log says so, and never whose it was", async () => {
    h.mail.failure = unreachable;
    expect(await signIn()).toBe(200);
    for (const [tries, days] of [2, 1, 1].entries()) {
      await until(async () => expect((await row()).tries).toBe(tries + 1));
      advance(h, days * 86_400);
      void h.app.sendNotices();
    }
    expect(await told()).toEqual([]);
    expect(await row()).toEqual({ tries: 3, next_try: null });
    const logged = h.log.join("");
    expect(logged.match(/"mail":\{"reason":"ESOCKET"\},"msg":"notice not sent, to be tried again"/g)).toHaveLength(2);
    expect(logged.match(/"msg":"notice not sent, given up"/g)).toHaveLength(1);
    expect(logged).not.toMatch(new RegExp(`dona|${account.accountID}`, "i"));
  });

  it("whose address is refused doesn't hold back the others', and they don't wait their turn while the server is away", async () => {
    const other = await signUp(h, "outra@example.com"), tries = async () => (await h.db.query<{ tries: number }>("SELECT tries FROM notices ORDER BY tries")).map((notice) => notice.tries);
    h.mail.sent.length = 0;
    h.mail.failure = unreachable;
    expect(await signIn()).toBe(200);
    expect(await signIn(new TestDevice(), other)).toBe(200);
    await until(async () => expect(await tries()).toEqual([1, 1]));
    advance(h, 600);
    h.mail.failure = refused;
    void h.app.sendNotices();
    await until(async () => expect(await tries()).toEqual([2, 2]));
    // The server's own trouble, with a number or not, costs one of them a try, and no more.
    advance(h, 1200);
    for (const [failure, then] of [[shut, [2, 3]], [unreachable, [3, 3]], [Object.assign(new Error(), { code: "EENVELOPE", responseCode: 421 }), [3, 4]]] as const) {
      if (then[1] === 4) advance(h, 2400);
      h.mail.failure = failure;
      await h.app.sendNotices();
      expect(await tries()).toEqual(then);
      expect(h.log.at(-1)).toContain(failure.code);
    }
    expect(h.mail.sent).toEqual([]);
  });

  it("goes before those of whoever had more", async () => {
    const other = await signUp(h, "outra@example.com");
    h.mail.sent.length = 0;
    h.mail.failure = unreachable;
    for (let i = 0; i < 3; i++) expect(await signIn()).toBe(200);
    expect(await signIn(new TestDevice(), other)).toBe(200);
    await until(async () => expect(await h.db.query("SELECT 1 FROM notices WHERE tries = 0")).toEqual([]));
    advance(h, 3600);
    h.mail.failure = null;
    void h.app.sendNotices();
    expect((await told()).map((sent) => sent.split(":")[0])).toEqual(["outra@example.com", ...Array(3).fill("dona@example.com")]);
  });

  it("goes on after the database failed", async () => {
    const { query } = h.db;
    h.db.query = async (sql, params) => { if (sql.startsWith("WITH due")) throw new Error("no database"); return query(sql, params); };
    expect(await signIn()).toBe(200);
    await until(() => expect(h.log.join("")).toContain("notices failed"));
    h.db.query = query;
    void h.app.sendNotices();
    expect(await told()).toEqual([newDevice]);
  });

  it("is sent once by two servers at the same time, and by no one again", async () => {
    const mailer = { async send(to: string, message: { subject: string; text: string }) { await new Promise((resolve) => setTimeout(resolve, 20)); h.mail.sent.push({ to, ...message }); } };
    const other = new NoticeSender({ db: h.db, now: () => h.clock.now, mailer } as unknown as Context, h.app.log);
    h.mail.failure = unreachable;
    for (let i = 0; i < 4; i++) expect(await signIn()).toBe(200);
    await until(async () => expect(await h.db.query("SELECT 1 FROM notices WHERE tries = 0")).toEqual([]));
    h.mail.failure = null;
    advance(h, 600);
    await Promise.all([h.app.sendNotices(), other.send()]);
    expect(await told()).toEqual(Array(4).fill(newDevice));
    advance(h, 86_400);
    void h.app.sendNotices();
    expect(await told()).toEqual([]);
  });

  // (PGlite has one connection, where nothing happens meanwhile.)
  it.runIf(process.env.TEST_DATABASE_URL)("another server is taking is left to it, and holds back no other", async () => {
    h.mail.failure = unreachable;
    for (let i = 0; i < 3; i++) expect(await signIn()).toBe(200);
    await until(async () => expect(await h.db.query("SELECT 1 FROM notices WHERE tries = 0")).toEqual([]));
    h.mail.failure = null;
    advance(h, 3600);
    await h.db.transaction(async (db) => {
      await db.query("SELECT 1 FROM notices ORDER BY next_try LIMIT 1 FOR UPDATE");
      void h.app.sendNotices();
      await until(() => expect(h.mail.sent).toHaveLength(2));
    });
    // That one stopped before it said it had: what it was taking is still due.
    await h.app.sendNotices();
    expect(await told()).toEqual(Array(3).fill(newDevice));
  });

  it("being sent is waited for when the API stops, and the others stay", async () => {
    h.mail.failure = unreachable;
    for (let i = 0; i < 3; i++) expect(await signIn()).toBe(200);
    await until(async () => expect(await h.db.query("SELECT 1 FROM notices WHERE tries = 0")).toEqual([]));
    let send = () => {}, closed = false;
    h.mail.failure = null;
    h.mail.held = new Promise((resolve) => { send = resolve; });
    advance(h, 600);
    void h.app.sendNotices();
    await until(() => expect(h.mail.sent).toHaveLength(1));
    const closing = h.app.close().then(() => { closed = true; });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(closed).toBe(false);
    send();
    await closing;
    expect(h.mail.sent).toHaveLength(1);
    expect(await h.db.query("SELECT 1 FROM notices WHERE next_try IS NOT NULL")).toHaveLength(2);
  });
});

describe("notices", () => {
  it("can't be kept from being sent by a stranger asking for codes", async () => {
    const start = async (email: string, on: Harness) => (await on.app.inject({ method: "POST", url: "/v1/signup/start", payload: { email } })).statusCode;
    for (let i = 0; i < 4; i++) await start(account.email, h);
    expect(await start(account.email, h)).toBe(429);
    await h.db.query("UPDATE mail_counts SET sent = 1000000");
    expect(await start("livre@example.com", h)).toBe(503);
    h.mail.sent.length = 0;
    expect(await signIn()).toBe(200);
    expect(await told()).toEqual([newDevice]);
  });

  it("are five a day of each kind to an account, which nobody else's use up", async () => {
    const other = await signUp(h, "outra@example.com"), first = h.clock.now;
    h.mail.sent.length = 0;
    for (let i = 0; i < 7; i++) expect(await signIn()).toBe(200);
    await until(() => expect(h.mail.sent).toHaveLength(5));
    // The fifth says so.
    expect(h.mail.sent.map(({ text }) => text.includes("Esta é a quinta mensagem como esta em 24 horas."))).toEqual([false, false, false, false, true]);
    expect(await told()).toEqual(Array(5).fill(newDevice));
    expect(await signIn(new TestDevice(), other)).toBe(200);
    expect(await told()).toEqual(["outra@example.com: A new device signed in to your Keys account"]);
    expect((await call("PUT", "/envelopes", { envelopes: envelopes(account.accountID, account.serverSalt), ...confirmation(h, account) })).statusCode).toBe(200);
    expect(await told()).toEqual([newAccess]);
    // Nor those confirmed with a code, the ones with the recovery sheet.
    await h.db.query("UPDATE notices SET event = 'authenticator' WHERE event = 'device'");
    const { change } = newAuthenticator(h, account);
    expect((await call("POST", "/authenticator", { ...change, kit: kitProof(h, account.accountID, account.kit, change.seed) })).statusCode).toBe(200);
    expect(await told()).toEqual([newSeed]);
    await h.db.query("UPDATE notices SET event = 'device' WHERE event = 'authenticator' AND NOT by_kit");
    h.clock.now = new Date(first.getTime() + 86_400_000);
    account.totpURI = totpURI(Buffer.from(change.seed, "base64"), account.email);
    expect(await signIn()).toBe(200);
    expect(await told()).toEqual([newDevice]);
  });

  it("left behind are sent as the API cleans up, which drops what is over and nothing else", async () => {
    h.mail.failure = unreachable;
    expect(await signIn()).toBe(200);
    await until(async () => expect((await row()).tries).toBe(1));
    h.mail.failure = null;
    advance(h, 600);
    await sweep(h.app, h.db, h.clock.now);
    expect(await told()).toEqual([newDevice]);
    const left = async () => (await Promise.all(["notices", "signups", "mail_counts", "sessions"].map((table) => h.db.query(`SELECT 1 FROM ${table}`)))).map((rows) => rows.length);
    // The one sent still counts today, and what signing up left is as it was.
    await h.app.inject({ method: "POST", url: "/v1/signup/start", payload: { email: "livre@example.com" } });
    const before = await left();
    expect(before.slice(0, 2)).toEqual([1, 1]);
    await sweep(h.app, h.db, h.clock.now);
    expect(await left()).toEqual(before);
    advance(h, 86_401);
    await sweep(h.app, h.db, h.clock.now);
    expect(await left()).toEqual([0, 0, 0, 2]);
    advance(h, 30 * 86_400);
    await sweep(h.app, h.db, h.clock.now);
    expect(await left()).toEqual([0, 0, 0, 0]);
  });

  it("say what happened and what to do in the account's language, with no link, address or code in them", () => {
    const events: Event[] = ["device", "signedOut", "authenticator", "keys", "access"], subjects = new Set<string>(), texts = new Set<string>();
    // Changing the keys is what takes out a device no list shows, and undoes what it left.
    const time = { en: /^When: December 30, 2026.{1,5}11:05\sPM \(UTC\)$/, es: /^Cuándo: 30 de diciembre de 2026.{1,8}23:05 \(UTC\)$/, pt: /^Quando: 30 de dezembro de 2026.{1,5}23:05 \(UTC\)$/ };
    const act = { en: "keeping only the devices you have with you", es: "dejando solo los dispositivos que tienes contigo", pt: "mantendo só os aparelhos que estão com você" };
    for (const language of languages) {
      for (const event of events) {
        for (const byKit of [false, true]) {
          for (const last of [false, true]) {
            const { subject, text } = noticeMessage({ event, byKit, last, happenedAt: new Date("2026-12-30T23:05:00Z") }, language), paragraphs = text.split("\n\n");
            subjects.add(subject);
            texts.add(text);
            // (What joins the date and the time depends on the version of Node.)
            expect(paragraphs[1]).toMatch(time[language]);
            expect(paragraphs[3]).toContain(act[language]);
            expect(paragraphs).toHaveLength(last ? 6 : 5);
            expect(`${subject}${text}`).not.toMatch(/http|www|@|\d{6}|undefined/);
          }
        }
      }
    }
    // Two of them can be confirmed with the recovery sheet too, and have a text for each way.
    expect([subjects.size, texts.size]).toEqual([15, 42]);
  });
});
