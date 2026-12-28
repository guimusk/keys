import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { canonicalBase64, random, SecretBox } from "../src/crypto.js";
import { type Blob, blobSchema, deliverySchema, deliverySignedBytes, type DeviceList, deviceListHash, deviceListSchema, deviceListSignedBytes, envelopeMethod, envelopeSchema, vaultLinkHash, vaultLinkSignedBytes } from "../src/formats.js";
import { Purpose, verifySigned } from "../src/signatures.js";
import { totpCode } from "../src/totp.js";
import { type Harness, harness, secretsKey } from "./helpers.js";
import * as web from "./webcrypto.js";

const vectors = JSON.parse(readFileSync(new URL("../../vectors/vectors.json", import.meta.url), "utf8"));
const { account, keys } = vectors;
const bytes = (text: string): Buffer => canonicalBase64(text)!;
const signingKey = bytes(account.login.signingKey);
const vaultKey = bytes(keys.vaultKey);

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
    type Signed = [string, Buffer, string, Buffer];
    const signed: Signed[] = [
      ...blobs.map(({ link }): Signed => [Purpose.blob, vaultLinkSignedBytes(link), link.signature, signingKey]),
      ...lists.map((list): Signed => [Purpose.deviceList, deviceListSignedBytes(list), list.signature, list.signerID === list.kit.kitID ? bytes(list.kit.signingKey) : signingKey]),
      [Purpose.keyDelivery, deliverySignedBytes(delivery), delivery.signature, signingKey],
    ];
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
      expect((await web.open(key, web.envelopeHeader(envelope), bytes(envelope.sealed))).equals(vaultKey)).toBe(true);
      for (const changed of changes(envelope, { accountID: keys.recipientID, keyEpoch: 2 })) {
        await expect(web.open(key, web.envelopeHeader(changed), bytes(changed.sealed))).rejects.toThrow();
      }
      opened.add(envelopeMethod(envelope));
    }
    expect([...opened].sort()).toEqual(["passkey", "password", "recoveryKey"]);
  });

  it("gives back the vault and the device list, and nothing once changed", async () => {
    const key = await web.aesKey(vaultKey);
    const other = { version: 9, hash: account.serverSalt, epoch: 2 };
    for (const [i, { link, sealed }] of blobs.entries()) {
      expect(web.unpad(await web.open(key, web.linkHeader(link), bytes(sealed))).toString("utf8")).toBe(vectors.blobs[i].contents);
      for (const changed of changes({ ...link, sealed }, { accountID: keys.recipientID, version: 9, previousHash: account.serverSalt, list: other, deviceID: keys.recipientID, createdAtMillis: 1 })) {
        await expect(web.open(key, web.linkHeader(changed), bytes(changed.sealed))).rejects.toThrow();
      }
    }
    for (const [i, list] of lists.entries()) {
      expect(JSON.parse((await web.open(key, web.listHeader(list), bytes(list.sealed))).toString("utf8"))).toEqual(vectors.deviceLists[i].contents);
      for (const changed of changes(list, {
        accountID: keys.recipientID, version: 9, previousHash: account.serverSalt, keyEpoch: 2, vault: other, signerID: keys.recipientID,
        kit: { ...list.kit, kitID: keys.recipientID },
      }).concat({ ...list, kit: { ...list.kit, signingKey: account.login.signingKey } })) {
        await expect(web.open(key, web.listHeader(changed), bytes(changed.sealed))).rejects.toThrow();
      }
    }
  });

  it("delivers the keys to the device they were sealed for", async () => {
    const { delivery, payload } = vectors.deliveries[0];
    const { key, bound } = await web.deliveryKey(deliverySchema.parse(delivery), bytes(keys.recipientAgreementKey));
    expect(JSON.parse((await web.open(key, bound, bytes(delivery.sealed))).toString("utf8"))).toEqual(payload);
  });
});

describe("a sign-up as the app makes it", () => {
  let h: Harness;
  beforeEach(async () => { h = await harness(); });
  afterEach(async () => { await h.close(); });

  it("is taken, and so is what the device writes next", async () => {
    // The id and salt this account was given are fixed in the vectors, so the start is put in by hand.
    const seed = random(20);
    h.clock.now = new Date(account.login.timestamp * 1000);
    await h.db.query("INSERT INTO signups (account_id, email, server_salt, totp_secret, expires_at) VALUES ($1, $2, $3, $4, $5)", [
      account.accountID.toLowerCase(), "pessoa@example.com", bytes(account.serverSalt), new SecretBox(secretsKey, "totp").seal(seed, account.accountID.toLowerCase()), new Date(h.clock.now.getTime() + 60_000),
    ]);
    const finish = await h.app.inject({
      method: "POST", url: "/v1/signup/finish",
      payload: {
        accountID: account.accountID, email: "pessoa@example.com", loginSecret: account.loginSecret, totpCode: totpCode(seed, Math.floor(account.login.timestamp / 30)), device: account.login,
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
  });
});
