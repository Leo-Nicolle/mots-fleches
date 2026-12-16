/** Shared bench inputs: fr-fr dictionary, theme vectors, seeded PRNG. */
import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const norm = (w: string) =>
  w.trim().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[ '-]/g, "").toUpperCase();

export function loadWords(locale: string): string[] {
  const zip = unzipSync(new Uint8Array(readFileSync(new URL(`../../client/public/${locale}.zip`, import.meta.url))));
  return new TextDecoder().decode(zip["dico.txt"]).trim().split(",").map(norm).filter((w) => w.length >= 2);
}

export interface Vectors {
  dim: number;
  words: string[];
  index: Map<string, number>;
  matrix: Int8Array;
}

export function loadVectors(locale: string): Vectors {
  const buf = readFileSync(new URL(`../../client/public/${locale}.vec.bin`, import.meta.url));
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let off = 6;
  const dim = view.getUint32(off, true);
  off += 4;
  const count = view.getUint32(off, true);
  off += 4;
  const words: string[] = new Array(count);
  const index = new Map<string, number>();
  const matrix = new Int8Array(count * dim);
  const dec = new TextDecoder();
  for (let i = 0; i < count; i++) {
    const len = view.getUint16(off, true);
    off += 2;
    words[i] = dec.decode(buf.subarray(off, off + len));
    off += len;
    index.set(words[i], i);
    for (let d = 0; d < dim; d++) matrix[i * dim + d] = view.getInt8(off + d);
    off += dim;
  }
  return { dim, words, index, matrix };
}

export function themeWords(v: Vectors, theme: string, dictSet: Set<string>, maxLen: number, n: number): string[] {
  const acc = new Float32Array(v.dim);
  for (const tok of theme.split(/\s+/)) {
    const i = v.index.get(norm(tok));
    if (i === undefined) continue;
    for (let d = 0; d < v.dim; d++) acc[d] += v.matrix[i * v.dim + d];
  }
  const scored: { w: string; s: number }[] = [];
  for (let i = 0; i < v.words.length; i++) {
    const w = v.words[i];
    if (w.length < 3 || w.length > maxLen || !/^[A-Z]+$/.test(w) || !dictSet.has(w)) continue;
    let dot = 0;
    for (let d = 0; d < v.dim; d++) dot += v.matrix[i * v.dim + d] * acc[d];
    scored.push({ w, s: dot });
  }
  scored.sort((a, b) => b.s - a.s);
  return scored.slice(0, n).map((e) => e.w);
}


/**
 * The client's `related` rule for theme-word forms (see `wordFamily`): cosine
 * similarity of the two words' vectors ≥ `min` (client: 0.5).
 */
export function relatedBy(v: Vectors, min = 0.5): (form: string, word: string) => boolean {
  return (a, b) => {
    const i = v.index.get(a);
    const j = v.index.get(b);
    if (i === undefined || j === undefined) return false;
    let dot = 0;
    let na = 0;
    let nb = 0;
    for (let d = 0; d < v.dim; d++) {
      const x = v.matrix[i * v.dim + d];
      const y = v.matrix[j * v.dim + d];
      dot += x * y;
      na += x * x;
      nb += y * y;
    }
    return dot / (Math.sqrt(na * nb) || 1) >= min;
  };
}
