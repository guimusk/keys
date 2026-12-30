import { readFileSync } from "node:fs";
import { deviceListHeader, envelopeHeader, readCanonical, readDeviceListContents, readKeysSent, unpad, vaultLinkHeader } from "keys-cloud-core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { canonicalBase64, random, SecretBox } from "../src/crypto.js";
import { type Blob, blobSchema, deliverySchema, deliverySignedBytes, type DeviceList, deviceListHash, deviceListSchema, deviceListSignedBytes, envelopeMethod, envelopeSchema, receiptSchema, receiptSignedBytes, rotationSchema, vaultLinkHash, vaultLinkSignedBytes } from "../src/formats.js";
import { Purpose, verifySigned } from "../src/signatures.js";
import { totpCode, totpURI } from "../src/totp.js";
import { advance, type Harness, harness, secretsKey } from "./helpers.js";
import * as web from "./webcrypto.js";

const vectors = JSON.parse(readFileSync(new URL("../../vectors/vectors.json", import.meta.url), "utf8"));
const { account, keys } = vectors;
const bytes = (text: string): Buffer => canonicalBase64(text)!;
const signingKey = bytes(account.login.signingKey);
const vaultKey = bytes(keys.vaultKey);
const removal = vectors.rotation;
const removed = rotationSchema.parse(removal.rotation);
const back = rotationSchema.parse(vectors.around.rotation);

/** The vault, as the browser gets it: padded and written the one way there is. */
function vaultText(opened: Uint8Array): string {
  const contents = unpad(opened);
  readCanonical(contents);
  return Buffer.from(contents).toString("utf8");
}

/** Each way `item` could be changed on the server and still have its shape: one per header field, and one bit of what's sealed. */
function changes<T extends { sealed: string }>(item: T, fields: Partial<T>): T[] {
  const sealed = bytes(item.sealed);
  sealed[sealed.length - 1]! ^= 1;
  return [...Object.entries(fields).map(([field, value]) => ({ ...item, [field]: value })), { ...item, sealed: sealed.toString("base64") }];
}

