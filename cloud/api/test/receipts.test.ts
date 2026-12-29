import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ChainHead } from "../src/formats.js";
import { Purpose } from "../src/signatures.js";
import { type Account, advance, b64, blob, collect, deviceList, type Harness, harness, logIn, receipt, rotate, rotation, signUp, start, TestDevice, upper, zeros } from "./helpers.js";

type Auth = { authorization: string };
let h: Harness;
let account: Account;
let pad: TestDevice;
let padAuth: Auth;
let v1: ChainHead;

const signIn = async (device: TestDevice): Promise<Auth> => {
  advance(h, 30);
  return { authorization: `Bearer ${(await logIn(h, account, device)).json().token}` };
};
beforeEach(async () => {
  h = await harness();
  account = await signUp(h);
  pad = new TestDevice();
  padAuth = await signIn(pad);
  v1 = await write("/v1/vault", { blob: blob(account, 1, zeros).blob });
});
afterEach(async () => { await h.close(); });

/** Writes the next of either chain: where it then stands. */
const write = async (url: string, payload: object, auth: Auth = account.auth): Promise<ChainHead> => (await h.app.inject({ method: "POST", url, headers: auth, payload })).json().head;
/** Sends one with no session, as a device whose own has ended does. */
const send = async (item: object) => {
  const response = await h.app.inject({ method: "POST", url: "/v1/receipts", payload: { receipt: item } });
  return [response.statusCode, response.json()];
};
const taken = [200, { ok: true }], refused = [401, { error: "loginFailed" }];
const kept = async (auth: Auth = account.auth) => (await h.app.inject({ method: "GET", url: "/v1/receipts", headers: auth })).json().receipts;

