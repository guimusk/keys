import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/db.js";
import { headOf } from "../src/routes/chains.js";
import { kitRotationStatement, Purpose } from "../src/signatures.js";
import type { ChainHead } from "../src/formats.js";
import { type Account, advance, b64, blob, codeFor, collect, confirmation, delivery, deviceList, envelopes, fillUp, type Harness, harness, logIn, rotate, rotation, signUp, start, TestDevice, TestKit, zeros } from "./helpers.js";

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
    accounts: "encode(login_salt || login_hash, 'hex') AS login", devices: "device_id, receipt", sessions: "id",
    envelopes: "body", vault_versions: "body, sealed", device_lists: "body", deliveries: "body",
  };
  const held: Record<string, unknown> = {};
  for (const [table, columns] of Object.entries(tables)) held[table] = await h.db.query(`SELECT ${columns} FROM ${table} ORDER BY 1`);
  return held;
}

/**
 * Runs `before` as the next transaction starts, or the one `at` that count: what happens while a
 * request is on its way. (A rotation's first only looks, before the code is spent.)
 */
function meanwhile(before: (db: Db) => Promise<unknown>, at = 1): void {
  const real = h.db.transaction;
  h.db.transaction = async (body) => {
    if (--at > 0) return real(body);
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
    expect(await read("/v1/vault?after=1")).toEqual({ head: made.vault, links: [made.rotation.blob.link], kept: [2] });
    expect(await read("/v1/vault/2")).toEqual({ blob: made.rotation.blob });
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
    meanwhile(() => h.app.inject({ method: "POST", url: "/v1/vault", headers: padAuth, payload: { blob: v1.blob } }), 2);
    const late = await rotate(h, account, made.rotation);
    expect(late.json()).toEqual({ error: "notNext", head: account.list, vault: { version: 1, hash: v1.hash, epoch: 1 } });
    expect(await h.db.query("SELECT 1 FROM devices")).toHaveLength(3);
    // Another rotation too: it says where things stand, not that the password was wrong.
    const vault = { version: 1, hash: v1.hash, epoch: 1 }, first = rotation(account, { staying: [pad], vault }), second = rotation(account, { staying: [pad], vault });
    advance(h, 30);
    meanwhile(async () => expect((await rotate(h, account, first.rotation)).statusCode).toBe(200), 2);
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
    // Said before the code is spent.
    advance(h, 30);
    const totpCode = codeFor(account.totpURI, h.clock.now), send = (staying: TestDevice[]) => post("/v1/rotation", { rotation: rotation(account, { staying }).rotation, totpCode });
    expect((await send([pad, unknown])).json().error).toBe("noSuchDevice");
    expect((await send([pad])).statusCode).toBe(200);
  });

  it("if what signed in until now would go on signing in", async () => {
    await refused(rotation(account, { newLoginSecret: account.loginSecret }).rotation, 400, "badRequest");
  });

  it("with a kit from before the last one, under any id", async () => {
    // The phone is removed, and may have kept the first sheet.
    const first = account.kit, second = new TestKit(), third = new TestKit();
    let made = rotation(account, { staying: [pad], kit: second.record });
    expect((await rotate(h, account, made.rotation)).statusCode).toBe(200);
    const now = () => ({ staying: [pad], list: made.list, vault: made.vault });
    for (const used of [first, second]) for (const kitID of [used.id, crypto.randomUUID()]) {
      await refused(rotation(account, { ...now(), kit: { ...used.record, kitID } }).rotation, 400, "wrongKit");
    }
    made = rotation(account, { ...now(), kit: third.record });
    expect((await rotate(h, account, made.rotation)).statusCode).toBe(200);
    for (const used of [first, second, third]) await refused(rotation(account, { ...now(), kit: used.record }).rotation, 400, "wrongKit");
  });
});