describe("what KeysCore sealed and signed", () => {
  const lists: DeviceList[] = vectors.deviceLists.map((item: { list: unknown }) => deviceListSchema.parse(item.list));
  const blobs: Blob[] = vectors.blobs.map((item: { blob: unknown }) => blobSchema.parse(item.blob));

  it("has the same version hashes here", () => {
    for (const [i, blob] of blobs.entries()) expect(vaultLinkHash(blob.link).toString("base64")).toBe(vectors.blobs[i].hash);
    for (const [i, list] of lists.entries()) expect(deviceListHash(list).toString("base64")).toBe(vectors.deviceLists[i].hash);
  });

  it("is signed by its device, or the third list by the recovery kit, each for its own purpose", () => {
    const delivery = deliverySchema.parse(vectors.deliveries[0].delivery);
    type Signed = [string, Uint8Array, string, Buffer];
    const signed: Signed[] = [
      ...blobs.map(({ link }): Signed => [Purpose.blob, vaultLinkSignedBytes(link), link.signature, signingKey]),
      ...lists.map((list): Signed => [Purpose.deviceList, deviceListSignedBytes(list), list.signature, list.signerID === list.kit.kitID ? bytes(list.kit.signingKey) : signingKey]),
      [Purpose.keyDelivery, deliverySignedBytes(delivery), delivery.signature, signingKey],
      [Purpose.blob, vaultLinkSignedBytes(removed.blob.link), removed.blob.link.signature, signingKey],
      [Purpose.deviceList, deviceListSignedBytes(removed.list), removed.list.signature, signingKey],
      ...removed.deliveries.map((sent): Signed => [Purpose.keyDelivery, deliverySignedBytes(sent), sent.signature, signingKey]),
    ];
    const receipt = receiptSchema.parse(removal.receipt);
    signed.push([Purpose.receipt, receiptSignedBytes(receipt), receipt.signature, signingKey]);
    expect(lists.map((list) => list.signerID === list.kit.kitID)).toEqual([false, false, true]);
    for (const [purpose, data, signature, key] of signed) {
      expect(verifySigned(purpose, data, bytes(signature), key)).toBe(true);
      expect(verifySigned(Purpose.login, data, bytes(signature), key)).toBe(false);
    }
  });

  it("opens in a browser with the password and the secret key, the kit, or a passkey", async () => {
    const derived = await web.passwordKeys(account.password, web.base32Bytes(account.secretKey, 16), account.accountID, bytes(account.serverSalt), account.iterations);
    expect(derived.loginSecret.toString("base64")).toBe(account.loginSecret);
    const ways = { password: async () => derived.wrappingKey, recoveryKey: (envelope: never) => web.recoveryKey(web.base32Bytes(keys.recoveryKey, 32), envelope), passkey: (envelope: never) => web.passkeyKey(bytes(keys.prfOutput), envelope) };
    const opened = new Set<string>();
    for (const item of vectors.envelopes) {
      const envelope = envelopeSchema.parse(item);
      const key = await ways[envelopeMethod(envelope)](envelope as never);
      expect((await web.open(key, envelopeHeader(envelope), bytes(envelope.sealed))).equals(vaultKey)).toBe(true);
      for (const changed of changes(envelope, { accountID: keys.recipientID, keyEpoch: 2 })) {
        await expect(web.open(key, envelopeHeader(changed), bytes(changed.sealed))).rejects.toThrow();
      }
      opened.add(envelopeMethod(envelope));
    }
    expect([...opened].sort()).toEqual(["passkey", "password", "recoveryKey"]);
  });

  it("gives back the vault and the device list, and nothing once changed", async () => {
    const key = await web.aesKey(vaultKey);
    const other = { version: 9, hash: account.serverSalt, epoch: 2 };
    for (const [i, { link, sealed }] of blobs.entries()) {
      expect(vaultText(await web.open(key, vaultLinkHeader(link), bytes(sealed)))).toBe(vectors.blobs[i].contents);
      for (const changed of changes({ ...link, sealed }, { accountID: keys.recipientID, version: 9, previousHash: account.serverSalt, list: other, deviceID: keys.recipientID, createdAtMillis: 1 })) {
        await expect(web.open(key, vaultLinkHeader(changed), bytes(changed.sealed))).rejects.toThrow();
      }
    }
    for (const [i, list] of lists.entries()) {
      expect(readDeviceListContents(await web.open(key, deviceListHeader(list), bytes(list.sealed)))).toEqual(vectors.deviceLists[i].contents);
      for (const changed of changes(list, {
        accountID: keys.recipientID, version: 9, previousHash: account.serverSalt, keyEpoch: 2, vault: other, signerID: keys.recipientID,
        kit: { ...list.kit, kitID: keys.recipientID },
      }).concat({ ...list, kit: { ...list.kit, signingKey: account.login.signingKey } })) {
        await expect(web.open(key, deviceListHeader(changed), bytes(changed.sealed))).rejects.toThrow();
      }
    }
  });

  it("delivers the keys to the device they were sealed for", async () => {
    const { delivery, payload } = vectors.deliveries[0];
    const { key, bound } = await web.deliveryKey(deliverySchema.parse(delivery), bytes(keys.recipientAgreementKey));
    expect(readKeysSent(await web.open(key, bound, bytes(delivery.sealed)), 1)).toEqual(payload);
  });

  it("opens after a device is removed with the new keys, and with none of the old", async () => {
    const raw = bytes(removal.vaultKey);
    const key = await web.aesKey(raw);
    expect(vaultText(await web.open(key, vaultLinkHeader(removed.blob.link), bytes(removed.blob.sealed)))).toBe(removal.contents);
    expect(readDeviceListContents(await web.open(key, deviceListHeader(removed.list), bytes(removed.list.sealed)))).toEqual(removal.devices);
    const signIn = (secretKey: string) => web.passwordKeys(account.password, web.base32Bytes(secretKey, 16), account.accountID, bytes(account.serverSalt), account.iterations);
    const [now, before] = [await signIn(removal.secretKey), await signIn(account.secretKey)];
    expect([before.loginSecret.toString("base64"), now.loginSecret.toString("base64")]).toEqual([removed.loginSecret, removed.newLoginSecret]);
    const [password, kit] = removed.envelopes;
    const opens = async (wrapping: CryptoKey, envelope: typeof password) => (await web.open(wrapping, envelopeHeader(envelope!), bytes(envelope!.sealed))).equals(raw);
    expect(await opens(now.wrappingKey, password)).toBe(true);
    expect(await opens(await web.recoveryKey(web.base32Bytes(removal.recoveryKey, 32), kit!), kit)).toBe(true);
    await expect(opens(before.wrappingKey, password)).rejects.toThrow();
    await expect(opens(await web.recoveryKey(web.base32Bytes(keys.recoveryKey, 32), kit!), kit)).rejects.toThrow();
    await expect(web.open(await web.aesKey(vaultKey), vaultLinkHeader(removed.blob.link), bytes(removed.blob.sealed))).rejects.toThrow();
  });
});

