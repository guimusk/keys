import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Account, advance, b64, blob, confirmation, deviceList, type Harness, harness, logIn, rotate, rotation, signUp, start, TestDevice, TestKit, zeros } from "./helpers.js";

let h: Harness;
let account: Account;
beforeEach(async () => { h = await harness(); account = await signUp(h); });
afterEach(async () => { await h.close(); });

const postBlob = (item: unknown, auth = account.auth) => h.app.inject({ method: "POST", url: "/v1/vault", headers: auth, payload: { blob: item } });
const postList = (item: unknown, auth = account.auth) => h.app.inject({ method: "POST", url: "/v1/devices", headers: auth, payload: { list: item } });

describe("a device list's size", () => {
  it("leaves the recovery kit more room than a device can fill", async () => {
    let head = account.list;
    const add = async (signer: TestDevice, size: number) => {
      const answer = (await postList(deviceList(account.accountID, signer, head.version + 1, head.hash, 1, { kit: account.kit.record, size }).list)).json();
      head = answer.head ?? head;
      return answer.error ?? "taken";
    };
    const most = 1024 * 1024;
    expect(await add(account.device, most + 1)).toBe("badRequest");
    expect(await add(account.device, most)).toBe("taken");
    expect(await add(account.kit, 1.25 * most + 1)).toBe("badRequest");
    expect(await add(account.kit, 1.25 * most)).toBe("taken");
  });
});

