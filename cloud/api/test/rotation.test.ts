import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/db.js";
import { kitRotationStatement, Purpose } from "../src/signatures.js";
import { type Account, advance, b64, blob, codeFor, collect, confirmation, delivery, deviceList, envelopes, type Harness, harness, logIn, rotate, rotation, signUp, start, TestDevice, TestKit, zeros } from "./helpers.js";

type Auth = { authorization: string };
let h: Harness;
let account: Account;
let pad: TestDevice;
let phone: TestDevice;
let padAuth: Auth;
let phoneAuth: Auth;

const signIn = async (device: TestDevice): Promise<Auth> => {
  advance(h, 30);
  return { authorization: `Bearer ${(await logIn(h, account, device)).json().token}` };
};
beforeEach(async () => {
  h = await harness();
  account = await signUp(h);
  [pad, phone] = [new TestDevice(), new TestDevice()];
  [padAuth, phoneAuth] = [await signIn(pad), await signIn(phone)];
});
afterEach(async () => { await h.close(); });

const read = async (url: string, auth = account.auth) => (await h.app.inject({ method: "GET", url, headers: auth })).json();
const post = (url: string, payload: object, auth = account.auth) => h.app.inject({ method: "POST", url, headers: auth, payload });

/** Everything the server holds of the account, but what trying a code leaves behind. */
async function everything(): Promise<Record<string, unknown>> {
  const tables = {
    accounts: "encode(login_salt || login_hash, 'hex') AS login", devices: "device_id, vault_seen::text AS seen", sessions: "id",
    envelopes: "body", vault_versions: "body", device_lists: "body", deliveries: "body",
  };
  const held: Record<string, unknown> = {};
  for (const [table, columns] of Object.entries(tables)) held[table] = await h.db.query(`SELECT ${columns} FROM ${table} ORDER BY 1`);
  return held;
}

/** Runs `before` as the next transaction starts: what happens while a request is on its way. */
function meanwhile(before: (db: Db) => Promise<unknown>): void {
  const real = h.db.transaction;
  h.db.transaction = async (body) => {
    h.db.transaction = real;
    await before(h.db);
    return real(body);
  };
}