describe("a rotation around what no device takes", () => {
  type Heads = { list: ChainHead; vault: ChainHead };
  /** Where both chains stood while they were good: a version by the iPad, under the first list. */
  let good: Heads;
  beforeEach(async () => {
    const v1 = blob(account, 1, zeros, { signer: pad });
    expect((await post("/v1/vault", { blob: v1.blob }, padAuth)).statusCode).toBe(200);
    good = { list: account.list, vault: { version: 1, hash: v1.hash, epoch: 1 } };
  });

  const heads = async (): Promise<Heads> => ({ list: await headOf(h.db, "device_lists", account.accountID), vault: await headOf(h.db, "vault_versions", account.accountID) });
  /** `device` adds a list the server takes: what it seals, only the devices can tell. */
  const addList = async (device: TestDevice, auth: Auth) => {
    const { list, vault } = await heads();
    const made = deviceList(account.accountID, device, list.version + 1, list.hash, 1, { vault, kit: account.kit.record });
    expect((await post("/v1/devices", { list: made.list }, auth)).statusCode).toBe(200);
  };
  const addVersion = async (device: TestDevice, auth: Auth) => {
    const { list, vault } = await heads();
    expect((await post("/v1/vault", { blob: blob(account, vault.version + 1, vault.hash, { signer: device, list }).blob }, auth)).statusCode).toBe(200);
  };
  const around = (body: Record<string, unknown> & { newLoginSecret: string }, seen: Heads, auth = account.auth) => rotate(h, account, body, auth, seen);

  it("drops it, and what came after, with whoever wrote it", async () => {
    await addList(phone, phoneAuth);
    await addVersion(phone, phoneAuth);
    await addList(phone, phoneAuth);
    const seen = await heads(), made = rotation(account, { staying: [pad], ...good });
    expect([seen.list.version, seen.vault.version]).toEqual([3, 2]);
    // Not by itself: it might be something this device just hasn't read.
    expect((await rotate(h, account, made.rotation)).json()).toEqual({ error: "notNext", head: seen.list, vault: seen.vault });
    expect((await around(made.rotation, seen)).json()).toEqual({ list: made.list, vault: made.vault, removed: [phone.id] });
    // The chains go on as if it had never been, for who stays as for who comes next.
    expect((await collect(h, account, pad, { after: 1 })).json()).toEqual({ delivery: made.rotation.deliveries[1], head: made.list, lists: [made.rotation.list] });
    expect(await read("/v1/vault?after=1", padAuth)).toEqual({ head: made.vault, links: [made.rotation.blob.link], kept: [2] });
    expect(await read("/v1/vault/2", padAuth)).toEqual({ blob: made.rotation.blob });
    expect(await read("/v1/account", phoneAuth)).toEqual({ error: "signedOut" });
    const next = blob(account, 3, made.vault.hash, { signer: pad, list: made.list });
    expect((await post("/v1/vault", { blob: next.blob }, padAuth)).statusCode).toBe(200);
  });

  it("drops a version by one that only signed in, too", async () => {
    const stranger = new TestDevice(), strangerAuth = await signIn(stranger);
    await addVersion(stranger, strangerAuth);
    const made = rotation(account, { staying: [pad, phone], ...good });
    expect((await around(made.rotation, await heads())).json()).toEqual({ list: made.list, vault: made.vault, removed: [stranger.id] });
  });

  it("goes back to before the first version of all", async () => {
    const other = await signUp(h, "outra@example.com");
    const v1 = blob(other, 1, zeros), thief = new TestDevice();
    advance(h, 30);
    const thiefAuth = { authorization: `Bearer ${(await logIn(h, other, thief)).json().token}` };
    const theirs = blob(other, 1, zeros, { signer: thief });
    expect((await post("/v1/vault", { blob: theirs.blob }, thiefAuth)).statusCode).toBe(200);
    expect((await post("/v1/vault", { blob: v1.blob }, other.auth)).json().error).toBe("notNext");
    const made = rotation(other);
    expect((await rotate(h, other, made.rotation, other.auth, { list: other.list, vault: { version: 1, hash: theirs.hash, epoch: 1 } })).json()).toMatchObject({ vault: made.vault });
  });

  it("is written by a new Mac with the recovery kit, when no other device is left", async () => {
    await addList(phone, phoneAuth);
    const mac = new TestDevice(), auth = await signIn(mac), newKit = new TestKit();
    const made = rotation({ ...account, device: mac }, { ...good, adding: account.kit, kit: newKit.record });
    const send = (kit: TestKit, body: object = made.rotation) => heads().then((seen) => post("/v1/rotation", { rotation: body, around: seen, kit: kit.confirm(body, h.clock.now) }, auth));
    // The list that adds it is the kit's to sign, the one in force.
    const by = (device: TestDevice, signerID = account.kit.id) => ({ ...made.rotation, adding: deviceList(account.accountID, device, 2, account.list.hash, 1, { ...good, kit: account.kit.record, signerID }).list });
    expect((await send(account.kit, by(mac, mac.id))).json()).toEqual({ error: "badRequest" });
    expect((await send(account.kit, by(mac))).json()).toEqual({ error: "notSignedByThisDevice" });
    const { response, removed } = await send(account.kit).then((response) => ({ response, removed: response.json().removed as string[] }));
    expect(response.json()).toMatchObject({ list: made.list, vault: made.vault });
    expect(made.list.version).toBe(3);
    expect(removed.sort()).toEqual([account.deviceID, pad.id, phone.id].sort());
    expect((await read("/v1/devices?after=1", auth)).lists).toEqual([made.rotation.adding, made.rotation.list]);
  });

  it("has the last good version to go back to, whatever the only device left writes", async () => {
    const other = await signUp(h, "outra@example.com");
    const write = async (url: string, payload: object) => (await post(url, payload, other.auth)).json().head as ChainHead;
    const v1 = await write("/v1/vault", { blob: blob(other, 1, zeros).blob });
    let list = await write("/v1/devices", { list: deviceList(other.accountID, other.device, 2, other.list.hash, 1, { vault: v1, kit: other.kit.record }).list }), vault = v1;
    for (let version = 2; version <= 5; version++) vault = await write("/v1/vault", { blob: blob(other, version, vault.hash, { list }).blob });
    // Even once its contents are gone, the way there is whole.
    await h.db.query("UPDATE vault_versions SET sealed = NULL WHERE account_id = $1 AND version <= 3", [other.accountID]);
    advance(h, 30);
    const mac = new TestDevice(), auth = { authorization: `Bearer ${(await logIn(h, other, mac)).json().token}` };
    const versions = async () => { const { links, kept } = await read("/v1/vault", auth); return { links: links.map((link: { version: number }) => link.version), kept }; };
    expect(await versions()).toEqual({ links: [1, 2, 3, 4, 5], kept: [4, 5] });
    const made = rotation({ ...other, device: mac }, { list: other.list, vault: v1, adding: other.kit });
    expect((await rotate(h, other, made.rotation, auth, { list, vault })).json()).toEqual({ list: made.list, vault: made.vault, removed: [other.deviceID] });
    expect(await versions()).toEqual({ links: [1, 2], kept: [2] });
  });

  it("isn't needed for a new Mac to get in and remove the rest in one write", async () => {
    const mac = new TestDevice(), auth = await signIn(mac);
    const made = rotation({ ...account, device: mac }, { staying: [pad], ...good, adding: account.kit });
    expect((await rotate(h, account, made.rotation, auth)).json()).toMatchObject({ list: made.list, vault: made.vault });
  });

  describe("is refused, and changes nothing,", () => {
    const refused = async (made: { rotation: Record<string, unknown> & { newLoginSecret: string } }, seen: Heads, status: number, error: string, extra: object = {}) => {
      const before = await everything();
      const response = await around(made.rotation, seen);
      expect([response.statusCode, response.json()]).toEqual([status, { error, ...extra }]);
      expect(await everything()).toEqual(before);
    };

    it("once anything was written since it was made, without spending the code", async () => {
      await addList(phone, phoneAuth);
      const seen = await heads(), made = rotation(account, { staying: [pad], ...good });
      await addList(phone, phoneAuth);
      const now = await heads();
      await refused(made, seen, 409, "notNext", { head: now.list, vault: now.vault });
      await refused(made, { ...now, vault: { ...now.vault, hash: zeros } }, 409, "notNext", { head: now.list, vault: now.vault });
      // As it is being taken, too.
      meanwhile(() => addList(phone, phoneAuth), 2);
      const late = await around(made.rotation, now);
      expect(late.json()).toMatchObject({ error: "notNext", head: { version: 4 } });
      // A device that goes on writing is forgotten first, which stops it there.
      expect((await post(`/v1/devices/${phone.id}/remove`, confirmation(h, account))).statusCode).toBe(200);
      const last = await heads();
      expect((await post("/v1/devices", { list: deviceList(account.accountID, phone, 5, last.list.hash, 1, { vault: last.vault, kit: account.kit.record }).list }, phoneAuth)).json()).toEqual({ error: "signedOut" });
      advance(h, 30);
      const code = codeFor(account.totpURI, h.clock.now), send = (list: Heads) => post("/v1/rotation", { rotation: made.rotation, around: list, totpCode: code });
      expect((await send(now)).json().error).toBe("notNext");
      expect((await send(last)).json()).toMatchObject({ removed: [] });
    });

    it("if someone who stays wrote any of it", async () => {
      // A version, then a list: going back to between them drops the list alone.
      await addVersion(pad, padAuth);
      const between = { ...good, vault: (await heads()).vault };
      await addList(phone, phoneAuth);
      await refused(rotation(account, { staying: [pad], ...good }), await heads(), 400, "writerStays", { devices: [pad.id] });
      await addList(pad, padAuth);
      await refused(rotation(account, { staying: [pad], ...between }), await heads(), 400, "writerStays", { devices: [pad.id] });
      await refused(rotation(account, { staying: [pad], ...good }), await heads(), 400, "writerStays", { devices: [pad.id] });
      // The one writing it as well: what it wrote before, and never heard was taken.
      await addVersion(account.device, account.auth);
      await refused(rotation(account, good), await heads(), 400, "writerStays", { devices: [account.deviceID] });
    });

    it("if a device that stays sent it, signed with the recovery kit", async () => {
      const { list, vault } = await heads();
      expect((await post("/v1/devices", { list: deviceList(account.accountID, account.kit, 2, list.hash, 1, { vault, kit: account.kit.record }).list }, phoneAuth)).statusCode).toBe(200);
      await refused(rotation(account, { staying: [pad, phone], ...good }), await heads(), 400, "writerStays", { devices: [phone.id] });
      expect((await around(rotation(account, { staying: [pad], ...good }).rotation, await heads())).json()).toMatchObject({ removed: [phone.id] });
    });

    it("by what one moment says, when another removal gets there first", async () => {
      await addList(phone, phoneAuth);
      const seen = await heads(), mine = rotation(account, { staying: [pad], ...good }), theirs = rotation({ ...account, device: pad }, { staying: [account.device], ...good });
      advance(h, 30);
      const totpCode = codeFor(account.totpURI, h.clock.now), real = h.db.query;
      // Between two looks at the chains, were they not held.
      h.db.query = async (text, params) => {
        if (/FROM (device_lists|vault_versions)/.test(text)) { h.db.query = real; await around(theirs.rotation, seen, padAuth); }
        return real(text, params);
      };
      const response = await post("/v1/rotation", { rotation: mine.rotation, around: seen, totpCode });
      h.db.query = real;
      expect(response.json()).toMatchObject({ list: mine.list, vault: mine.vault });
    });

    it("unless it goes back to a point the account was at", async () => {
      // v2 under the first list, a second list, and v3 under it, all by the phone.
      await addVersion(phone, phoneAuth);
      const second = (await heads()).vault;
      await addList(phone, phoneAuth);
      const list = (await heads()).list;
      await addVersion(phone, phoneAuth);
      const seen = await heads(), wrong = (point: Heads) => refused(rotation(account, { staying: [pad], ...point }), seen, 400, "wrongBase");
      await wrong({ ...good, list: { ...good.list, hash: zeros } });
      await wrong({ ...good, vault: { ...good.vault, hash: b64(32, 1) } });
      await wrong({ list: { ...start, epoch: 1 }, vault: start });
      await wrong({ ...good, vault: { ...start, hash: b64(32, 1) } });
      await wrong({ ...good, vault: { ...good.vault, version: 9 } });
      await wrong({ list: { ...list, version: 9 }, vault: second });
      // One chain back and the other not: a list naming a version dropped, a version naming a list dropped.
      await wrong({ list, vault: good.vault });
      await wrong({ list: good.list, vault: seen.vault });
      expect((await around(rotation(account, { staying: [pad], list: good.list, vault: second }).rotation, seen)).statusCode).toBe(200);
    });

    it("if it would undo a change of keys", async () => {
      // The iPad removes everyone else but this device, which goes back to before that.
      const made = rotation({ ...account, device: pad }, { staying: [account.device], ...good });
      expect((await rotate(h, account, made.rotation, padAuth)).statusCode).toBe(200);
      await refused(rotation(account, good), await heads(), 400, "wrongBase");
    });
  });

  it("happens whole or not at all, wherever it stops", async () => {
    await addList(phone, phoneAuth);
    await addVersion(phone, phoneAuth);
    const mac = new TestDevice(), auth = await signIn(mac), seen = await heads(), before = await everything();
    const { rotation: body } = rotation({ ...account, device: mac }, { staying: [pad], ...good, adding: account.kit });
    const real = h.db.transaction;
    let steps = 0;
    for (let failing = 1; ; failing++) {
      let query = 0;
      h.db.transaction = (run) => real((db) => run({ ...db, query: async (text, params) => {
        if (++query === failing) throw new Error("the power went out");
        return db.query(text, params);
      } }));
      const response = await around(body, seen, auth);
      h.db.transaction = real;
      if (response.statusCode === 200) break;
      expect(response.statusCode).toBe(500);
      expect(await everything()).toEqual(before);
      steps = failing;
    }
    expect(steps).toBeGreaterThan(35);
  });
});