describe("the vault's versions", () => {
  it("are taken one after the other, each naming the one before", async () => {
    const v1 = blob(account, 1, zeros);
    expect((await postBlob(v1.blob)).json()).toEqual({ head: { version: 1, hash: v1.hash, epoch: 1 } });
    const v2 = blob(account, 2, v1.hash);
    expect((await postBlob(v2.blob)).statusCode).toBe(200);
    const read = (await h.app.inject({ method: "GET", url: "/v1/vault?after=1", headers: account.auth })).json();
    expect(read.head).toEqual({ version: 2, hash: v2.hash, epoch: 1 });
    expect(read.blobs).toEqual([v2.blob]);
  });

  it("refuse a second writer, a fork or a gap, and say where both chains are", async () => {
    const v1 = blob(account, 1, zeros);
    await postBlob(v1.blob);
    const head = { version: 1, hash: v1.hash, epoch: 1 };
    for (const item of [
      blob(account, 1, zeros).blob, // the same number again
      blob(account, 2, b64(32, 1)).blob, // not after the head
      blob(account, 3, v1.hash).blob, // a gap
    ]) {
      const response = await postBlob(item);
      expect(response.statusCode).toBe(409);
      expect(response.json()).toEqual({ error: "notNext", head, list: account.list });
    }
  });

  it("name the device list in force, and are at its epoch", async () => {
    const v1 = blob(account, 1, zeros);
    await postBlob(v1.blob);
    const vault = { version: 1, hash: v1.hash, epoch: 1 };
    const next = deviceList(account.accountID, account.device, 2, account.list.hash, 1, { vault, kit: account.kit.record });
    const list = { version: 2, hash: next.hash, epoch: 1 };
    // Not one yet to come,
    expect((await postBlob(blob(account, 2, v1.hash, { list }).blob)).statusCode).toBe(409);
    expect((await postList(next.list)).statusCode).toBe(200);
    // nor the one replaced, as a device that hasn't heard (or was removed) would write,
    const late = await postBlob(blob(account, 2, v1.hash).blob);
    expect(late.statusCode).toBe(409);
    expect(late.json()).toEqual({ error: "notNext", head: vault, list });
    // nor its number with another list's hash, or an epoch no device will ever reach.
    for (const wrong of [{ ...list, hash: b64(32, 1) }, { ...list, epoch: 4_294_967_295 }]) {
      expect((await postBlob(blob(account, 2, v1.hash, { list: wrong }).blob)).statusCode).toBe(409);
    }
    expect((await postBlob(blob(account, 2, v1.hash, { list }).blob)).json().head).toMatchObject({ version: 2, epoch: 1 });
  });

  it("must be signed by the device whose session sends them, with its own key", async () => {
    const stranger = new TestDevice();
    // Signed by another key, under this device's id.
    const forged = blob(account, 1, zeros, { signer: Object.assign(stranger, { id: account.deviceID }) }).blob;
    expect((await postBlob(forged)).json().error).toBe("notSignedByThisDevice");
    // Signed by another device of the account, sent with this session.
    const phone = new TestDevice();
    advance(h, 30);
    await logIn(h, account, phone);
    expect((await postBlob(blob(account, 1, zeros, { signer: phone }).blob)).json().error).toBe("notSignedByThisDevice");
    // Changed after it was signed.
    const { link, sealed } = blob(account, 1, zeros).blob;
    expect((await postBlob({ link: { ...link, createdAtMillis: 1 }, sealed })).json().error).toBe("notSignedByThisDevice");
  });

  it("are the account's own", async () => {
    const other = await signUp(h, "other@example.com");
    expect((await postBlob(blob(account, 1, zeros, { signer: other.device }).blob, other.auth)).json().error).toBe("otherAccount");
    await postBlob(blob(account, 1, zeros).blob);
    expect((await h.app.inject({ method: "GET", url: "/v1/vault", headers: other.auth })).json().blobs).toEqual([]);
    expect((await h.app.inject({ method: "GET", url: "/v1/vault" })).statusCode).toBe(401);
  });

  it("must be well formed", async () => {
    const { link, sealed } = blob(account, 1, zeros).blob;
    for (const broken of [
      { link: { ...link, format: "keys-cloud-blob/1" }, sealed }, // the first format, which nothing was stored in
      { link: { ...link, previousHash: "not base64!" }, sealed },
      { link: { ...link, previousHash: b64(31) }, sealed },
      { link: { ...link, signature: b64(70) }, sealed },
      { link: { ...link, version: 2 ** 60 }, sealed },
      { link, sealed: "AB==" }, // decodes, but isn't how Swift would write it
      { link, sealed: b64(100, 1) }, // not what the link names
      { link },
    ]) {
      expect((await postBlob(broken)).statusCode).toBe(400);
    }
  });

  it("fit the account's quota", async () => {
    const small = await harness({ quotaBytes: 3 * 1024 * 1024 });
    const owner = await signUp(small);
    // A second device that hasn't read anything yet keeps every version.
    const phone = new TestDevice();
    advance(small, 30);
    const phoneAuth = { authorization: `Bearer ${(await logIn(small, owner, phone)).json().token}` };
    let previous = zeros;
    for (let version = 1; version <= 3; version++) {
      const item = blob(owner, version, previous, { size: 700 * 1024 });
      const response = await small.app.inject({ method: "POST", url: "/v1/vault", headers: owner.auth, payload: { blob: item.blob } });
      expect(response.statusCode).toBe(200);
      previous = item.hash;
    }
    const tooMuch = blob(owner, 4, previous, { size: 900 * 1024 }).blob;
    expect((await small.app.inject({ method: "POST", url: "/v1/vault", headers: owner.auth, payload: { blob: tooMuch } })).json().error).toBe("quotaReached");
    // Once the phone has caught up, the versions it went past make room.
    await small.app.inject({ method: "GET", url: "/v1/vault?after=3", headers: phoneAuth });
    expect((await small.app.inject({ method: "POST", url: "/v1/vault", headers: owner.auth, payload: { blob: tooMuch } })).statusCode).toBe(200);
    await small.close();
  });

  it("go once every device holds a later one, never the head", async () => {
    const phone = new TestDevice();
    advance(h, 30);
    const phoneAuth = { authorization: `Bearer ${(await logIn(h, account, phone)).json().token}` };
    const kept = async () => (await h.db.query<{ version: string }>("SELECT version::text FROM vault_versions ORDER BY vault_versions.version")).map((row) => Number(row.version));
    const write = async (version: number, previous: string) => {
      const item = blob(account, version, previous);
      expect((await postBlob(item.blob)).statusCode).toBe(200);
      return item.hash;
    };
    let previous = zeros;
    for (let version = 1; version <= 3; version++) previous = await write(version, previous);
    expect(await kept()).toEqual([1, 2, 3]);
    // The phone holds 2, which stays: a rotation may have to go back to it.
    await h.app.inject({ method: "GET", url: "/v1/vault?after=2", headers: phoneAuth });
    previous = await write(4, previous);
    expect(await kept()).toEqual([2, 3, 4]);
    // A device can't claim more than there is.
    await h.app.inject({ method: "GET", url: "/v1/vault?after=99", headers: phoneAuth });
    expect(await h.db.query("SELECT vault_seen::text AS seen FROM devices WHERE device_id = $1", [phone.id])).toEqual([{ seen: "4" }]);
    previous = await write(5, previous);
    expect(await kept()).toEqual([4, 5]);
    // Behind again, the phone keeps what it hasn't read.
    previous = await write(6, previous);
    previous = await write(7, previous);
    expect(await kept()).toEqual([4, 5, 6, 7]);
    // Removed, a device holds nothing back; the head always stays.
    expect((await h.app.inject({ method: "POST", url: `/v1/devices/${phone.id}/remove`, headers: account.auth, payload: confirmation(h, account) })).statusCode).toBe(200);
    await write(8, previous);
    expect(await kept()).toEqual([7, 8]);
  });

  it("go on past any number of digits, and a device far behind walks them all", async () => {
    const phone = new TestDevice();
    advance(h, 30);
    const phoneAuth = { authorization: `Bearer ${(await logIn(h, account, phone)).json().token}` };
    const hashes: string[] = [];
    for (let version = 1; version <= 120; version++) {
      const item = blob(account, version, hashes.at(-1) ?? zeros, { size: 64 });
      const response = await postBlob(item.blob);
      expect(response.json()).toEqual({ head: { version, hash: item.hash, epoch: 1 } });
      hashes.push(item.hash);
    }
    // The phone, as KeysCore walks: what follows the version it holds, until it reaches the head.
    let held = { version: 0, hash: zeros };
    for (let reads = 0; held.version < 120; reads++) {
      expect(reads).toBeLessThan(20);
      const read = (await h.app.inject({ method: "GET", url: `/v1/vault?after=${held.version}`, headers: phoneAuth })).json();
      expect(read.head).toEqual({ version: 120, hash: hashes[119], epoch: 1 });
      for (const item of read.blobs) {
        expect(item.link).toMatchObject({ version: held.version + 1, previousHash: held.hash });
        held = { version: item.link.version, hash: hashes[item.link.version - 1]! };
      }
    }
  });

  it("are read a few megabytes at a time, never past the cap", async () => {
    const roomy = await harness({ quotaBytes: 64 * 1024 * 1024 });
    const owner = await signUp(roomy);
    const phone = new TestDevice();
    advance(roomy, 30);
    await logIn(roomy, owner, phone);
    let previous = zeros;
    for (let version = 1; version <= 3; version++) {
      const item = blob(owner, version, previous, { size: 2 * 1024 * 1024 });
      expect((await roomy.app.inject({ method: "POST", url: "/v1/vault", headers: owner.auth, payload: { blob: item.blob } })).statusCode).toBe(200);
      previous = item.hash;
    }
    // About 2.8 MB each as JSON: two fit in 8 MiB, the third would pass it.
    const read = (await roomy.app.inject({ method: "GET", url: "/v1/vault", headers: owner.auth })).json();
    expect(read.blobs.map((item: { link: { version: number } }) => item.link.version)).toEqual([1, 2]);
    await roomy.close();
  });
});

