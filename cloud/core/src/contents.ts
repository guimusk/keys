import { z } from "zod";
import { utf8 } from "./bytes.js";
import { readCanonical } from "./canonical.js";
import { b64, publicKey } from "./formats.js";

/**
 * What is inside, once opened. Exactly these fields: one more means a later format, and nobody
 * drops what it doesn't understand. UUIDs are in capitals, the way Swift writes them.
 */
const uuid = z.string().regex(/^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/);
const uint32 = z.number().int().min(0).max(0xffff_ffff);

/** `DeviceRecord`. */
const deviceSchema = z.strictObject({
  deviceID: uuid,
  role: z.enum(["app", "browser"]),
  name: z.string().refine((name) => utf8(name).length <= 128, "name"),
  signingKey: publicKey,
  agreementKey: publicKey,
  addedAtMillis: z.number().int(),
  addedBy: uuid,
});

const deviceListContentsSchema = z.strictObject({
  devices: z.array(deviceSchema).min(1),
  retiredKeys: z.array(z.strictObject({ epoch: uint32, key: b64(32, 32) })).refine((keys) => keys.every((key, i) => i === 0 || keys[i - 1]!.epoch < key.epoch), "oldest first"),
});
export type DeviceListContents = z.infer<typeof deviceListContentsSchema>;

/**
 * `DeviceListContents`, as it was sealed. This is only how it is written: whether to believe it
 * (no id or key twice, every key on the curve, nobody trusted that shouldn't be) takes the whole
 * chain, and is KeysCore's `DeviceList.open` and `AccountReading` until the web app has its own.
 */
export const readDeviceListContents = (opened: Uint8Array): DeviceListContents => deviceListContentsSchema.parse(readCanonical(opened));

const keysSentSchema = z.strictObject({ keyEpoch: uint32, secretKey: b64(16, 16).optional(), vaultKey: b64(32, 32) });
export type KeysSent = z.infer<typeof keysSentSchema>;

/** `KeyDelivery.Payload`, sent under a list of `epoch`. A browser is sent no secret key. */
export function readKeysSent(opened: Uint8Array, epoch: number): KeysSent {
  const keys = keysSentSchema.parse(readCanonical(opened));
  if (keys.keyEpoch !== epoch) throw new Error("keys of another epoch");
  return keys;
}