describe("a rotation and room", () => {
  it("fits an account that a device filled, but not without end", async () => {
    const quotaBytes = 3 * 1024 * 1024, small = await harness({ quotaBytes });
    const owner = await signUp(small);
    const vault = await fillUp(small, owner, start, quotaBytes);
    const first = rotation(owner, { vault, size: 500 * 1024 });
    expect((await rotate(small, owner, first.rotation)).json()).toMatchObject({ vault: first.vault });
    await small.close();
  });

  it("ends a quarter past the quota, to the last byte, the keys it sends included", async () => {
    const quotaBytes = 3 * 1024 * 1024, small = await harness({ quotaBytes });
    const owner = await signUp(small);
    const { list, blob: { link }, deliveries } = rotation(owner).rotation;
    // Three bytes take four in base64.
    const left = quotaBytes * 1.25 - [list, link, ...deliveries].reduce((total, item) => total + JSON.stringify(item).length, 0), size = Math.floor(left / 4) * 3;
    const over = blob(owner, 1, zeros, { size: 2.5 * 1024 * 1024 });
    expect((await small.app.inject({ method: "POST", url: "/v1/vault", headers: owner.auth, payload: { blob: over.blob } })).json()).toEqual({ error: "quotaReached" });
    expect((await rotate(small, owner, rotation(owner, { size: size + 3 }).rotation)).json()).toEqual({ error: "quotaReached" });
    expect((await rotate(small, owner, rotation(owner, { size }).rotation)).statusCode).toBe(200);
    await small.close();
  });

  it("is taken ten times a day", async () => {
    let owner = account, vault: ChainHead = start;
    const change = async () => {
      const kit = new TestKit(), made = rotation(owner, { vault, kit: kit.record }), answer = await rotate(h, owner, made.rotation);
      if (answer.statusCode === 200) [owner, vault] = [{ ...owner, kit, list: made.list, loginSecret: made.rotation.newLoginSecret }, made.vault];
      return answer;
    };
    // One that began a day ago is no longer counted, whatever was added since.
    expect((await change()).statusCode).toBe(200);
    advance(h, 12 * 3600);
    const more = deviceList(owner.accountID, owner.device, owner.list.version + 1, owner.list.hash, owner.list.epoch, { vault, kit: owner.kit.record });
    expect((await h.app.inject({ method: "POST", url: "/v1/devices", headers: owner.auth, payload: { list: more.list } })).statusCode).toBe(200);
    owner = { ...owner, list: { ...owner.list, version: more.list.version, hash: more.hash } };
    advance(h, 12 * 3600);
    for (let i = 0; i < 10; i++) expect((await change()).statusCode).toBe(200);
    const refused = await change();
    expect([refused.statusCode, refused.json()]).toEqual([429, { error: "tooManyRotations" }]);
    // Nor are other accounts'.
    const other = await signUp(h, "outra@example.com");
    expect((await rotate(h, other, rotation(other).rotation)).statusCode).toBe(200);
    advance(h, 24 * 3600);
    expect((await change()).statusCode).toBe(200);
  });
});

