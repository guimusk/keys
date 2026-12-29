import { utf8 } from "./bytes.js";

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

/** `LoginProof.statement`. */
export function loginStatement(accountID: string, deviceID: string, timestamp: number): Uint8Array<ArrayBuffer> {
  return utf8(`keys-cloud/login/1|${accountID.toLowerCase()}|${deviceID.toLowerCase()}|${timestamp}`);
}
