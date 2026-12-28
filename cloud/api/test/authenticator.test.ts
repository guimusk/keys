import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Purpose } from "../src/signatures.js";
import { type Account, advance, b64, blob, codeFor, deviceList, envelopes, type Harness, harness, kitProof, logIn, newAuthenticator, rotate, rotation, signUp, start, TestDevice, TestKit } from "./helpers.js";

let h: Harness;
let account: Account;
beforeEach(async () => { h = await harness(); account = await signUp(h); advance(h, 30); });
afterEach(async () => { await h.close(); });

const send = async (change: object, headers = {}) => {
  const response = await h.app.inject({ method: "POST", url: "/v1/authenticator", headers, payload: change });
  return [response.statusCode, response.json()];
};
/** The change confirmed by the account's kit, at the clock's time, sent with no session. */
const byKit = ({ change }: ReturnType<typeof newAuthenticator>, kit = account.kit) => ({ ...change, kit: kitProof(h, account.accountID, kit, change.seed) });
const done = [200, { ok: true }], loginFailed = [401, { error: "loginFailed" }], setJustNow = [409, { error: "setJustNow" }], badRequest = [400, { error: "badRequest" }];
/** Whether a new device gets in with the code this authenticator gives now. */
const signsIn = async (uri: string) => (await logIn(h, account, new TestDevice(), { totpCode: codeFor(uri, h.clock.now) })).statusCode === 200;

/** Runs `before` as a query starting with `text` is about to run: what happens while a request is on its way. */
function before(text: string, run: () => Promise<unknown>): void {
  const real = { query: h.db.query, transaction: h.db.transaction };
  const watch = (query: typeof h.db.query): typeof h.db.query => async (sql, params) => {
    if (sql.trimStart().startsWith(text) && h.db.query !== real.query) { Object.assign(h.db, real); await run(); }
    return query(sql, params);
  };
  h.db.query = watch(real.query);
}

describe("a new authenticator", () => {
  it("is set with the password and the recovery kit, signed in nowhere, and the old one stops", async () => {
    // Even once the tries at a code are used up, and they start again.
    for (let attempt = 0; attempt < 11; attempt++) await logIn(h, account, new TestDevice(), { totpCode: "000000" });
    expect(await signsIn(account.totpURI)).toBe(false);
    const made = newAuthenticator(h, account);
    expect(await send(byKit(made))).toEqual(done);
    // The code that proved it is spent.
    expect(await signsIn(made.uri)).toBe(false);
    advance(h, 30);
    expect(await signsIn(account.totpURI)).toBe(false);
    expect(await signsIn(made.uri)).toBe(true);
  });

  it("is set with the password and the old one's code on a device signed in, and nowhere else", async () => {
    const made = newAuthenticator(h, account), change = { ...made.change, totpCode: codeFor(account.totpURI, h.clock.now) };
    // One code alone, given away, isn't the whole account.
    expect(await send(change)).toEqual([401, { error: "signedOut" }]);
    const other = await signUp(h, "outra@example.com");
    expect(await send(change, other.auth)).toEqual(loginFailed);
    expect(await send({ ...change, totpCode: "000000" }, account.auth)).toEqual(loginFailed);
    expect(await send({ ...change, loginSecret: b64(32, 1) }, account.auth)).toEqual(loginFailed);
    expect(await send(change, account.auth)).toEqual(done);
    advance(h, 30);
    expect(await signsIn(account.totpURI)).toBe(false);
    expect(await signsIn(made.uri)).toBe(true);
  });

  it("has to work first", async () => {
    const change = byKit(newAuthenticator(h, account));
    for (const newCode of ["000000", "", codeFor(account.totpURI, h.clock.now)]) expect(await send({ ...change, newCode })).toEqual([400, { error: "wrongCode" }]);
    expect(await signsIn(account.totpURI)).toBe(true);
  });

  it("isn't set by the kit's word for anything else, or without the password", async () => {
    const { change } = newAuthenticator(h, account), { accountID, kit } = account;
    const other = await signUp(h, "outra@example.com"), proof = (...args: [string, TestDevice, string, object?]) => ({ kit: kitProof(h, ...args) });
    const wrong: Record<string, object> = {
      "another password": { ...proof(accountID, kit, change.seed), loginSecret: b64(32, 1) },
      "another seed": proof(accountID, kit, b64(20, 1)),
      "another account": proof(other.accountID, kit, change.seed),
      "another account's kit": proof(accountID, other.kit, change.seed),
      "a device in the kit's place": proof(accountID, account.device, change.seed),
      "another purpose": proof(accountID, kit, change.seed, { purpose: Purpose.kitRotation }),
      "too long ago": proof(accountID, kit, change.seed, { late: -301 }),
      "ahead of time": proof(accountID, kit, change.seed, { late: 301 }),
      "an email without an account": { ...proof(accountID, kit, change.seed), email: "ninguem@example.com" },
    };
    for (const [name, how] of Object.entries(wrong)) expect(await send({ ...change, ...how }), name).toEqual(loginFailed);
    // One or the other, so a wrong code is never passed over; and a seed of the size the app makes.
    expect(await send(change)).toEqual(badRequest);
    expect(await send({ ...change, ...proof(accountID, kit, change.seed), totpCode: "000000" })).toEqual(badRequest);
    expect(await send({ ...change, ...proof(accountID, kit, b64(10)), seed: b64(10) })).toEqual(badRequest);
    expect(await signsIn(account.totpURI)).toBe(true);
  });

  it("takes the kit in force, not the one a removal replaced", async () => {
    const oldKit = account.kit, newKit = new TestKit();
    expect((await rotate(h, account, rotation(account, { kit: newKit.record }).rotation)).statusCode).toBe(200);
    const made = newAuthenticator(h, account);
    expect(await send(byKit(made, oldKit))).toEqual(loginFailed);
    expect(await send(byKit(made, newKit))).toEqual(done);
  });
});