describe("a device removed, and every key changed with it", () => {
  it("is one write: the list, the vault, the envelopes, the keys for who stays, and what signs in", async () => {
    const v1 = blob(account, 1, zeros);
    await post("/v1/vault", { blob: v1.blob });
    const vault = { version: 1, hash: v1.hash, epoch: 1 };
    const made = rotation(account, { staying: [pad], vault });
    const old = account.loginSecret;
    expect((await rotate(h, account, made.rotation)).json()).toEqual({ list: made.list, vault: made.vault, removed: [phone.id] });

    expect((await read("/v1/devices?after=1")).lists).toEqual([made.rotation.list]);
    expect(await read("/v1/vault?after=1")).toEqual({ head: made.vault, blobs: [made.rotation.blob] });
    expect((await read("/v1/envelopes")).envelopes).toEqual(made.rotation.envelopes);
    // Who wrote it is sent the keys too: it may never hear that it was taken.
    for (const [i, device] of [account.device, pad].entries()) {
      expect((await collect(h, account, device)).json().delivery).toEqual(made.rotation.deliveries[i]);
    }
    // The phone is out, and what it knew signs nobody in.
    expect(await read("/v1/vault", phoneAuth)).toEqual({ error: "signedOut" });
    advance(h, 30);
    expect((await logIn(h, account, phone, { loginSecret: old })).json().error).toBe("loginFailed");
    expect((await logIn(h, account, pad)).statusCode).toBe(200);
    // Who stays writes on, under the new list.
    const next = blob(account, 3, made.vault.hash, { signer: pad, list: made.list });
    expect((await post("/v1/vault", { blob: next.blob }, padAuth)).statusCode).toBe(200);
  });

  it("can be confirmed by the recovery kit, for whoever lost the authenticator", async () => {
    const oldKit = account.kit, newKit = new TestKit();
    const send = (rotation: object, kit: TestKit) => post("/v1/rotation", { rotation, kit: kit.confirm(rotation, h.clock.now) });
    // Even once the tries at a code are used up.
    advance(h, 30);
    for (let attempt = 0; attempt < 11; attempt++) await logIn(h, account, pad, { totpCode: "000000" });
    const made = rotation(account, { staying: [pad], kit: newKit.record });
    expect((await send(made.rotation, oldKit)).json()).toEqual({ list: made.list, vault: made.vault, removed: [phone.id] });
    // From here on it is the new kit that confirms, and the old one nothing.
    const next = rotation({ ...account, loginSecret: made.rotation.newLoginSecret }, { staying: [pad], list: made.list, vault: made.vault });
    expect((await send(next.rotation, oldKit)).json()).toEqual({ error: "loginFailed" });
    expect((await send(next.rotation, newKit)).statusCode).toBe(200);
  });

  it("happens whole or not at all, wherever it stops", async () => {
    await post("/v1/vault", { blob: blob(account, 1, zeros).blob });
    const vault = (await read("/v1/vault")).head;
    const before = await everything();
    const { rotation: body } = rotation(account, { staying: [pad], vault });
    const real = h.db.transaction;
    let steps = 0;
    for (let failing = 1; ; failing++) {
      let query = 0;
      h.db.transaction = (run) => real((db) => run({ ...db, query: async (text, params) => {
        if (++query === failing) throw new Error("the power went out");
        return db.query(text, params);
      } }));
      const response = await rotate(h, account, body);
      h.db.transaction = real;
      if (response.statusCode === 200) break;
      expect(response.statusCode).toBe(500);
      expect(await everything()).toEqual(before);
      steps = failing;
    }
    // Every statement of it, one after the other.
    expect(steps).toBeGreaterThan(20);
    expect((await read("/v1/devices")).head.epoch).toBe(2);
    expect((await read("/v1/vault")).head.epoch).toBe(2);
  });

  it("changes the keys with nobody leaving", async () => {
    const made = rotation(account, { staying: [pad, phone] });
    expect((await rotate(h, account, made.rotation)).json().removed).toEqual([]);
    expect((await collect(h, account, phone)).json().delivery).toEqual(made.rotation.deliveries[2]);
  });

  it("leaves out whoever isn't sent the keys, trusted or not", async () => {
    const stranger = await signIn(new TestDevice());
    const made = rotation(account);
    expect((await rotate(h, account, made.rotation)).json().removed).toHaveLength(3);
    for (const auth of [padAuth, phoneAuth, stranger]) expect(await read("/v1/account", auth)).toEqual({ error: "signedOut" });
    expect((await read("/v1/account")).deviceID).toBe(account.deviceID);
  });
});