describe("device lists and room", () => {
  const quotaBytes = 4 * 1024 * 1024;
  let small: Harness;
  let owner: Account;
  let list: ChainHead;
  let vault: ChainHead;
  beforeEach(async () => {
    small = await harness({ quotaBytes });
    owner = await signUp(small);
    [list, vault] = [owner.list, start];
  });
  afterEach(async () => { await small.close(); });

  const send = async (url: string, payload: object, auth = owner.auth) => (await small.app.inject({ method: "POST", url, headers: auth, payload })).json();
  const enter = async (device: TestDevice): Promise<Auth> => {
    advance(small, 30);
    return { authorization: `Bearer ${(await logIn(small, owner, device)).json().token}` };
  };
  /** Lists by `signer` until not even a small one fits; how much of the quota all that is there takes. */
  const fill = async (signer: TestDevice) => {
    for (const size of [80 * 1024, 15 * 1024, 1500, 150, 1]) {
      for (let error: string | undefined; !error;) {
        const answer = await send("/v1/devices", { list: deviceList(owner.accountID, signer, list.version + 1, list.hash, 1, { vault, kit: owner.kit.record, size }).list });
        [list, error] = [answer.head ?? list, answer.error];
        if (error) expect(error).toBe("quotaReached");
      }
    }
    const [row] = await small.db.query<{ used: string }>("SELECT ((SELECT sum(size) FROM device_lists) + (SELECT COALESCE(sum(size + COALESCE(octet_length(sealed), 0)), 0) FROM vault_versions))::text AS used");
    return Number(row!.used) / quotaBytes;
  };
  /** Full to the last bytes of `part` of the quota. */
  const full = (used: number, part: number) => { expect(used).toBeLessThanOrEqual(part); expect(used).toBeGreaterThan(part - 2000 / quotaBytes); };

  it("leave most of it for the vault, however many a device added before it was removed", async () => {
    full(await fill(owner.device), 1 / 8);
    // With the recovery kit too, a little more.
    full(await fill(owner.kit), 1 / 8 + 1 / 32);
    const mac = new TestDevice(), auth = await enter(mac);
    const made = rotation({ ...owner, device: mac }, { list, vault, adding: owner.kit });
    expect((await rotate(small, owner, made.rotation, auth)).json()).toMatchObject({ list: made.list, vault: made.vault });
    // From here on there is room again, for the vault and for lists.
    const { head } = await send("/v1/vault", { blob: blob({ ...owner, device: mac }, 2, made.vault.hash, { list: made.list, size: 1.5 * 1024 * 1024 }).blob }, auth);
    expect(head).toMatchObject({ version: 2 });
    const next = deviceList(owner.accountID, mac, made.list.version + 1, made.list.hash, 2, { vault: head, kit: made.rotation.list.kit, size: 100 * 1024 });
    expect(await send("/v1/devices", { list: next.list }, auth)).toMatchObject({ head: { epoch: 2 } });
  });

  it("leave room for the removal in a full account, even with the recovery kit in the wrong hands", async () => {
    vault = await fillUp(small, owner, vault, quotaBytes);
    full(await fill(owner.kit), 1 + 1 / 32);
    const mac = new TestDevice(), auth = await enter(mac);
    // Most of the quarter a rotation may take.
    const made = rotation({ ...owner, device: mac }, { list, vault, adding: owner.kit, size: 600 * 1024 });
    expect((await rotate(small, owner, made.rotation, auth)).json()).toMatchObject({ list: made.list, vault: made.vault });
  });
});

