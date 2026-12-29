import { type Delivery, deliveryHeader, type Envelope } from "keys-cloud-core";

/**
 * Opens what KeysCore seals with WebCrypto alone, as a browser would: the proof that the formats
 * need no library there. What is bound to each thing, and how its contents are written, is
 * `cloud/core`'s; the keys are derived here, only for the tests, until the web app does it.
 */
const subtle = globalThis.crypto.subtle;
const utf8 = (text: string): Buffer => Buffer.from(text, "utf8");
const base64 = (text: string): Buffer => Buffer.from(text, "base64");
const sha256 = async (data: Uint8Array): Promise<Buffer> => Buffer.from(await subtle.digest("SHA-256", new Uint8Array(data)));

export const aesKey = (raw: Buffer): Promise<CryptoKey> => subtle.importKey("raw", new Uint8Array(raw), "AES-GCM", false, ["decrypt"]);

/** `CloudSeal.open`: nonce (12 bytes), ciphertext and tag. */
export async function open(key: CryptoKey, header: Uint8Array, sealed: Buffer): Promise<Buffer> {
  return Buffer.from(await subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(sealed.subarray(0, 12)), additionalData: new Uint8Array(header) }, key, new Uint8Array(sealed.subarray(12))));
}

async function hkdf(material: Buffer, salt: Buffer, info: Buffer): Promise<Buffer> {
  const key = await subtle.importKey("raw", new Uint8Array(material), "HKDF", false, ["deriveBits"]);
  return Buffer.from(await subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(salt), info: new Uint8Array(info) }, key, 256));
}

/** `MasterPassword.derive`. */
export async function passwordKeys(password: string, secretKey: Buffer, accountID: string, serverSalt: Buffer, iterations: number) {
  const salt = await sha256(Buffer.concat([utf8(`keys-cloud/password-salt/2|${accountID.toLowerCase()}|`), serverSalt]));
  const typed = await subtle.importKey("raw", new Uint8Array(utf8(password.normalize("NFC"))), "PBKDF2", false, ["deriveBits"]);
  const stretched = Buffer.from(await subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new Uint8Array(salt), iterations }, typed, 256));
  const master = Buffer.concat([stretched, secretKey]);
  return { wrappingKey: await aesKey(await hkdf(master, salt, utf8("keys-cloud/password-wrap/2"))), loginSecret: await hkdf(master, salt, utf8("keys-cloud/password-login/1")) };
}

/** `RecoveryKey.wrappingKey`. */
export async function recoveryKey(recovery: Buffer, envelope: Envelope): Promise<CryptoKey> {
  if (!("recoveryKey" in envelope.method)) throw new Error("another method");
  return aesKey(await hkdf(recovery, base64(envelope.method.recoveryKey.salt), utf8("keys-cloud/recovery-wrap/2")));
}

/** `KeyEnvelope.passkeyWrappingKey`. */
export async function passkeyKey(prfOutput: Buffer, envelope: Envelope): Promise<CryptoKey> {
  if (!("passkey" in envelope.method)) throw new Error("another method");
  const info = Buffer.concat([utf8(`keys-cloud/passkey-wrap/2|${envelope.accountID.toLowerCase()}|`), base64(envelope.method.passkey.credentialID)]);
  return aesKey(await hkdf(prfOutput, Buffer.alloc(0), info));
}

/** `KeyDelivery`: the key both sides agree on, and what the delivery is bound to. */
export async function deliveryKey(delivery: Delivery, recipientKey: Buffer): Promise<{ key: CryptoKey; bound: Uint8Array }> {
  const bound = deliveryHeader(delivery);
  const curve = { name: "ECDH", namedCurve: "P-256" };
  // PKCS #8 is the only way in for a private scalar without its public half.
  const pkcs8 = Buffer.concat([Buffer.from("3041020100301306072a8648ce3d020106082a8648ce3d030107042730250201010420", "hex"), recipientKey]);
  const mine = await subtle.importKey("pkcs8", new Uint8Array(pkcs8), curve, false, ["deriveBits"]);
  const theirs = await subtle.importKey("raw", new Uint8Array(base64(delivery.ephemeralKey)), curve, false, []);
  const shared = Buffer.from(await subtle.deriveBits({ name: "ECDH", public: theirs }, mine, 256));
  return { key: await aesKey(await hkdf(shared, await sha256(bound), utf8("keys-cloud/key-delivery/2"))), bound };
}

/** `Base32Key.bytes`, for a key as it is printed: Crockford base32 in groups. */
export function base32Bytes(text: string, count: number): Buffer {
  let value = 0n;
  let bits = 0n;
  for (const character of text.replaceAll("-", "")) {
    value = (value << 5n) | BigInt("0123456789ABCDEFGHJKMNPQRSTVWXYZ".indexOf(character));
    bits += 5n;
  }
  return Buffer.from((value >> (bits - BigInt(count * 8))).toString(16).padStart(count * 2, "0"), "hex");
}