describe("how far each device has read", () => {
  it("is kept as it was signed, one of each, and handed to the others", async () => {
    const byMac = receipt(account, account.device, account.list, v1), byPad = receipt(account, pad, account.list, start);
    expect(await kept()).toEqual([]);
    for (const item of [byMac, byPad]) expect(await send(item)).toEqual(taken);
    for (const auth of [account.auth, padAuth]) {
      const all = await kept(auth);
      expect(all).toHaveLength(2);
      expect(all).toEqual(expect.arrayContaining([byMac, byPad]));
    }
    // To nobody else.
    const other = await signUp(h, "outra@example.com");
    expect(await kept(other.auth)).toEqual([]);
    expect((await h.app.inject({ method: "GET", url: "/v1/receipts" })).json()).toEqual({ error: "signedOut" });
  });

  it("is said by a device that has only just got its new keys, its session long over", async () => {
    const made = rotation(account, { staying: [pad], vault: v1 });
    expect((await rotate(h, account, made.rotation)).statusCode).toBe(200);
    advance(h, 40 * 86_400);
    const { head } = (await collect(h, account, pad)).json(), said = receipt(account, pad, head, v1);
    expect(await send(said)).toEqual(taken);
    expect(await kept(await signIn(account.device))).toEqual([said]);
  });

  it("never goes back to an older one", async () => {
    const list = deviceList(account.accountID, account.device, 2, account.list.hash, 1, { vault: v1, kit: account.kit.record });
    const l2 = await write("/v1/devices", { list: list.list }), v2 = await write("/v1/vault", { blob: blob({ ...account, list: l2 }, 2, v1.hash).blob });
    // Each comes after the one before it: by the list, then by the version, whatever its device's clock says.
    const inOrder = [
      receipt(account, pad, account.list, start, 9), receipt(account, pad, account.list, v1, 5),
      receipt(account, pad, l2, start, 4), receipt(account, pad, l2, v1, 3), receipt(account, pad, l2, v2, 2),
    ];
    for (const [i, item] of inOrder.entries()) {
      expect(await send(item)).toEqual(taken);
      expect(await kept()).toEqual([item]);
      for (const older of inOrder.slice(0, i)) expect(await send(older)).toEqual(taken);
      expect(await kept()).toEqual([item]);
    }
    // With nothing new read, the last one said stays: its clock was wrong, and was put right.
    const again = receipt(account, pad, l2, v2, 1);
    expect(await send(again)).toEqual(taken);
    expect(await kept()).toEqual([again]);
    // So does one that says the app was updated since, and reads a later format.
    const updated = receipt(account, pad, l2, v2, 1, Purpose.receipt, 3);
    expect(await send(updated)).toEqual(taken);
    expect(await kept()).toEqual([updated]);
    // Sent again, by whoever kept it, the one from before doesn't hide that.
    expect(await send(again)).toEqual(taken);
    expect(await kept()).toEqual([updated]);
  });

  it("has to be somewhere the account has been", async () => {
    const elsewhere = [409, { error: "otherHistory" }];
    const never: [ChainHead, ChainHead][] = [
      [{ ...account.list, hash: b64(32, 9) }, v1], [{ ...account.list, epoch: 2 }, v1], [{ ...account.list, version: 2 }, v1],
      [account.list, { ...v1, hash: b64(32, 9) }], [account.list, { ...v1, epoch: 2 }], [account.list, { ...v1, version: 2 }],
      [account.list, { ...start, hash: b64(32, 9) }], [account.list, { ...start, epoch: 1 }],
    ];
    for (const [list, vault] of never) expect(await send(receipt(account, pad, list, vault))).toEqual(elsewhere);
    expect(await kept()).toEqual([]);
  });

  it("is taken only as its device signed it, and says no more to anyone else", async () => {
    const good = receipt(account, pad, account.list, v1);
    const other = await signUp(h, "outra@example.com");
    const posing: TestDevice = Object.create(new TestDevice(), { id: { value: pad.id } });
    const wrong = [
      // Not signed in, the iPad's id under another key, and for another purpose.
      receipt(account, new TestDevice(), account.list, v1), receipt(account, posing, account.list, v1), receipt(account, pad, account.list, v1, 1, Purpose.login),
      // Changed since, each part of it.
      { ...good, accountID: upper(other.accountID) }, { ...good, deviceID: upper(account.deviceID) }, { ...good, list: { ...good.list, version: 2 } }, { ...good, vault: start },
      { ...good, reads: 3 }, { ...good, createdAtMillis: 2 }, { ...good, signature: b64(64) },
      // An account that isn't.
      receipt({ accountID: crypto.randomUUID() }, pad, account.list, v1),
    ];
    for (const item of wrong) expect(await send(item)).toEqual(refused);
    expect(await kept()).toEqual([]);
  });

  it("has the shape KeysCore gives it", async () => {
    const good = receipt(account, pad, account.list, v1);
    for (const change of [{ format: "keys-cloud-receipt/1" }, { format: "keys-cloud-receipt/3" }, { format: "keys-cloud-blob/2" }, { list: start }, { reads: 1 }, { reads: 2.5 }, { reads: 2 ** 32 }, { createdAtMillis: 1.5 }, { signature: b64(63) }, { vault: { ...v1, hash: b64(31) } }]) {
      expect(await send({ ...good, ...change })).toEqual([400, { error: "badRequest" }]);
    }
    expect(await send({ ...good, note: "a".repeat(4096) })).toEqual([413, { error: "tooLarge" }]);
    // What isn't signed isn't kept.
    expect(await send({ ...good, note: "a" })).toEqual(taken);
    expect(await kept()).toEqual([good]);
  });

  it("goes with its device", async () => {
    const good = receipt(account, pad, account.list, v1);
    expect(await send(good)).toEqual(taken);
    expect((await rotate(h, account, rotation(account, { vault: v1 }).rotation)).json()).toMatchObject({ removed: [pad.id] });
    expect(await kept()).toEqual([]);
    expect(await send(good)).toEqual(refused);
  });

  it("is not taken from a device whose key was replaced while it was on its way", async () => {
    const real = h.db.transaction, other = new TestDevice();
    h.db.transaction = async (body) => {
      h.db.transaction = real;
      await h.db.query("UPDATE devices SET signing_key = $2 WHERE device_id = $1", [pad.id, Buffer.from(other.publicKey, "base64")]);
      return real(body);
    };
    await send(receipt(account, pad, account.list, v1));
    expect(await kept()).toEqual([]);
  });

  it("is forgotten when what it names is gone around, and the numbers are free again", async () => {
    // A phone writes a list, or a version, that no device should take. The iPad's app did all the same.
    for (const chain of ["list", "vault"] as const) {
      const phone = new TestDevice(), phoneAuth = await signIn(phone);
      const vault: ChainHead = (await h.app.inject({ method: "GET", url: "/v1/vault", headers: account.auth })).json().head;
      const list: ChainHead = (await h.app.inject({ method: "GET", url: "/v1/devices", headers: account.auth })).json().head;
      const { kit } = (await h.app.inject({ method: "GET", url: `/v1/devices?after=${list.version - 1}`, headers: account.auth })).json().lists[0];
      const wrong = chain === "list"
        ? { list: await write("/v1/devices", { list: deviceList(account.accountID, phone, list.version + 1, list.hash, list.epoch, { vault, kit }).list }, phoneAuth), vault }
        : { list, vault: await write("/v1/vault", { blob: blob({ ...account, list }, vault.version + 1, vault.hash, { signer: phone }).blob }, phoneAuth) };
      const byMac = receipt(account, account.device, list, vault);
      expect(await send(byMac)).toEqual(taken);
      expect(await send(receipt(account, pad, wrong.list, wrong.vault, 9))).toEqual(taken);

      const made = rotation(account, { staying: [pad], list, vault });
      expect((await rotate(h, account, made.rotation, account.auth, wrong)).json()).toMatchObject({ removed: [phone.id] });
      expect(await kept()).toEqual([byMac]);
      // The iPad's next is at the same numbers, or lower ones, and made earlier.
      const next = receipt(account, pad, made.list, vault, 1);
      expect(await send(next)).toEqual(taken);
      expect(await kept()).toEqual(expect.arrayContaining([byMac, next]));
    }
  });
});
