import { z } from "zod";
import { canonicalBase64, normalizedEmail, sha256 } from "./crypto.js";

/**
 * The shapes KeysCore sends, as Swift's JSONEncoder writes them (UUIDs in capitals, bytes in
 * base64, numbers as numbers), and the hash of a version's signed bytes, computed exactly as
 * `CloudBlob.head` and `DeviceList.head` compute it. The server checks shape and chain only: it
 * holds no key, so what's sealed it can neither read nor judge.
 */

export const uuidString = z.string().regex(/^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$/);
const uuid = uuidString;
const uint = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const epoch = z.number().int().min(1).max(0xffff_ffff);
const b64 = (min: number, max: number) =>
  z.string().refine((text) => {
    const data = canonicalBase64(text);
    return data !== null && data.length >= min && data.length <= max;
  }, "base64");

/** An email, normalized: one "@", no control characters, at most 254 characters. */
export const email = z.string().max(254).transform(normalizedEmail).refine((text) => /^[^@\p{Cc}]+@[^@\p{Cc}]+$/u.test(text), "email");

export const MiB = 1024 * 1024;

/**
 * The number every format shares (KeysCore's `CloudFormat`). Taking a later one here means taking it
 * as devices do: a list keeps the number of the one before, or goes up in a rotation and never down,
 * and what is written under a list is in its number.
 */
export const formatNumber = 2;
const format = (kind: string) => z.literal(`keys-cloud-${kind}/${formatNumber}`);

const chainHead = z.object({ version: uint, hash: b64(32, 32), epoch: z.number().int().min(0).max(0xffff_ffff) });
export type ChainHead = z.infer<typeof chainHead>;

/** `VaultLink`: a vault version but its contents, which are only named by their hash. */
const vaultLinkSchema = z.object({
  format: format("blob"),
  accountID: uuid,
  version: uint.min(1),
  previousHash: b64(32, 32),
  list: chainHead,
  deviceID: uuid,
  createdAtMillis: z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),
  sealedHash: b64(32, 32),
  signature: b64(64, 64),
});
export type VaultLink = z.infer<typeof vaultLinkSchema>;

export const blobSchema = z
  .object({ link: vaultLinkSchema, sealed: b64(1, 32 * MiB) })
  .refine(({ link, sealed }) => sealedHash(sealed) === link.sealedHash, "sealedHash");
export type Blob = z.infer<typeof blobSchema>;

/** A device's public signing key: P256, X9.63 uncompressed (65 bytes, starting 0x04). */
export const publicKey = b64(65, 65).refine((text) => canonicalBase64(text)?.[0] === 4, "uncompressed P256 key");

/** `RecoveryKit`: who the account's printed recovery key is, once it signs a list. */
const recoveryKitSchema = z.object({ kitID: uuid, signingKey: publicKey });
export type RecoveryKit = z.infer<typeof recoveryKitSchema>;

/** Whether a list says the kit it names signed it. */
const isByKit = (list: { signerID: string; kit: RecoveryKit }): boolean => list.signerID.toLowerCase() === list.kit.kitID.toLowerCase();

export const deviceListSchema = z.object({
  format: format("devices"),
  accountID: uuid,
  version: uint.min(1),
  previousHash: b64(32, 32),
  keyEpoch: epoch,
  vault: chainHead,
  kit: recoveryKitSchema,
  signerID: uuid,
  sealed: b64(1, 1.25 * MiB),
  signature: b64(64, 64),
  // The recovery kit's may weigh a quarter more than any other (`DeviceList.Limits`).
}).refine((list) => isByKit(list) || canonicalBase64(list.sealed)!.length <= MiB, "sealed");
export type DeviceList = z.infer<typeof deviceListSchema>;

export const deliverySchema = z.object({
  format: format("delivery"),
  accountID: uuid,
  recipientID: uuid,
  senderID: uuid,
  list: chainHead,
  ephemeralKey: b64(65, 65),
  sealed: b64(1, 4096),
  signature: b64(64, 64),
});
export type Delivery = z.infer<typeof deliverySchema>;

/** `ReadReceipt`: how far a device has read both chains, signed whole (nothing in it is sealed). */
export const receiptSchema = z.object({
  format: format("receipt"),
  accountID: uuid,
  deviceID: uuid,
  list: chainHead,
  vault: chainHead,
  // Not `formatNumber`: a later server still has to take the word of an app that reads no more than this.
  reads: z.number().int().min(2).max(0xffff_ffff),
  createdAtMillis: z.number().int().min(Number.MIN_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),
  signature: b64(64, 64),
}).refine((receipt) => receipt.list.version > 0, "list");
export type Receipt = z.infer<typeof receiptSchema>;

const method = z.union([
  z.object({ password: z.object({ serverSalt: b64(16, 64), iterations: z.number().int().min(600_000).max(10_000_000) }) }).strict(),
  z.object({ recoveryKey: z.object({ salt: b64(16, 64) }) }).strict(),
  z.object({ passkey: z.object({ credentialID: b64(1, 1024), prfSalt: b64(16, 64) }) }).strict(),
]);

