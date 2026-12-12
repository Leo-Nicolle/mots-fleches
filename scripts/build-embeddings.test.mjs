import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import AdmZip from "adm-zip";
import {
  normalizeDictWord,
  normalizeKey,
  quantize,
  encodeBin,
  buildEmbeddings,
  trimDictionary,
} from "./build-embeddings.mjs";
import { encodeFreq } from "./build-frequency.mjs";

test("normalizeDictWord strips accents, hyphens, apostrophes and uppercases", () => {
  assert.equal(normalizeDictWord(" Éléphant "), "ELEPHANT");
  assert.equal(normalizeDictWord("ARC-EN-CIEL"), "ARCENCIEL");
  assert.equal(normalizeDictWord("AUJOURD'HUI"), "AUJOURDHUI");
});

test("normalizeKey lowercases and folds accents", () => {
  assert.equal(normalizeKey("Éléphant"), "elephant");
  assert.equal(normalizeKey("CHAT"), "chat");
});

test("quantize produces unit-scaled int8", () => {
  const q = quantize(new Float32Array([1, 0, 0]));
  assert.equal(q[0], 127);
  assert.equal(q[1], 0);
  assert.equal(q[2], 0);
});

test("encodeBin round-trips magic, dim, count, words and vectors", () => {
  const buf = encodeBin(3, [
    { word: "CHAT", vec: new Float32Array([1, 0, 0]) },
    { word: "CHIEN", vec: new Float32Array([0, 0, 1]) },
  ]);
  assert.equal(buf.toString("ascii", 0, 5), "MFVEC");
  assert.equal(buf.readUInt8(5), 1);
  assert.equal(buf.readUInt32LE(6), 3);
  assert.equal(buf.readUInt32LE(10), 2);

  let off = 14;
  const len = buf.readUInt16LE(off); off += 2;
  assert.equal(buf.toString("ascii", off, off + len), "CHAT"); off += len;
  assert.equal(buf.readInt8(off), 127); // first dim of [1,0,0]
});

test("buildEmbeddings filters to dictionary words and writes the bin", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "mfvec-"));

  const zipPath = path.join(dir, "fr-fr.zip");
  const zip = new AdmZip();
  zip.addFile("dico.txt", Buffer.from("CHAT,CHIEN,ÉLÉPHANT,ARC-EN-CIEL"));
  zip.writeZip(zipPath);

  const vecPath = path.join(dir, "cc.fr.3.vec");
  writeFileSync(vecPath, "2 3\nchat 1.0 0.0 0.0\néléphant 0.0 1.0 0.0\n");

  const result = await buildEmbeddings({ zipPath, vecPath, outDir: dir });

  assert.equal(result.dim, 3);
  assert.equal(result.dictWords, 4);
  assert.equal(result.matched, 2);

  const out = readFileSync(result.outPath);
  assert.equal(out.toString("ascii", 0, 5), "MFVEC");
  assert.equal(out.readUInt32LE(6), 3); // dim
  assert.equal(out.readUInt32LE(10), 2); // count

  // decode the two entries
  let off = 14;
  const words = [];
  for (let i = 0; i < 2; i++) {
    const len = out.readUInt16LE(off); off += 2;
    const word = out.toString("ascii", off, off + len); off += len;
    words.push(word);
    off += 3; // 3 × i8
  }
  assert.deepEqual(words.sort(), ["CHAT", "ELEPHANT"]);

  rmSync(dir, { recursive: true, force: true });
});

test("trimDictionary drops excluded and rare words", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "trim-"));
  const zipPath = path.join(dir, "xx.zip");
  const zip = new AdmZip();
  zip.addFile("dico.txt", Buffer.from("SOL,DÁMELO,ABABOL"));
  zip.addFile("freq.bin", encodeFreq(Uint8Array.from([160, 160, 16])));
  zip.writeZip(zipPath);
  const kept = trimDictionary(new Set(["SOL", "DAMELO", "ABABOL"]), zipPath, { minZipf: 1.5, exclude: ["DAMELO"] });
  assert.deepEqual([...kept], ["SOL"]);
  rmSync(dir, { recursive: true, force: true });
});