describe("the device list", () => {
  it("starts with the one written at sign-up, and stays at its epoch: only a rotation raises it", async () => {
    const read = (await h.app.inject({ method: "GET", url: "/v1/devices", headers: account.auth })).json();
    expect(read.head.version).toBe(1);
    expect(read.lists).toHaveLength(1);
    for (const epoch of [2, 3, 4_294_967_295]) {
      // A new key without the vault under it, the envelopes and the keys for each device.
      const alone = await postList(deviceList(account.accountID, account.device, 2, read.head.hash, epoch).list);
      expect([alone.statusCode, alone.json().error]).toEqual([400, "wrongEpoch"]);
    }
    const rotated = rotation(account);
    expect((await rotate(h, account, rotated.rotation)).statusCode).toBe(200);
    const back = deviceList(account.accountID, account.device, 3, rotated.list.hash, 1, { vault: rotated.vault, kit: rotated.rotation.list.kit });
    expect((await postList(back.list)).json().error).toBe("wrongEpoch");
  });

  it("goes on past any number of digits, its epoch with it", async () => {
    let list = account.list;
    let vault = start;
    let kit = account.kit.record;
    // A device added and one removed, in turn.
    for (let version = 2; version <= 120; version += 2) {
      const next = deviceList(account.accountID, account.device, version, list.hash, list.epoch, { vault, kit });
      const added = { version, hash: next.hash, epoch: version / 2 };
      expect((await postList(next.list)).json()).toEqual({ head: added });
      const rotated = rotation(account, { list: added, vault });
      expect((await rotate(h, account, rotated.rotation)).json()).toEqual({ list: { version: version + 1, hash: rotated.list.hash, epoch: version / 2 + 1 }, vault: rotated.vault, removed: [] });
      ({ list, vault } = rotated);
      kit = rotated.rotation.list.kit;
    }
    // A version is held to that list, not to one from ten lists ago.
    expect((await postBlob(blob(account, 61, vault.hash).blob)).statusCode).toBe(409);
    expect((await postBlob(blob(account, 61, vault.hash, { list }).blob)).json().head).toMatchObject({ version: 61, epoch: 61 });
  });

  it("names the vault's newest version, so one written meanwhile is read first", async () => {
    const v1 = blob(account, 1, zeros);
    await postBlob(v1.blob);
    const vault = { version: 1, hash: v1.hash, epoch: 1 };
    const write = (named: typeof vault) => postList(deviceList(account.accountID, account.device, 2, account.list.hash, 1, { vault: named, kit: account.kit.record }).list);
    const late = await write(start);
    expect(late.statusCode).toBe(409);
    expect(late.json()).toEqual({ error: "notNext", head: account.list, vault });
    for (const wrong of [{ ...vault, version: 2 }, { ...vault, hash: b64(32, 1) }, { ...vault, epoch: 0 }]) expect((await write(wrong)).statusCode).toBe(409);
    expect((await write(vault)).statusCode).toBe(200);
  });
});