describe("tries at the password", () => {
  it("are ten per quarter hour for whoever has the sheet, however fast they come, and no stranger's count", async () => {
    const made = newAuthenticator(h, account), guess = { ...byKit(made), loginSecret: b64(32, 1) };
    const attempts = async () => (await h.db.query<{ n: number }>("SELECT kit_attempts AS n FROM accounts"))[0]?.n;
    // Without the kit's word, or with an old one, nothing counts.
    for (let attempt = 0; attempt < 12; attempt++) await send({ ...guess, kit: kitProof(h, account.accountID, new TestKit(), made.change.seed) });
    await send({ ...guess, kit: kitProof(h, account.accountID, account.kit, made.change.seed, { late: -301 }) });
    expect(await attempts()).toBe(0);
    const tries = await Promise.all(Array.from({ length: 25 }, () => send(guess)));
    expect(tries.every((answer) => JSON.stringify(answer) === JSON.stringify(loginFailed))).toBe(true);
    expect(await attempts()).toBe(10);
    // Even the right one waits, and says nothing different. Signing in with a code doesn't, nor
    // does the owner, signed in, removing whoever they like with the same sheet.
    expect(await send(byKit(made))).toEqual(loginFailed);
    expect(await signsIn(account.totpURI)).toBe(true);
    const remove = async (change: object) => {
      const body = { ...rotation(account, { kit: account.kit.record }).rotation, ...change };
      return (await h.app.inject({ method: "POST", url: "/v1/rotation", headers: account.auth, payload: { rotation: body, kit: account.kit.confirm(body, h.clock.now) } })).json();
    };
    // (Refused for keeping the kit, past the password.)
    expect(await remove({})).toEqual({ error: "wrongKit" });
    for (let attempt = 0; attempt < 10; attempt++) expect(await remove({ loginSecret: b64(32, 1) })).toEqual({ error: "loginFailed" });
    expect(await remove({})).toEqual({ error: "loginFailed" });
    advance(h, 15 * 60);
    expect(await send(byKit(newAuthenticator(h, account)))).toEqual(done);
    expect(await attempts()).toBe(0);
  });

  it("at the old one's code count with those at signing in", async () => {
    const { change } = newAuthenticator(h, account);
    for (let attempt = 0; attempt < 10; attempt++) expect(await send({ ...change, totpCode: "000000" }, account.auth)).toEqual(loginFailed);
    expect(await signsIn(account.totpURI)).toBe(false);
  });

  it("are limited per minute for one address, like signing in", async () => {
    const strict = await harness({ authPerMinute: 2 });
    const codes: number[] = [];
    for (let attempt = 0; attempt < 3; attempt++) codes.push((await strict.app.inject({ method: "POST", url: "/v1/authenticator", payload: {} })).statusCode);
    expect(codes).toEqual([400, 400, 429]);
    await strict.close();
  });
});

