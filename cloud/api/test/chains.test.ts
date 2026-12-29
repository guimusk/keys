import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Account, advance, b64, blob, confirmation, deviceList, type Harness, harness, logIn, rotate, rotation, signUp, start, TestDevice, TestKit, zeros } from "./helpers.js";

let h: Harness;
let account: Account;
beforeEach(async () => { h = await harness(); account = await signUp(h); });
afterEach(async () => { await h.close(); });

const postBlob = (item: unknown, auth = account.auth) => h.app.inject({ method: "POST", url: "/v1/vault", headers: auth, payload: { blob: item } });
const read = async (url: string, auth = account.auth) => (await h.app.inject({ method: "GET", url, headers: auth })).json();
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
    expect(await read("/v1/vault?after=1")).toEqual({ head: { version: 2, hash: v2.hash, epoch: 1 }, links: [v2.blob.link], kept: [2] });
    expect(await read("/v1/vault")).toMatchObject({ links: [v1.blob.link, v2.blob.link], kept: [1, 2] });
    for (const { blob: item } of [v1, v2]) expect(await read(`/v1/vault/${item.link.version}`)).toEqual({ blob: item });
    for (const version of ["3", "9007199254740991"]) expect(await read(`/v1/vault/${version}`)).toEqual({ error: "notKept" });
    for (const version of ["0", "-1", "1.5", "head", "9007199254740992"]) expect(await read(`/v1/vault/${version}`)).toEqual({ error: "badRequest" });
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
    expect(await read("/v1/vault", other.auth)).toMatchObject({ links: [], kept: [] });
    expect(await read("/v1/vault/1", other.auth)).toEqual({ error: "notKept" });
    for (const url of ["/v1/vault", "/v1/vault/1"]) expect((await h.app.inject({ method: "GET", url })).statusCode).toBe(401);
  });

  it("must be well formed", async () => {
    const { link, sealed } = blob(account, 1, zeros).blob;
    for (const broken of [
      { link: { ...link, format: "keys-cloud-blob/1" }, sealed }, // the first format, which nothing was stored in
      { link: { ...link, format: "keys-cloud-blob/3" }, sealed },
      { link: { ...link, format: "keys-cloud-devices/2" }, sealed },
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
      const page = await read(`/v1/vault?after=${held.version}&limit=50`, phoneAuth);
      expect(page.head).toEqual({ version: 120, hash: hashes[119], epoch: 1 });
      for (const link of page.links) {
        expect(link).toMatchObject({ version: held.version + 1, previousHash: held.hash });
        held = { version: link.version, hash: hashes[link.version - 1]! };
      }
    }
    // Links are small, so it needn't stop that often: a thousand at a time, and no more.
    expect((await read("/v1/vault", phoneAuth)).links).toHaveLength(120);
    expect(await read("/v1/vault?limit=1000", phoneAuth)).toMatchObject({ head: { version: 120 } });
    expect(await read("/v1/vault?limit=1001", phoneAuth)).toEqual({ error: "badRequest" });
  });
});

describe("the device list", () => {
  it("is read a few megabytes at a time, never past the cap", async () => {
    let head = account.list;
    for (let version = 2; version <= 7; version++) {
      head = (await postList(deviceList(account.accountID, account.device, version, head.hash, 1, { kit: account.kit.record, size: 1024 * 1024 }).list)).json().head;
    }
    // About 1.4 MB each as JSON: five fit in 8 MiB after the small first one, the next would pass it.
    const versions = async (after: number) => (await read(`/v1/devices?after=${after}`)).lists.map((list: { version: number }) => list.version);
    expect(await versions(0)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(await versions(6)).toEqual([7]);
  });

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
      advance(h, 3 * 3600);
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