describe("a rotation is refused, and changes nothing,", () => {
  const refused = async (body: Record<string, unknown> & { newLoginSecret: string }, status: number, error: string, extra: object = {}) => {
    const before = await everything();
    const response = await rotate(h, account, body);
    expect([response.statusCode, response.json()]).toEqual([status, { error, ...extra }]);
    expect(await everything()).toEqual(before);
  };

  it("without the password and a fresh code", async () => {
    const made = rotation(account, { staying: [pad] });
    await refused({ ...made.rotation, loginSecret: b64(32, 1) }, 401, "loginFailed");
    const send = (totpCode: string) => post("/v1/rotation", { rotation: made.rotation, totpCode });
    expect((await send("000000")).json().error).toBe("loginFailed");
    advance(h, 30);
    const code = codeFor(account.totpURI, h.clock.now);
    expect((await send(code)).statusCode).toBe(200);
    // The same code again, for the next one: spent.
    const next = rotation({ ...account, loginSecret: made.rotation.newLoginSecret }, { staying: [pad], list: made.list, vault: made.vault });
    expect((await post("/v1/rotation", { rotation: next.rotation, totpCode: code })).json()).toEqual({ error: "loginFailed" });
    advance(h, 30);
    expect((await post("/v1/rotation", { rotation: next.rotation, totpCode: codeFor(account.totpURI, h.clock.now) })).statusCode).toBe(200);
  });

  it("with the recovery kit's word for anything else, or without the password", async () => {
    const made = rotation(account, { staying: [pad] }).rotation, { kit } = account, before = await everything(), now = h.clock.now;
    const send = async (body: object, change: object = {}) => {
      const response = await post("/v1/rotation", { rotation: { ...made, ...change }, ...body });
      return [response.statusCode, response.json().error];
    };
    const good = kit.confirm(made, now), by = (who: TestDevice, purpose: string) => ({ ...good, signature: who.sign(purpose, kitRotationStatement(made as never, good.timestamp)) });
    const wrong = {
      "another removal": kit.confirm(rotation(account, { staying: [pad] }).rotation, now),
      "what signs in after it, changed": kit.confirm({ ...made, newLoginSecret: b64(32, 9) }, now),
      "another time": { ...good, timestamp: good.timestamp + 1 },
      "too long ago": kit.confirm(made, new Date(now.getTime() - 301_000)),
      "as a device list": by(kit, Purpose.deviceList),
      "by the kit it brings": new TestKit().confirm(made, now),
      "by the device": by(account.device, Purpose.kitRotation),
    };
    for (const [name, proof] of Object.entries(wrong)) expect(await send({ kit: proof }), name).toEqual([401, "loginFailed"]);
    expect(await send({ kit: good }, { loginSecret: b64(32, 1) })).toEqual([401, "loginFailed"]);
    // One or the other, so a wrong code is never passed over.
    expect(await send({ kit: good, totpCode: "000000" })).toEqual([400, "badRequest"]);
    expect(await send({})).toEqual([400, "badRequest"]);
    expect(await everything()).toEqual(before);
    expect(await send({ kit: good })).toEqual([200, undefined]);
  });

  it("when another device wrote first, without spending the code", async () => {
    const made = rotation(account, { staying: [pad] });
    const v1 = blob(account, 1, zeros, { signer: pad });
    await post("/v1/vault", { blob: v1.blob }, padAuth);
    const vault = { version: 1, hash: v1.hash, epoch: 1 };
    await refused(made.rotation, 409, "notNext", { head: account.list, vault });
    const again = rotation(account, { staying: [pad], vault });
    expect((await post("/v1/rotation", { rotation: again.rotation, totpCode: codeFor(account.totpURI, h.clock.now) })).statusCode).toBe(200);
    // Two at once: the second names chains that have moved on.
    await refused(rotation(account, { staying: [pad], vault }).rotation, 409, "notNext", { head: again.list, vault: again.vault });
  });

  it("when another device writes as it is being taken", async () => {
    const made = rotation(account, { staying: [pad] });
    const v1 = blob(account, 1, zeros, { signer: pad });
    meanwhile(() => h.app.inject({ method: "POST", url: "/v1/vault", headers: padAuth, payload: { blob: v1.blob } }));
    const late = await rotate(h, account, made.rotation);
    expect(late.json()).toEqual({ error: "notNext", head: account.list, vault: { version: 1, hash: v1.hash, epoch: 1 } });
    expect(await h.db.query("SELECT 1 FROM devices")).toHaveLength(3);
    // Another rotation too: it says where things stand, not that the password was wrong.
    const vault = { version: 1, hash: v1.hash, epoch: 1 }, first = rotation(account, { staying: [pad], vault }), second = rotation(account, { staying: [pad], vault });
    advance(h, 30);
    meanwhile(async () => expect((await rotate(h, account, first.rotation)).statusCode).toBe(200));
    expect((await post("/v1/rotation", { rotation: second.rotation, totpCode: codeFor(account.totpURI, h.clock.now) })).json()).toEqual({ error: "notNext", head: first.list, vault: first.vault });
  });

  it("unless the epoch goes up by one, with a new kit, signed by the device", async () => {
    await refused(rotation(account, { epoch: 1, kit: account.kit.record }).rotation, 400, "wrongEpoch");
    await refused(rotation(account, { epoch: 3 }).rotation, 400, "wrongEpoch");
    await refused(rotation(account, { kit: account.kit.record }).rotation, 400, "wrongKit");
    await refused(rotation(account, { kit: { ...new TestKit().record, signingKey: account.kit.publicKey } }).rotation, 400, "wrongKit");
    // The kit adds a device, and takes nothing over.
    await refused(rotation(account, { signer: account.kit }).rotation, 400, "wrongKit");
    await refused(rotation(account, { signer: pad }).rotation, 403, "notSignedByThisDevice");
  });

  it("unless every part of it belongs together", async () => {
    const made = rotation(account, { staying: [pad] });
    const other = rotation(account, { staying: [pad] });
    // The vault under another list than the one it comes with, or not the next version.
    await refused({ ...made.rotation, blob: other.rotation.blob, deliveries: other.rotation.deliveries }, 409, "notNext", { head: start, list: made.list });
    await refused({ ...made.rotation, blob: blob(account, 2, zeros, { list: made.list }).blob }, 409, "notNext", { head: start, list: made.list });
    // Envelopes that would leave the new key without a way in.
    for (const list of [envelopes(account.accountID, account.serverSalt, 1), envelopes(account.accountID, b64(32, 1), 2), [1, 2].map(() => envelopes(account.accountID, account.serverSalt, 2)[0])]) {
      await refused({ ...made.rotation, envelopes: list }, 400, "badEnvelopes");
    }
    const { list: _list, ...without } = made.rotation;
    await refused(without, 400, "badRequest");
  });

  it("unless each device that stays gets the keys, once, from this one", async () => {
    const made = rotation(account, { staying: [pad] });
    const [mine, theirs] = made.rotation.deliveries;
    const sent = (deliveries: unknown[]) => ({ ...made.rotation, deliveries });
    // Not to itself, twice to one, or for another list.
    await refused(sent([theirs]), 400, "badDeliveries");
    await refused(sent([mine, theirs, theirs]), 400, "badDeliveries");
    await refused(sent([mine, delivery(account.accountID, account.device, pad.id, account.list)]), 400, "badDeliveries");
    await refused(sent([mine, delivery(crypto.randomUUID(), account.device, pad.id, made.list)]), 400, "badDeliveries");
    await refused(sent([mine, delivery(account.accountID, pad, pad.id, made.list)]), 403, "notSignedByThisDevice");
    await refused(sent([mine, { ...theirs, recipientID: phone.id.toUpperCase() }]), 403, "notSignedByThisDevice");
    // Signed with this device's key, and said to be from another.
    const posing: TestDevice = Object.create(account.device, { id: { value: phone.id } });
    await refused(sent([mine, delivery(account.accountID, posing, pad.id, made.list)]), 403, "notSignedByThisDevice");
    await refused(sent([]), 400, "badRequest");
    // One the server doesn't know (forgotten, or paired and never signed in) has to leave the list.
    const unknown = new TestDevice();
    await refused(rotation(account, { staying: [pad, unknown] }).rotation, 404, "noSuchDevice", { devices: [unknown.id] });
  });

  it("if what signed in until now would go on signing in", async () => {
    await refused(rotation(account, { newLoginSecret: account.loginSecret }).rotation, 400, "badRequest");
  });

  it("before its body is read, for whoever isn't signed in", async () => {
    const response = await h.app.inject({ method: "POST", url: "/v1/rotation", headers: { "content-type": "application/json", "content-length": String(200 * 1024 * 1024) }, payload: "{" });
    expect(response.json()).toEqual({ error: "signedOut" });
  });
});