describe("the last authenticator set stays", () => {
  it("when a removal is taken as another is being set by what it replaces", async () => {
    const change = byKit(newAuthenticator(h, account));
    before("UPDATE accounts SET kit_attempts = 0", async () => expect((await rotate(h, account, rotation(account).rotation)).statusCode).toBe(200));
    expect(await send(change)).toEqual(loginFailed);
    advance(h, 30);
    expect(await signsIn(account.totpURI)).toBe(true);
  });

  it("when whoever has the old one was setting another, or signing in", async () => {
    const theirs = newAuthenticator(h, account), mine = newAuthenticator(h, account);
    // Their code is checked before mine is set, and what follows from it comes after.
    before("SELECT totp_last_step", async () => expect(await send(byKit(mine))).toEqual(done));
    expect(await send({ ...theirs.change, totpCode: codeFor(account.totpURI, h.clock.now, 1) }, account.auth)).toEqual(loginFailed);
    advance(h, 60);
    expect(await signsIn(theirs.uri)).toBe(false);
    expect(await signsIn(mine.uri)).toBe(true);
    const next = newAuthenticator(h, account);
    advance(h, 30);
    before("SELECT totp_last_step", async () => expect(await send({ ...byKit(next), newCode: codeFor(next.uri, h.clock.now) })).toEqual(done));
    expect((await logIn(h, account, new TestDevice(), { totpCode: codeFor(mine.uri, h.clock.now, 1) })).json()).toEqual({ error: "loginFailed" });
  });

  it("when an earlier request comes late, or the same one again", async () => {
    const first = newAuthenticator(h, account), late = byKit(first);
    advance(h, 1);
    const second = newAuthenticator(h, account), again = byKit(second);
    expect(await send(again)).toEqual(done);
    expect(await send(late)).toEqual(setJustNow);
    // Someone who saw the request has the seed, and so its next codes.
    advance(h, 200);
    expect(await send({ ...again, newCode: codeFor(second.uri, h.clock.now) })).toEqual(setJustNow);
    expect(await signsIn(second.uri)).toBe(true);
  });

  it("when it was set with the old one's code after the kit's word was given", async () => {
    const byWord = newAuthenticator(h, account), late = byKit(byWord), byCode = newAuthenticator(h, account);
    advance(h, 30);
    expect(await send({ ...byCode.change, totpCode: codeFor(account.totpURI, h.clock.now) }, account.auth)).toEqual(done);
    expect(await send(late)).toEqual(setJustNow);
    advance(h, 30);
    expect(await signsIn(byCode.uri)).toBe(true);
  });

  it("whatever the clocks say: a change by code takes nothing back from the time the kit's word had", async () => {
    // Set by the kit on a Mac four minutes ahead, then by code: the first request again.
    const ahead = newAuthenticator(h, account), again = { ...ahead.change, kit: kitProof(h, account.accountID, account.kit, ahead.change.seed, { late: 240 }) };
    expect(await send(again)).toEqual(done);
    advance(h, 30);
    const byCode = newAuthenticator(h, account);
    expect(await send({ ...byCode.change, totpCode: codeFor(ahead.uri, h.clock.now) }, account.auth)).toEqual(done);
    expect(await send({ ...again, newCode: codeFor(ahead.uri, h.clock.now) })).toEqual(setJustNow);
    // On a Mac with the right time the kit waits until then, and is told why.
    expect(await send(byKit(newAuthenticator(h, account)))).toEqual(setJustNow);
    advance(h, 240);
    expect(await send(byKit(newAuthenticator(h, account)))).toEqual(done);
  });

  it("without freeing a code already used, set again with the same seed", async () => {
    const made = newAuthenticator(h, account);
    expect(await send(byKit(made))).toEqual(done);
    advance(h, 30);
    expect(await signsIn(made.uri)).toBe(true);
    expect(await send(byKit(made))).toEqual(done);
    expect(await signsIn(made.uri)).toBe(false);
  });

  it("and nothing is set by a session that ended meanwhile", async () => {
    const made = newAuthenticator(h, account);
    before("SELECT totp_last_step", () => h.db.query("DELETE FROM sessions"));
    expect(await send({ ...made.change, totpCode: codeFor(account.totpURI, h.clock.now) }, account.auth)).toEqual([401, { error: "signedOut" }]);
    advance(h, 30);
    expect(await signsIn(account.totpURI)).toBe(true);
  });
});

