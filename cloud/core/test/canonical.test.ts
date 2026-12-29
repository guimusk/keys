import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { base64Bytes, base64Length, type Json, pad, paddingBlock, readCanonical, readDeviceListContents, readKeysSent, unpad, utf8, writeCanonical } from "../src/index.js";

/** The cases KeysCore's `CanonicalTests` runs too. */
const { json, devices, keys } = JSON.parse(readFileSync(new URL("../../vectors/canonical.json", import.meta.url), "utf8"));
const text = (data: Uint8Array): string => new TextDecoder("utf-8", { ignoreBOM: true }).decode(data);

describe("what is sealed can be written only one way", () => {
  it.each<string>(json.taken)("takes %s", (written) => {
    expect(text(writeCanonical(readCanonical(utf8(written))))).toBe(written);
  });

  it.each(Object.entries<string>(json.refused))("refuses %s", (_, written) => {
    expect(() => readCanonical(utf8(written))).toThrow();
  });

  it.each(Object.entries<string>(json.refusedBytes))("refuses %s", (_, written) => {
    expect(() => readCanonical(base64Bytes(written)!)).toThrow();
  });

  it("writes nothing it wouldn't read", () => {
    let deep: Json = [];
    for (let i = 0; i < 64; i++) deep = [deep];
    for (const value of [1.5, NaN, Infinity, 2 ** 53, "\ud83d", { "a b": 1 }, { é: 1 }, deep, 1n as never, undefined as never, { a: undefined as never }] as Json[]) {
      expect(() => writeCanonical(value)).toThrow();
    }
    expect(text(writeCanonical({ b: 1, a: { d: [], c: -0 } }))).toBe('{"a":{"c":0,"d":[]},"b":1}');
  });

  it("reads a device list", () => {
    expect(readDeviceListContents(utf8(devices.taken))).toEqual(JSON.parse(devices.taken));
  });

  it.each(Object.entries<[string, string]>(devices.refused))("refuses a device list with %s", (_, [from, to]) => {
    expect(() => readDeviceListContents(utf8(devices.taken.replaceAll(from, to)))).toThrow();
  });

  it.each<string>(keys.taken)("reads the keys sent: %s", (written) => {
    expect(readKeysSent(utf8(written), 3)).toEqual(JSON.parse(written));
    expect(() => readKeysSent(utf8(written), 4)).toThrow();
  });

  it.each(Object.entries<[string, string]>(keys.refused))("refuses keys sent with %s", (_, [from, to]) => {
    expect(() => readKeysSent(utf8(keys.taken[0].replaceAll(from, to)), 3)).toThrow();
  });
});

describe("the padding", () => {
  it("gives back what it was given, in whole blocks", () => {
    for (const [length, blocks] of [[0, 1], [1, 1], [4088, 1], [4089, 2], [10_000, 3]] as const) {
      const contents = new Uint8Array(length).fill(65);
      expect(pad(contents).length).toBe(blocks * paddingBlock);
      expect(unpad(pad(contents))).toEqual(contents);
    }
  });

  it("hides nothing", () => {
    const padded = pad(utf8("[1,2]"));
    const changed = (change: (data: Uint8Array) => Uint8Array | void) => {
      const copy = padded.slice();
      return change(copy) ?? copy;
    };
    expect(text(unpad(changed(() => {})))).toBe("[1,2]");
    for (const other of [
      changed((data) => { data[data.length - 1] = 1; }), changed((data) => { data[13] = 1; }), changed((data) => { data[0] = 1; }), changed((data) => { data[6] = 16; }),
      new Uint8Array([...padded, ...new Uint8Array(paddingBlock)]), new Uint8Array([...padded, 0]), padded.subarray(0, -1), new Uint8Array(),
    ]) expect(() => unpad(other)).toThrow();
  });
});

describe("base64", () => {
  it("is taken as Swift writes it, and no other way", () => {
    for (const [written, length] of [["", 0], ["AA==", 1], ["AAA=", 2], ["AAAA", 3], ["/+8=", 2]] as const) {
      expect(base64Length(written)).toBe(length);
      expect(base64Bytes(written)?.length).toBe(length);
    }
    for (const other of ["A", "AA", "AAA", "AB==", "AAB=", "A===", "====", "AA=A", "AA==AAAA", "_-8=", " AAA", "AAAA\n", null, 1]) {
      expect(base64Length(other)).toBeNull();
      expect(base64Bytes(other)).toBeNull();
    }
  });
});