describe("a rotation and room", () => {
  it("fits an account that a device filled, even with another far behind", async () => {
    const small = await harness({ quotaBytes: 3 * 1024 * 1024 });
    const owner = await signUp(small);
    advance(small, 30);
    // An iPad that stays and was never opened again: no version since then can go.
    const behind = new TestDevice();
    await logIn(small, owner, behind);
    let vault = start;
    const write = async (size: number) => {
      const item = blob(owner, vault.version + 1, vault.hash, { size });
      const response = await small.app.inject({ method: "POST", url: "/v1/vault", headers: owner.auth, payload: { blob: item.blob } });
      if (response.statusCode === 200) vault = response.json().head;
      return response.json().error;
    };
    // Full to the last bytes: not even a device list fits.
    for (const size of [700 * 1024, 70 * 1024, 7 * 1024, 700, 1]) {
      let error: string | undefined;
      while (!error) error = await write(size);
      expect(error).toBe("quotaReached");
    }
    const first = rotation(owner, { staying: [behind], vault, size: 500 * 1024 });
    expect((await rotate(small, owner, first.rotation)).json()).toMatchObject({ vault: first.vault });
    // Not without end: a quarter past the quota, and only a rotation.
    const second = { list: first.list, vault: first.vault, size: 500 * 1024 };
    expect((await rotate(small, owner, rotation(owner, { ...second, staying: [behind] }).rotation)).json()).toEqual({ error: "quotaReached" });
    // Leaving the iPad out frees what was kept for it.
    expect((await rotate(small, owner, rotation(owner, second).rotation)).statusCode).toBe(200);
    expect(await small.db.query("SELECT 1 FROM vault_versions")).toHaveLength(1);
    await small.close();
  });
});

