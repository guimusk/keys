/** What every side has: no `Buffer`, nothing of Node's, so the same code runs in a browser. */

export const utf8 = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);

export function joined(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const all = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/**
 * How many bytes `text` stands for, if it is base64 written as Swift's `base64EncodedString()`
 * writes it: padded, and no bits to spare after the last byte. Otherwise null.
 */
export function base64Length(text: unknown): number | null {
  if (typeof text !== "string" || text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) return null;
  const padding = text.endsWith("==") ? 2 : text.endsWith("=") ? 1 : 0;
  if (padding > 0 && alphabet.indexOf(text.charAt(text.length - padding - 1)) % (padding === 2 ? 16 : 4) !== 0) return null;
  return (text.length / 4) * 3 - padding;
}

/** The bytes of such base64, or null. */
export function base64Bytes(text: unknown): Uint8Array<ArrayBuffer> | null {
  if (base64Length(text) === null) return null;
  const characters = atob(text as string);
  const data = new Uint8Array(characters.length);
  for (let i = 0; i < data.length; i++) data[i] = characters.charCodeAt(i);
  return data;
}