describe("the recovery kit", () => {
  const next = (signer: TestDevice, epoch = 1, options: Parameters<typeof deviceList>[5] = {}) =>
    deviceList(account.accountID, signer, 2, account.list.hash, epoch, { kit: account.kit.record, ...options });

  it("signs the list that gets a new device trusted, sent by that device", async () => {
    const mac = new TestDevice();
    advance(h, 30);
    const auth = { authorization: `Bearer ${(await logIn(h, account, mac)).json().token}` };
    const v1 = blob(account, 1, zeros);
    await postBlob(v1.blob);
    const list = next(account.kit, 1, { vault: { version: 1, hash: v1.hash, epoch: 1 } });
    const head = { version: 2, hash: list.hash, epoch: 1 };
    expect((await postList(list.list, auth)).json()).toEqual({ head });
    expect((await postBlob(blob(account, 2, v1.hash, { signer: mac, list: head }).blob, auth)).statusCode).toBe(200);
  });

  it("is replaced only with the vault key, never by itself", async () => {
    const other = new TestKit();
    for (const wrong of [
      next(account.device, 1, { kit: other.record }), // another kit, the same key in use
      next(account.device, 1, { kit: { ...account.kit.record, signingKey: other.publicKey } }),
      next(account.device, 1, { kit: { ...other.record, signingKey: account.kit.publicKey } }),
      next(account.kit, 1, { kit: other.record }), // the kit, taking over
    ]) {
      const response = await postList(wrong.list);
      expect([response.statusCode, response.json().error]).toEqual([400, "wrongKit"]);
    }
    const rotated = rotation(account, { kit: other.record });
    expect((await rotate(h, account, rotated.rotation)).statusCode).toBe(200);
    // The old one signs nothing more; the new one does.
    const third = (signer: TestDevice) => postList(deviceList(account.accountID, signer, 3, rotated.list.hash, 2, { vault: rotated.vault, kit: other.record }).list);
    expect((await third(account.kit)).json().error).toBe("notSignedByThisDevice");
    expect((await third(other)).statusCode).toBe(200);
  });

  it("signs with its own key, and nothing but lists", async () => {
    const forged = next(new TestDevice(), 1, { signerID: account.kit.id });
    expect((await postList(forged.list)).json().error).toBe("notSignedByThisDevice");
    expect((await postBlob(blob(account, 1, zeros, { signer: account.kit }).blob)).json().error).toBe("notSignedByThisDevice");
    // Another account's kit is a stranger here.
    const other = await signUp(h, "other@example.com");
    expect((await postList(next(other.kit).list)).json().error).toBe("notSignedByThisDevice");
  });
});