describe("a sign-up, a removal and a way back as the app makes them", () => {
  let h: Harness;
  beforeEach(async () => { h = await harness(); });
  afterEach(async () => { await h.close(); });

  it("are taken, and so is what the device writes in between, and what the kit confirms", async () => {
    // The id and salt this account was given are fixed in the vectors, so the start, confirmed, is put in by hand.
    const seed = random(20), nowCode = (secret: Buffer) => totpCode(secret, Math.floor(h.clock.now.getTime() / 30_000));
    h.clock.now = new Date(account.login.timestamp * 1000);
    await h.db.query("INSERT INTO signups (account_id, email, language, server_salt, totp_secret, code_hash, confirmed, expires_at) VALUES ($1, $2, 'pt', $3, $4, '', true, $5)", [
      account.accountID.toLowerCase(), "pessoa@example.com", bytes(account.serverSalt), new SecretBox(secretsKey, "totp").seal(seed, account.accountID.toLowerCase()), new Date(h.clock.now.getTime() + 60_000),
    ]);
    const finish = await h.app.inject({
      method: "POST", url: "/v1/signup/finish",
      payload: {
        accountID: account.accountID, email: "pessoa@example.com", loginSecret: account.loginSecret, totpCode: nowCode(seed), device: account.login,
        envelopes: vectors.envelopes, deviceList: vectors.deviceLists[0].list,
      },
    });
    expect(finish.json()).toMatchObject({ accountID: account.accountID.toLowerCase() });
    const headers = { authorization: `Bearer ${finish.json().token}` };
    const write = async (url: string, payload: object) => (await h.app.inject({ method: "POST", url, payload, headers })).json();
    expect(await write("/v1/vault", { blob: vectors.blobs[0].blob })).toEqual({ head: { version: 1, hash: vectors.blobs[0].hash, epoch: 1 } });
    expect(await write("/v1/devices", { list: vectors.deviceLists[1].list })).toEqual({ head: { version: 2, hash: vectors.deviceLists[1].hash, epoch: 1 } });
    expect(await write("/v1/vault", { blob: vectors.blobs[1].blob })).toEqual({ head: { version: 2, hash: vectors.blobs[1].hash, epoch: 1 } });
    expect(await write("/v1/devices", { list: vectors.deviceLists[2].list })).toEqual({ head: { version: 3, hash: vectors.deviceLists[2].hash, epoch: 1 } });

    // The other two devices sign in (put in by hand too: their signing keys aren't in the vectors); the third goes.
    const gone = vectors.deviceLists[2].contents.devices[2];
    for (const device of [vectors.deviceLists[2].contents.devices[1], gone]) {
      await h.db.query("INSERT INTO devices (account_id, device_id, signing_key) VALUES ($1, $2, $3)", [account.accountID.toLowerCase(), device.deviceID.toLowerCase(), bytes(device.signingKey)]);
    }
    advance(h, 90);
    // The authenticator went with it: the kit sets a new one, and confirms the removal.
    const { change, uri } = vectors.authenticator, newSeed = bytes(change.seed);
    expect(uri).toBe(totpURI(newSeed, change.email));
    expect((await h.app.inject({ method: "POST", url: "/v1/authenticator", payload: { ...change, newCode: nowCode(newSeed) } })).json()).toEqual({ ok: true });
    expect(await write("/v1/rotation", { rotation: removal.rotation, kit: removal.kit })).toEqual({
      list: { version: 4, hash: deviceListHash(removed.list).toString("base64"), epoch: 2 }, vault: { version: 3, hash: vaultLinkHash(removed.blob.link).toString("base64"), epoch: 2 }, removed: [gone.deviceID.toLowerCase()],
    });

    // The Mac says it read all that.
    const receipts = async (token: string) => (await h.app.inject({ method: "GET", url: "/v1/receipts", headers: { authorization: `Bearer ${token}` } })).json().receipts;
    expect(await write("/v1/receipts", { receipt: removal.receipt })).toEqual({ ok: true });
    expect(await receipts(finish.json().token)).toEqual([removal.receipt]);

    // The Mac, stolen, writes a list no device takes, and nobody could write after it. A new Mac
    // signs in, and goes around it with the sheet.
    const { refused, seen, login, rotation, kit } = vectors.around;
    const blocked = await write("/v1/devices", { list: refused });
    expect(blocked).toEqual({ head: { version: 5, hash: deviceListHash(refused).toString("base64"), epoch: 2 } });
    advance(h, 60);
    const entered = await h.app.inject({ method: "POST", url: "/v1/login/finish", payload: { email: change.email, loginSecret: removed.newLoginSecret, totpCode: nowCode(newSeed), device: login } });
    const send = async (payload: object) => (await h.app.inject({ method: "POST", url: "/v1/rotation", payload, headers: { authorization: `Bearer ${entered.json().token}` } })).json();
    const vault = { version: 3, hash: vaultLinkHash(removed.blob.link).toString("base64"), epoch: 2 };
    expect(await send({ rotation, kit })).toEqual({ error: "notNext", head: blocked.head, vault });
    expect(await send({ rotation, kit, around: seen })).toEqual({
      list: { version: 6, hash: deviceListHash(back.list).toString("base64"), epoch: 3 }, vault: { version: 4, hash: vaultLinkHash(back.blob.link).toString("base64"), epoch: 3 },
      removed: expect.arrayContaining([account.login.deviceID.toLowerCase(), vectors.deviceLists[2].contents.devices[1].deviceID.toLowerCase()]),
    });
    expect(await receipts(entered.json().token)).toEqual([]);
  });
});