describe("a device removed while its request is on its way", () => {
  const removed = (at?: number) => meanwhile((db) => db.query("DELETE FROM devices WHERE device_id = $1", [pad.id]), at);

  it("writes nothing", async () => {
    const before = await everything();
    const rotating = () => rotate(h, account, rotation({ ...account, device: pad }).rotation, padAuth);
    const attempts: (() => ReturnType<typeof post>)[] = [
      () => post("/v1/vault", { blob: blob(account, 1, zeros, { signer: pad }).blob }, padAuth),
      () => post("/v1/devices", { list: deviceList(account.accountID, pad, 2, account.list.hash, 1, { kit: account.kit.record }).list }, padAuth),
      () => post(`/v1/devices/${phone.id}/remove`, confirmation(h, account), padAuth),
      () => h.app.inject({ method: "PUT", url: "/v1/envelopes", headers: padAuth, payload: { envelopes: envelopes(account.accountID, account.serverSalt), ...confirmation(h, account) } }),
      rotating,
      () => post(`/v1/sessions/${account.sessionID}/end`, confirmation(h, account), padAuth),
      () => post("/v1/pairing", {}, padAuth),
    ];
    for (const attempt of attempts) {
      removed();
      expect((await attempt()).json()).toEqual({ error: "signedOut" });
      padAuth = await signIn(pad);
    }
    removed(2);
    expect((await rotating()).json()).toEqual({ error: "signedOut" });
    padAuth = await signIn(pad);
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
