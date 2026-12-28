import { createPublicKey, type KeyObject, verify } from "node:crypto";
import { sha256 } from "./crypto.js";
import { deviceListHash, type Rotation } from "./formats.js";

/** The purposes KeysCore signs for (`DeviceSigner.Purpose`): a signature for one never passes for another. */
export const Purpose = {
  blob: "keys-cloud/sign/blob/1",
  deviceList: "keys-cloud/sign/device-list/1",
  keyDelivery: "keys-cloud/sign/key-delivery/1",
  login: "keys-cloud/sign/login/1",
  /** The recovery kit in place of an authenticator code. */
  kitRotation: "keys-cloud/sign/kit-rotation/1",
  authenticator: "keys-cloud/sign/authenticator/1",
  /** How far a device has read (`ReadReceipt`). */
  receipt: "keys-cloud/sign/receipt/1",
} as const;

/** A P256 public key from its X9.63 bytes (65, uncompressed), or null if it isn't a point on the curve. */
export function p256Key(x963: Buffer): KeyObject | null {
  if (x963.length !== 65 || x963[0] !== 4) return null;
  try {
    return createPublicKey({ key: { kty: "EC", crv: "P-256", x: x963.subarray(1, 33).toString("base64url"), y: x963.subarray(33).toString("base64url") }, format: "jwk" });
  } catch {
    return null;
  }
}

/**
 * Whether `signature` (r‖s, 64 bytes, as CryptoKit's `rawRepresentation`) is `key`'s ECDSA
 * P256/SHA-256 signature of the purpose label, a zero byte, then `data`: `DeviceSigner.verify`.
 */
export function verifySigned(purpose: string, data: Buffer, signature: Buffer, key: Buffer): boolean {
  const publicKey = p256Key(key);
  if (!publicKey || signature.length !== 64) return false;
  try {
    return verify("sha256", Buffer.concat([Buffer.from(purpose, "utf8"), Buffer.from([0]), data]), { key: publicKey, dsaEncoding: "ieee-p1363" }, signature);
  } catch {
    return false;
  }
}

/** `LoginProof.statement`. */
export function loginStatement(accountID: string, deviceID: string, timestamp: number): Buffer {
  return Buffer.from(`keys-cloud/login/1|${accountID.toLowerCase()}|${deviceID.toLowerCase()}|${timestamp}`, "utf8");
}

/** `RecoveryKey.confirm`: the kit's word for one rotation, by the list it writes and what signs in after it. */
export function kitRotationStatement({ list, newLoginSecret }: Pick<Rotation, "list" | "newLoginSecret">, timestamp: number): Buffer {
  const head = `${list.version}|${deviceListHash(list).toString("base64")}|${list.keyEpoch}`, login = sha256(Buffer.from(newLoginSecret, "base64")).toString("base64");
  return Buffer.from(`keys-cloud/kit-rotation/1|${list.accountID.toLowerCase()}|${head}|${login}|${timestamp}`, "utf8");
}

/** `AuthenticatorChange.statement`: the kit's word for a new authenticator's seed. */
export function authenticatorStatement(accountID: string, seed: Buffer, timestamp: number): Buffer {
  return Buffer.from(`keys-cloud/authenticator/1|${accountID.toLowerCase()}|${sha256(seed).toString("base64")}|${timestamp}`, "utf8");
}
