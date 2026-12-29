import { utf8 } from "./bytes.js";

/** What can be sealed: JSON with whole numbers only. */
export type Json = null | boolean | number | string | Json[] | { [name: string]: Json };

/** How far lists and objects may be inside one another. */
const maximumDepth = 64;

/**
 * The one way JSON is written before it is sealed (KeysCore's `CanonicalJSON`, whose comment says
 * why): RFC 8785, with whole numbers JavaScript holds exactly, and names of visible ASCII without
 * quotes or backslashes. Throws on what can't be written.
 */
export const writeCanonical = (value: Json): Uint8Array<ArrayBuffer> => utf8(written(value, 0));

function written(value: Json, depth: number): string {
  if (value === null || typeof value === "boolean") return String(value);
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new Error("not a whole number that every side holds");
    return JSON.stringify(value);
  }
  if (typeof value === "string") {
    if (!value.isWellFormed()) throw new Error("half a character");
    return JSON.stringify(value);
  }
  if (typeof value !== "object") throw new Error("not JSON");
  if (depth >= maximumDepth) throw new Error("too deep");
  if (Array.isArray(value)) return `[${value.map((item) => written(item, depth + 1)).join(",")}]`;
  const members = Object.keys(value).sort().map((name) => {
    if (!/^[!#-[\]-~]+$/.test(name)) throw new Error("a name every side may not order alike");
    return `"${name}":${written(value[name]!, depth + 1)}`;
  });
  return `{${members.join(",")}}`;
}

/** What `data` says, if it is written that way: read, written again, and the very same bytes. Throws otherwise. */
export function readCanonical(data: Uint8Array): Json {
  // `ignoreBOM` keeps a mark in front, for the parser to refuse.
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);
  const value = JSON.parse(text) as Json;
  if (written(value, 0) !== text) throw new Error("written another way");
  return value;
}
