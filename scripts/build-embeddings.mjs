#!/usr/bin/env node
/**
 * Build a per-locale word-embedding asset from a FastText `.vec` file.
 *
 * Produces `client/public/{locale}.vec.bin`, a compact binary of unit-normalized
 * int8 vectors for every dictionary word that has a matching vector in the
 * model. The theme worker loads this asset and ranks candidates by cosine
 * similarity to the theme.
 *
 * Binary format (little-endian):
 *   magic  "MFVEC" (5 bytes) + version u8 = 1
 *   dim    u32
 *   count  u32
 *   then `count` entries, each:
 *     wordLen u16, word (ASCII uppercase, accent-stripped), vector dim × i8
 *
 * The vectors are L2-normalized then scaled by 127, so cosine ≈ dot / 16129.
 *
 * Usage (no Python needed — use the 300-dim vectors directly):
 *   curl -L -o cc.fr.300.vec.gz https://dl.fbaipublicfiles.com/fasttext/vectors-crawl/cc.fr.300.vec.gz
 *   node scripts/build-embeddings.mjs --locale fr-fr --vec cc.fr.300.vec.gz
 *
 * To ship a smaller (~45 MB) 100-dim asset instead, reduce the model with
 * FastText's `reduce_model` (requires the fasttext package) and pass the
 * resulting `.vec` here. The dimension is read from the file, so nothing else
 * changes.
 *
 * Flags:
 *   --locale  locale key matching client/public/{locale}.zip (default fr-fr)
 *   --vec     path to a .vec or .vec.gz file (word per line: "word v1 v2 …")
 *   --out     output directory (default client/public)
 *   --min-zipf <z>  keep only words the zip's `freq.bin` scores above z
 *   --exclude <f>   leave out the words of this file (one per line)
 *   --limit   stop after N matched words (for smoke tests)
 *   --selftest  run an in-process round-trip check and exit
 */
import { readFileSync, writeFileSync, createReadStream } from "node:fs";
import { createGunzip } from "node:zlib";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import path from "node:path";
import AdmZip from "adm-zip";
import { decodeFreq, fromGrade } from "./build-frequency.mjs";

const MAGIC = Buffer.from("MFVEC", "ascii");
const VERSION = 1;

/** Dictionary word normalization — mirrors client/src/worker/utils/dico.ts. */
export function normalizeDictWord(w) {
  return w
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ ?'?-?/g, "")
    .toUpperCase();
}

