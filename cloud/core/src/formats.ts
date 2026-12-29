import { z } from "zod";
import { base64Bytes, base64Length, joined, utf8 } from "./bytes.js";

/**
 * What KeysCore seals and signs, as it goes over the network: Swift's JSONEncoder writes it (UUIDs
 * in capitals, bytes in base64, numbers as numbers). For each, its shape and what is bound to it
 * (its header), the same characters KeysCore puts together.
 */

export const uuidString = z.string().regex(/^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$/);
const uuid = uuidString;
export const uint = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const epoch = z.number().int().min(1).max(0xffff_ffff);
/** Canonical base64 of `min` to `max` bytes. */
export const b64 = (min: number, max: number) =>
  z.string().refine((text) => {
    const length = base64Length(text);
    return length !== null && length >= min && length <= max;
  }, "base64");

export const MiB = 1024 * 1024;

/**
 * The number every format shares (KeysCore's `CloudFormat`). Taking a later one here means taking it
 * as devices do: a list keeps the number of the one before, or goes up in a rotation and never down,
 * and what is written under a list is in its number.
 */
export const formatNumber = 2;
const format = (kind: string) => z.literal(`keys-cloud-${kind}/${formatNumber}`);

export const chainHead = z.object({ version: uint, hash: b64(32, 32), epoch: z.number().int().min(0).max(0xffff_ffff) });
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

/** `CloudBlob`. Whether `link.sealedHash` is what's sealed is for whoever reads it to check. */
export const blobSchema = z.object({ link: vaultLinkSchema, sealed: b64(1, 32 * MiB) });
export type Blob = z.infer<typeof blobSchema>;

/** A device's public signing key: P256, X9.63 uncompressed (65 bytes, starting 0x04). */
export const publicKey = z.string().refine((text) => base64Length(text) === 65 && base64Bytes(text)![0] === 4, "uncompressed P256 key");

/** `RecoveryKit`: who the account's printed recovery key is, once it signs a list. */
const recoveryKitSchema = z.object({ kitID: uuid, signingKey: publicKey });
export type RecoveryKit = z.infer<typeof recoveryKitSchema>;

/** Whether a list says the kit it names signed it. */
export const isByKit = (list: { signerID: string; kit: RecoveryKit }): boolean => list.signerID.toLowerCase() === list.kit.kitID.toLowerCase();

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
}).refine((list) => isByKit(list) || base64Length(list.sealed)! <= MiB, "sealed");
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

export function envelopeMethod(envelope: Envelope): "password" | "recoveryKey" | "passkey" {
  if ("password" in envelope.method) return "password";
  if ("recoveryKey" in envelope.method) return "recoveryKey";
  return "passkey";
}

/** `LoginProof`: the device, its signing key, when, and its signature of that. */
export const loginProofSchema = z.object({
  deviceID: uuid,
  signingKey: publicKey,
  timestamp: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  signature: b64(64, 64),
});
export type LoginProof = z.infer<typeof loginProofSchema>;

/** `KeysCore.signedBytes`: what a device signs is the header and the hash of what is sealed (base64). */
export const signedBytes = (header: Uint8Array, sealedHash: string): Uint8Array<ArrayBuffer> => joined(header, utf8(`|${sealedHash}`));

const id = (uuid: string): string => uuid.toLowerCase();
const line = (...parts: (string | number)[]): Uint8Array<ArrayBuffer> => utf8(parts.join("|"));

/** `ChainHead.text`. */
const headText = (head: ChainHead): string => [head.version, head.hash, head.epoch].join("|");

/** `VaultLink.header`. */
export const vaultLinkHeader = (link: VaultLink): Uint8Array<ArrayBuffer> =>
  line(link.format, id(link.accountID), link.version, link.previousHash, headText(link.list), id(link.deviceID), link.createdAtMillis);

/** `DeviceList.header`. */
export const deviceListHeader = (list: DeviceList): Uint8Array<ArrayBuffer> =>
  line(list.format, id(list.accountID), list.version, list.previousHash, list.keyEpoch, headText(list.vault), id(list.kit.kitID), list.kit.signingKey, id(list.signerID));

/** `KeyDelivery.bound`: it ends with the ephemeral key's bytes. */
export const deliveryHeader = (delivery: Delivery): Uint8Array<ArrayBuffer> =>
  joined(line(delivery.format, id(delivery.accountID), id(delivery.recipientID), id(delivery.senderID), headText(delivery.list), ""), base64Bytes(delivery.ephemeralKey)!);

/** `KeyEnvelope.header`: the way in, and what it takes, so neither can be changed. */
export function envelopeHeader(envelope: Envelope): Uint8Array<ArrayBuffer> {
  const { method } = envelope;
  const way = "password" in method ? ["password", "pbkdf2-sha256+secret-key", method.password.iterations, method.password.serverSalt]
    : "recoveryKey" in method ? ["recovery", "hkdf-sha256", method.recoveryKey.salt]
    : ["passkey", "prf-hkdf-sha256", method.passkey.credentialID, method.passkey.prfSalt];
  return line(envelope.format, id(envelope.accountID), envelope.keyEpoch, ...way);
}

/** `ReadReceipt.signedBytes`: nothing in it is sealed, so it is all there is to sign. */
export const receiptSignedBytes = (receipt: Receipt): Uint8Array<ArrayBuffer> =>
  line(receipt.format, id(receipt.accountID), id(receipt.deviceID), headText(receipt.list), headText(receipt.vault), receipt.reads, receipt.createdAtMillis);
