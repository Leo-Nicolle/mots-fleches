/** First bytes of a `{locale}.vec.bin` (see `scripts/build-embeddings.mjs`). */
const MAGIC = "MFVEC";

/** Is `buffer` a theme-vector asset, and not e.g. an HTML fallback page? */
export function isVectorAsset(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < MAGIC.length) return false;
  return String.fromCharCode(...new Uint8Array(buffer, 0, MAGIC.length)) === MAGIC;
}