describe("a device removed while its request is on its way", () => {
  const removed = () => meanwhile((db) => db.query("DELETE FROM devices WHERE device_id = $1", [pad.id]));

  it("writes nothing", async () => {
    const before = await everything();
    const attempts: (() => ReturnType<typeof post>)[] = [
      () => post("/v1/vault", { blob: blob(account, 1, zeros, { signer: pad }).blob }, padAuth),
      () => post("/v1/devices", { list: deviceList(account.accountID, pad, 2, account.list.hash, 1, { kit: account.kit.record }).list }, padAuth),
      () => post(`/v1/devices/${phone.id}/remove`, confirmation(h, account), padAuth),
      () => h.app.inject({ method: "PUT", url: "/v1/envelopes", headers: padAuth, payload: { envelopes: envelopes(account.accountID, account.serverSalt), ...confirmation(h, account) } }),
      () => rotate(h, account, rotation({ ...account, device: pad }).rotation, padAuth),
      () => post(`/v1/sessions/${account.sessionID}/end`, confirmation(h, account), padAuth),
      () => post("/v1/pairing", {}, padAuth),
    ];
    for (const attempt of attempts) {
      removed();
      expect((await attempt()).json()).toEqual({ error: "signedOut" });
      padAuth = await signIn(pad);
    }
    const after = await everything();
    for (const table of ["accounts", "envelopes", "vault_versions", "device_lists", "deliveries"]) expect(after[table]).toEqual(before[table]);
    expect(after.devices).toHaveLength(3);
    expect((await read("/v1/account")).deviceID).toBe(account.deviceID);
    expect(await h.db.query("SELECT 1 FROM pairing_channels")).toEqual([]);
  });

  it("doesn't sign back in with what was just replaced", async () => {
    const made = rotation(account, { staying: [pad] });
    advance(h, 30);
    meanwhile(async () => { expect((await rotate(h, account, made.rotation)).statusCode).toBe(200); });
    expect((await logIn(h, account, phone)).json()).toEqual({ error: "loginFailed" });
    expect(await h.db.query("SELECT 1 FROM devices WHERE device_id = $1", [phone.id])).toEqual([]);
  });
});
