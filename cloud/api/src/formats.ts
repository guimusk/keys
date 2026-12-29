import {
  b64, blobSchema as blobShape, chainHead, type Delivery, deliveryHeader, deliverySchema, type DeviceList, deviceListHeader, deviceListSchema, envelopesSchema, isByKit, signedBytes, uint, type VaultLink, vaultLinkHeader,
} from "keys-cloud-core";
import { z } from "zod";
import { canonicalBase64, normalizedEmail, sha256 } from "./crypto.js";

export * from "keys-cloud-core";

/**
 * What the calls take, made of the shapes in `cloud/core`, and the hash of a version's signed
 * bytes, computed exactly as `CloudBlob.head` and `DeviceList.head` compute it. The server checks
 * shape and chain only: it holds no key, so what's sealed it can neither read nor judge.
 */

/** An email, normalized: one "@", no control characters, at most 254 characters. */
export const email = z.string().max(254).transform(normalizedEmail).refine((text) => /^[^@\p{Cc}]+@[^@\p{Cc}]+$/u.test(text), "email");

const sealedHash = (sealed: string): string => sha256(canonicalBase64(sealed) ?? Buffer.alloc(0)).toString("base64");

/** `CloudBlob`, whose link names what is sealed with it. */
export const blobSchema = blobShape.refine(({ link, sealed }) => sealedHash(sealed) === link.sealedHash, "sealedHash");

/** `MasterPassword.Keys.loginSecret`. */
export const loginSecret = b64(32, 32);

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

/** `VaultLink.signedBytes`. */
export const vaultLinkSignedBytes = (link: VaultLink): Uint8Array => signedBytes(vaultLinkHeader(link), link.sealedHash);

/** `DeviceList.signedBytes`. */
export const deviceListSignedBytes = (list: DeviceList): Uint8Array => signedBytes(deviceListHeader(list), sealedHash(list.sealed));

/** `KeyDelivery.signedBytes`. */
export const deliverySignedBytes = (delivery: Delivery): Uint8Array => signedBytes(deliveryHeader(delivery), sealedHash(delivery.sealed));

/** `VaultLink.head.hash`: SHA-256 of the signed bytes. */
export const vaultLinkHash = (link: VaultLink): Buffer => sha256(vaultLinkSignedBytes(link));

/** `DeviceList.head.hash`. */
export const deviceListHash = (list: DeviceList): Buffer => sha256(deviceListSignedBytes(list));
