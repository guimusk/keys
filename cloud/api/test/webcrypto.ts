import type { ChainHead, Delivery, DeviceList, Envelope, VaultLink } from "../src/formats.js";

/**
 * Opens what KeysCore seals with WebCrypto alone, as a browser would: the proof that the formats
 * need no library there. Only for the tests; the web app's own code will be `cloud/core`.
 */
const subtle = globalThis.crypto.subtle;
const utf8 = (text: string): Buffer => Buffer.from(text, "utf8");
const base64 = (text: string): Buffer => Buffer.from(text, "base64");
const sha256 = async (data: Buffer): Promise<Buffer> => Buffer.from(await subtle.digest("SHA-256", new Uint8Array(data)));

export const aesKey = (raw: Buffer): Promise<CryptoKey> => subtle.importKey("raw", new Uint8Array(raw), "AES-GCM", false, ["decrypt"]);

/** `CloudSeal.open`: nonce (12 bytes), ciphertext and tag. */
export async function open(key: CryptoKey, header: Buffer, sealed: Buffer): Promise<Buffer> {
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
export async function deliveryKey(delivery: Delivery, recipientKey: Buffer): Promise<{ key: CryptoKey; bound: Buffer }> {
  const ids = [delivery.accountID, delivery.recipientID, delivery.senderID].map((id) => id.toLowerCase());
  const bound = Buffer.concat([utf8([delivery.format, ...ids, headText(delivery.list), ""].join("|")), base64(delivery.ephemeralKey)]);
  const curve = { name: "ECDH", namedCurve: "P-256" };
  // PKCS #8 is the only way in for a private scalar without its public half.
  const pkcs8 = Buffer.concat([Buffer.from("3041020100301306072a8648ce3d020106082a8648ce3d030107042730250201010420", "hex"), recipientKey]);
  const mine = await subtle.importKey("pkcs8", new Uint8Array(pkcs8), curve, false, ["deriveBits"]);
  const theirs = await subtle.importKey("raw", new Uint8Array(base64(delivery.ephemeralKey)), curve, false, []);
  const shared = Buffer.from(await subtle.deriveBits({ name: "ECDH", public: theirs }, mine, 256));
  return { key: await aesKey(await hkdf(shared, await sha256(bound), utf8("keys-cloud/key-delivery/2"))), bound };
}

export function envelopeHeader(envelope: Envelope): Buffer {
  const { method } = envelope;
  const way = "password" in method ? ["password", "pbkdf2-sha256+secret-key", method.password.iterations, method.password.serverSalt]
    : "recoveryKey" in method ? ["recovery", "hkdf-sha256", method.recoveryKey.salt]
    : ["passkey", "prf-hkdf-sha256", method.passkey.credentialID, method.passkey.prfSalt];
  return utf8([envelope.format, envelope.accountID.toLowerCase(), envelope.keyEpoch, ...way].join("|"));
}

const headText = ({ version, hash, epoch }: ChainHead): string => [version, hash, epoch].join("|");

export const linkHeader = (link: VaultLink): Buffer =>
  utf8([link.format, link.accountID.toLowerCase(), link.version, link.previousHash, headText(link.list), link.deviceID.toLowerCase(), link.createdAtMillis].join("|"));

export const listHeader = (list: DeviceList): Buffer =>
  utf8([list.format, list.accountID.toLowerCase(), list.version, list.previousHash, list.keyEpoch, headText(list.vault), list.kit.kitID.toLowerCase(), list.kit.signingKey, list.signerID.toLowerCase()].join("|"));

/** `CloudBlob.unpad`: the length (8 bytes, big-endian), the contents, zeros. */
export const unpad = (padded: Buffer): Buffer => padded.subarray(8, 8 + Number(padded.readBigUInt64BE(0)));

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