describe("a code of the authenticator just replaced", () => {
  it("confirms nothing that was on its way", async () => {
    const forgotten = new TestDevice();
    await logIn(h, account, forgotten);
    const held = async () => Promise.all(["SELECT body FROM envelopes ORDER BY position", "SELECT device_id FROM devices ORDER BY 1", "SELECT id FROM sessions ORDER BY 1", "SELECT version FROM device_lists"].map((sql) => h.db.query(sql)));
    const other = (await h.db.query<{ id: string }>("SELECT id FROM sessions WHERE id <> $1", [account.sessionID]))[0]!.id;
    const attempts: Record<string, (proof: { loginSecret: string; totpCode: string }) => [string, string, object]> = {
      "a removal": ({ totpCode }) => ["POST", "/v1/rotation", { rotation: rotation(account).rotation, totpCode }],
      "the envelopes": (proof) => ["PUT", "/v1/envelopes", { ...proof, envelopes: envelopes(account.accountID, account.serverSalt) }],
      "a device forgotten": (proof) => ["POST", `/v1/devices/${forgotten.id}/remove`, proof],
      "a session ended": (proof) => ["POST", `/v1/sessions/${other}/end`, proof],
    };
    const was = await held();
    let uri = account.totpURI;
    for (const [name, attempt] of Object.entries(attempts)) {
      advance(h, 60);
      const made = newAuthenticator(h, account);
      before("SELECT totp_last_step", async () => expect(await send(byKit(made))).toEqual(done));
      const [method, url, payload] = attempt({ loginSecret: account.loginSecret, totpCode: codeFor(uri, h.clock.now, 1) });
      const response = await h.app.inject({ method: method as "POST", url, headers: account.auth, payload });
      expect([response.statusCode, response.json()], name).toEqual(loginFailed);
      uri = made.uri;
    }
    expect(await held()).toEqual(was);
  });
});

describe("whoever lost every device and the authenticator", () => {
  it("gets back in with the sheet and the password, and removes what was lost, even with the account full", async () => {
    await h.close();
    h = await harness({ quotaBytes: 1024 * 1024 });
    account = await signUp(h);
    advance(h, 30);
    const behind = new TestDevice();
    await logIn(h, account, behind);
    let vault = start;
    for (const size of [200 * 1024, 20 * 1024, 2 * 1024, 200, 1]) {
      for (let error: string | undefined; !error;) {
        const { head, error: refused } = (await h.app.inject({ method: "POST", url: "/v1/vault", headers: account.auth, payload: { blob: blob(account, vault.version + 1, vault.hash, { size }).blob } })).json();
        [vault, error] = [head ?? vault, refused];
      }
    }
    advance(h, 3600);

    const mac = new TestDevice(), made = newAuthenticator(h, account);
    expect(await send(byKit(made))).toEqual(done);
    advance(h, 30);
    const auth = { authorization: `Bearer ${(await logIn(h, account, mac, { totpCode: codeFor(made.uri, h.clock.now) })).json().token}` };
    const post = async (url: string, payload: object) => (await h.app.inject({ method: "POST", url, headers: auth, payload })).json();
    const trusted = deviceList(account.accountID, account.kit, 2, account.list.hash, 1, { vault, kit: account.kit.record });
    const list = { version: 2, hash: trusted.hash, epoch: 1 };
    expect(await post("/v1/devices", { list: trusted.list })).toEqual({ head: list });
    const next = rotation({ ...account, device: mac }, { list, vault });
    const answer = await post("/v1/rotation", { rotation: next.rotation, kit: account.kit.confirm(next.rotation, h.clock.now) });
    expect(answer).toMatchObject({ list: next.list, vault: next.vault });
    expect([...answer.removed].sort()).toEqual([account.deviceID, behind.id].sort());
  });
});