/** Matching key for a model word: lowercase + accent-folded. */
export function normalizeKey(w) {
  return w
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** L2-normalize a float vector, scale by 127, round to int8. */
export function quantize(vec) {
  let sum = 0;
  for (let i = 0; i < vec.length; i++) sum += vec[i] * vec[i];
  const norm = Math.sqrt(sum) || 1;
  const out = new Int8Array(vec.length);
  for (let i = 0; i < vec.length; i++) {
    const v = Math.round((vec[i] / norm) * 127);
    out[i] = v < -128 ? -128 : v > 127 ? 127 : v;
  }
  return out;
}

/** Encode entries (word + float vector) into the .vec.bin buffer. */
export function encodeBin(dim, entries) {
  const headerSize = MAGIC.length + 1 + 8;
  let bodySize = 0;
  for (const { word } of entries) bodySize += 2 + Buffer.byteLength(word) + dim;
  const buf = Buffer.alloc(headerSize + bodySize);
  let off = 0;
  MAGIC.copy(buf, off);
  off += MAGIC.length;
  buf.writeUInt8(VERSION, off);
  off += 1;
  buf.writeUInt32LE(dim, off);
  off += 4;
  buf.writeUInt32LE(entries.length, off);
  off += 4;
  for (const { word, vec } of entries) {
    const wb = Buffer.from(word, "utf8");
    buf.writeUInt16LE(wb.length, off);
    off += 2;
    wb.copy(buf, off);
    off += wb.length;
    const q = quantize(vec);
    for (let i = 0; i < dim; i++) buf.writeInt8(q[i], off + i);
    off += dim;
  }
  return buf;
}

/** Read `dico.txt` from a locale zip, returning the deduped normalized words. */
function readDictionary(zipPath) {
  const zip = new AdmZip(zipPath);
  const entry = zip.getEntry("dico.txt");
  if (!entry) throw new Error(`no dico.txt in ${zipPath}`);
  const raw = zip.readAsText(entry).trim().split(",");
  const set = new Set();
  for (const w of raw) {
    const n = normalizeDictWord(w);
    if (n.length >= 2) set.add(n);
  }
  return set;
}

/**
 * Drop the words that are not worth a download: excluded ones, and those the
 * zip's `freq.bin` scores at `minZipf` or below. The first spelling of a word
 * gives its score, as in the client.
 */
export function trimDictionary(dict, zipPath, { minZipf = 0, exclude = [] }) {
  const out = new Set(dict);
  for (const w of exclude) out.delete(normalizeDictWord(w));
  if (minZipf > 0) {
    const zip = new AdmZip(zipPath);
    const freq = zip.getEntry("freq.bin");
    if (!freq) throw new Error(`--min-zipf needs freq.bin in ${zipPath}`);
    const grades = decodeFreq(zip.readFile(freq));
    const seen = new Set();
    zip.readAsText("dico.txt").trim().split(",").forEach((raw, i) => {
      const w = normalizeDictWord(raw);
      if (seen.has(w)) return;
      seen.add(w);
      if (fromGrade(grades[i]) <= minZipf) out.delete(w);
    });
  }
  return out;
}

/** Stream a .vec/.vec.gz file, invoking onWord(word, vecFloatArray) per line. */
async function streamVec(vecPath, onHeader, onWord) {
  const readStream = createReadStream(vecPath);
  let input = readStream;
  if (vecPath.endsWith(".gz")) input = readStream.pipe(createGunzip());
  const rl = createInterface({ input, crlfDelay: Infinity });
  try {
    let first = true;
    for await (const line of rl) {
      if (first) {
        first = false;
        const [count, dim] = line.trim().split(/\s+/).map(Number);
        onHeader(dim, count);
        continue;
      }
      const idx = line.indexOf(" ");
      if (idx < 0) continue;
      const word = line.slice(0, idx);
      const vec = new Float32Array(line.slice(idx + 1).trim().split(/\s+/).map(Number));
      onWord(word, vec);
    }
  } finally {
    rl.close();
    readStream.destroy();
  }
}

export async function buildEmbeddings({ zipPath, vecPath, outDir, limit, minZipf, exclude }) {
  const dict = trimDictionary(readDictionary(zipPath), zipPath, { minZipf, exclude });
  const needed = new Set([...dict].map((w) => w.toLowerCase()));

  let dim = 0;
  const found = new Map(); // key -> Float32Array (first match wins)
  let scanned = 0;

  await streamVec(
    vecPath,
    (d) => (dim = d),
    (word, vec) => {
      if (limit && found.size >= limit) return;
      if (vec.length !== dim) return; // skip ragged lines
      const key = normalizeKey(word);
      if (needed.has(key) && !found.has(key)) {
        found.set(key, vec);
      }
      scanned++;
    }
  );

  const entries = [];
  for (const w of dict) {
    const vec = found.get(w.toLowerCase());
    if (vec) entries.push({ word: w, vec });
  }

  const buf = encodeBin(dim, entries);
  const outPath = path.join(outDir, `${path.basename(zipPath).replace(/\.zip$/, "")}.vec.bin`);
  writeFileSync(outPath, buf);

  return { dim, dictWords: dict.size, matched: entries.length, scanned, outPath };
}

function selftest() {
  const entries = [
    { word: "CHAT", vec: new Float32Array([1, 0, 0]) },
    { word: "CHIEN", vec: new Float32Array([0, 1, 0]) },
  ];
  const buf = encodeBin(3, entries);

  // Decode round-trip
  let off = 0;
  if (buf.toString("ascii", off, off + 5) !== "MFVEC") throw new Error("bad magic");
  off += 5;
  if (buf.readUInt8(off) !== VERSION) throw new Error("bad version");
  off += 1;
  const dim = buf.readUInt32LE(off); off += 4;
  const count = buf.readUInt32LE(off); off += 4;
  const decoded = [];
  for (let i = 0; i < count; i++) {
    const len = buf.readUInt16LE(off); off += 2;
    const word = buf.toString("ascii", off, off + len); off += len;
    const vec = new Int8Array(dim);
    for (let d = 0; d < dim; d++) vec[d] = buf.readInt8(off + d);
    off += dim;
    decoded.push({ word, vec });
  }
  if (decoded.length !== 2) throw new Error("count mismatch");
  if (decoded[0].word !== "CHAT") throw new Error("word mismatch");
  if (decoded[0].vec[0] !== 127 || decoded[0].vec[1] !== 0) throw new Error("quantize mismatch");
  return { ok: true, dim, count };
}

async function main() {
  const args = process.argv.slice(2);
  const get = (name, def) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : def;
  };

  if (args.includes("--selftest")) {
    const r = selftest();
    console.log(`selftest ok — dim=${r.dim} count=${r.count}`);
    return;
  }

  const locale = get("locale", "fr-fr");
  const vecPath = get("vec");
  const outDir = get("out", "client/public");
  const limit = get("limit") ? Number(get("limit")) : undefined;

  const minZipf = Number(get("min-zipf", "0"));
  const excludePath = get("exclude");
  const exclude = excludePath ? readFileSync(excludePath, "utf8").split("\n").filter(Boolean) : [];

  if (!vecPath) {
    console.error("Missing --vec <path/to/cc.XX.NNN.vec[.gz]>");
    process.exit(1);
  }

  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const zipPath = path.join(root, "client/public", `${locale}.zip`);

  const result = await buildEmbeddings({ zipPath, vecPath, outDir: path.resolve(root, outDir), limit, minZipf, exclude });
  console.log(
    `wrote ${result.outPath}\n` +
      `  dict words: ${result.dictWords}\n` +
      `  matched:    ${result.matched}\n` +
      `  dim:        ${result.dim}\n` +
      `  vec lines:  ${result.scanned}`
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