export const envelopeSchema = z.object({
  format: format("envelope"),
  accountID: uuid,
  keyEpoch: epoch,
  method,
  sealed: b64(1, 1024),
});
export type Envelope = z.infer<typeof envelopeSchema>;
export const envelopesSchema = z.array(envelopeSchema).min(2).max(20);

/** `MasterPassword.Keys.loginSecret`. */
export const loginSecret = b64(32, 32);

export function envelopeMethod(envelope: Envelope): "password" | "recoveryKey" | "passkey" {
  if ("password" in envelope.method) return "password";
  if ("recoveryKey" in envelope.method) return "recoveryKey";
  return "passkey";
}

/**
 * `KeyRotation`: everything that changes when a device is removed, or when the keys alone do. What
 * signs in from here on can't be what did until now: a device removed knows that one. `adding` is
 * the recovery kit's list that gets the device writing this trusted, just before.
 */
export const rotationSchema = z
  .object({
    adding: deviceListSchema.refine(isByKit, "by the kit").optional(),
    list: deviceListSchema,
    blob: blobSchema,
    envelopes: envelopesSchema,
    deliveries: z.array(deliverySchema).min(1).max(1000),
    loginSecret,
    newLoginSecret: loginSecret,
  })
  .refine((rotation) => rotation.newLoginSecret !== rotation.loginSecret, "newLoginSecret");
export type Rotation = z.infer<typeof rotationSchema>;

/** What confirms something with the login secret: an authenticator code, or the recovery kit in its place (`KitProof`). */
const confirmedBy = { totpCode: z.string().optional(), kit: z.object({ timestamp: uint, signature: b64(64, 64) }).optional() };
export type KitProof = NonNullable<z.infer<z.ZodObject<typeof confirmedBy>>["kit"]>;
/** One or the other, so a wrong code is never passed over. */
const oneOfThem = (body: { totpCode?: unknown; kit?: unknown }): boolean => (body.totpCode === undefined) !== (body.kit === undefined);

/**
 * One rotation, confirmed. One that goes around what no device takes (`AccountReading`) says where
 * both chains stood when it was made, and follows on from an earlier point.
 */
export const confirmedRotationSchema = z.object({ rotation: rotationSchema, around: z.object({ list: chainHead, vault: chainHead }).optional(), ...confirmedBy }).refine(oneOfThem, "totpCode or kit");

/** `AuthenticatorChange`. */
export const authenticatorSchema = z.object({ email, loginSecret, seed: b64(20, 20), newCode: z.string(), ...confirmedBy }).refine(oneOfThem, "totpCode or kit");

/** `LoginProof`: the device, its signing key, when, and its signature of that. */
export const loginProofSchema = z.object({
  deviceID: uuid,
  signingKey: publicKey,
  timestamp: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  signature: b64(64, 64),
});
export type LoginProof = z.infer<typeof loginProofSchema>;

const sealedHash = (sealed: string): string => sha256(canonicalBase64(sealed) ?? Buffer.alloc(0)).toString("base64");

/** `KeysCore.signedBytes`: what a device signs is the header and the hash of what is sealed. */
const signed = (header: Buffer | string, hash: string): Buffer => Buffer.concat([Buffer.from(header), Buffer.from(`|${hash}`, "utf8")]);

/** `ChainHead.text`. */
const headText = (head: ChainHead): string => [head.version, head.hash, head.epoch].join("|");

/** `VaultLink.signedBytes`. */
export function vaultLinkSignedBytes(link: VaultLink): Buffer {
  return signed([link.format, link.accountID.toLowerCase(), link.version, link.previousHash, headText(link.list), link.deviceID.toLowerCase(), link.createdAtMillis].join("|"), link.sealedHash);
}

/** `DeviceList.signedBytes`. */
export function deviceListSignedBytes(list: DeviceList): Buffer {
  return signed([list.format, list.accountID.toLowerCase(), list.version, list.previousHash, list.keyEpoch, headText(list.vault), list.kit.kitID.toLowerCase(), list.kit.signingKey, list.signerID.toLowerCase()].join("|"), sealedHash(list.sealed));
}

/** `KeyDelivery.signedBytes`: what it is bound to ends with the ephemeral key's bytes. */
export function deliverySignedBytes(delivery: Delivery): Buffer {
  const bound = Buffer.concat([
    Buffer.from([delivery.format, delivery.accountID.toLowerCase(), delivery.recipientID.toLowerCase(), delivery.senderID.toLowerCase(), headText(delivery.list), ""].join("|"), "utf8"),
    canonicalBase64(delivery.ephemeralKey) ?? Buffer.alloc(0),
  ]);
  return signed(bound, sealedHash(delivery.sealed));
}

/** `ReadReceipt.signedBytes`. */
export function receiptSignedBytes(receipt: Receipt): Buffer {
  return Buffer.from([receipt.format, receipt.accountID.toLowerCase(), receipt.deviceID.toLowerCase(), headText(receipt.list), headText(receipt.vault), receipt.reads, receipt.createdAtMillis].join("|"), "utf8");
}

/** `VaultLink.head.hash`: SHA-256 of the signed bytes. */
export const vaultLinkHash = (link: VaultLink): Buffer => sha256(vaultLinkSignedBytes(link));

/** `DeviceList.head.hash`. */
export const deviceListHash = (list: DeviceList): Buffer => sha256(deviceListSignedBytes(list));
