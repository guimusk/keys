/** The vault is sealed in whole blocks, so its size says little (`CloudBlob.paddingBlock`). */
export const paddingBlock = 4096;

/** `CloudBlob.pad`: the length (8 bytes, big-endian), the contents, then zeros up to a whole block. */
export function pad(contents: Uint8Array): Uint8Array<ArrayBuffer> {
  const padded = new Uint8Array(Math.ceil((8 + contents.length) / paddingBlock) * paddingBlock);
  new DataView(padded.buffer).setBigUint64(0, BigInt(contents.length));
  padded.set(contents, 8);
  return padded;
}

/** `CloudBlob.unpad`: the contents, if they were padded that way and no other. Throws otherwise. */
export function unpad(padded: Uint8Array): Uint8Array {
  const end = 8 + Number(new DataView(padded.buffer, padded.byteOffset, padded.byteLength).getBigUint64(0));
  if (padded.length !== Math.ceil(end / paddingBlock) * paddingBlock || padded.subarray(end).some((byte) => byte !== 0)) throw new Error("padded another way");
  return padded.subarray(8, end);
}
