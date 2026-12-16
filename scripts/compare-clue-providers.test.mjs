/**
 * Unit tests for the provider comparison (`scripts/compare-clue-providers.mjs`).
 *
 * What is pinned: both sides are asked about **the same words** (the point of
 * the tool), and the report states the shape of a side — length, one-word share,
 * rejections, cost — rather than a verdict nobody can check.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSideArgs, pickWords, renderComparison, sideStats } from "./compare-clue-providers.mjs";
import { parseGeneratedRows } from "./generate-clues.mjs";

const WORDS = ["AARONIDE", "ABACOST", "CHAT", "CHATTE", "GRAINETTE"];
const rows = (entries) => entries.map(([word, clues]) => ({ key: word, word, clues }));

test("the two sides get one shared word list, in frequency order", () => {
  const generated = new Set(["AARONIDE", "ABACOST", "GRAINETTE"]);
  const entries = pickWords({ words: WORDS, generatedKeys: generated });
  assert.deepEqual(entries.map((entry) => entry.word).sort(), ["AARONIDE", "ABACOST", "GRAINETTE"]);
  // the dictionary's spelling, folded key
  assert.equal(entries.find((entry) => entry.key === "AARONIDE").word, "AARONIDE");
  // frequency narrows the list; a word with no rank sorts last
  const ranked = pickWords({
    words: WORDS,
    generatedKeys: generated,
    rank: new Map([["ABACOST", 5], ["GRAINETTE", 1]]),
  });
  assert.deepEqual(ranked.map((entry) => entry.key), ["GRAINETTE", "ABACOST", "AARONIDE"]);
  assert.deepEqual(pickWords({ words: WORDS, generatedKeys: generated, limit: 2 }).length, 2);
  // --words restricts both sides identically
  assert.deepEqual(
    pickWords({ words: WORDS, generatedKeys: generated, only: ["abacost"] }).map((entry) => entry.key),
    ["ABACOST"]
  );
});

test("sideStats measures the shape a comparison is about", () => {
  const rowsA = rows([
    ["CHAT", ["FÉLIN", "IL A PLUSIEURS VIES"]],
    ["CHATTE", ["FÉLIN FEMELLE"]],
  ]);
  const report = {
    rejected: [
      { key: "CHAT", clue: "TROP LONG ".repeat(6), reason: "too long" },
      { key: "CHAT", clue: "CHAT", reason: "is the answer" },
    ],
    usage: { promptTokens: 1000, completionTokens: 500, cachedTokens: 0 },
    model: "deepseek-flash",
    wallClockSeconds: 12,
    leftovers: [],
  };
  const stats = sideStats({ rows: rowsA, report });
  assert.equal(stats.words, 2);
  assert.equal(stats.clues, 3);
  assert.equal(stats.cluesPerWord, 1.5);
  // FÉLIN (5) + IL A PLUSIEURS VIES (19) + FÉLIN FEMELLE (13) = 37 / 3 -> 12
  assert.equal(stats.meanLength, 12);
  assert.equal(stats.oneWord, 33.3); // FÉLIN only
  assert.equal(stats.rejected, 2);
  assert.deepEqual(stats.byReason, { "too long": 1, "is the answer": 1 });
  assert.equal(stats.promptTokens, 1000);
  assert.ok(stats.cost > 0);
  // an empty side does not divide by zero
  const empty = sideStats({ rows: [], report: null });
  assert.deepEqual(
    { words: empty.words, clues: empty.clues, meanLength: empty.meanLength, oneWord: empty.oneWord },
    { words: 0, clues: 0, meanLength: 0, oneWord: 0 }
  );
  assert.equal(empty.cost, null);
});

test("each side is asked the same words, re-asking by default", () => {
  const base = {
    locale: "fr-fr",
    provider: "openai",
    style: "corpus",
    listPath: "/tmp/words.txt",
    cacheDir: "/tmp/cache",
    outDir: "/tmp/out",
  };
  const forced = buildSideArgs({ ...base, force: true });
  // --redo + the shared file is what makes the two runs comparable
  assert.ok(forced.includes("--redo"));
  assert.equal(forced[forced.indexOf("--words-file") + 1], "/tmp/words.txt");
  assert.equal(forced[forced.indexOf("--provider") + 1], "openai");
  assert.equal(forced[forced.indexOf("--style") + 1], "corpus");
  // the default: a word a side already has is asked again, so both sides answer
  // the same sample in the same register
  assert.ok(forced.includes("--force"));
  // --reuse keeps what the side has (frugal, asymmetric)
  assert.equal(buildSideArgs({ ...base, force: false }).includes("--force"), false);
  // per-side overrides reach the right side only
  const flags = new Map([
    ["openai-model", "gpt-4o-mini"],
    ["openai-base-url", "http://127.0.0.1:9/v1"],
    ["openai-key", "sk-test"],
    ["temperature", "0.8"],
  ]);
  const withOverrides = buildSideArgs({ ...base, flags, force: true });
  assert.equal(withOverrides[withOverrides.indexOf("--model") + 1], "gpt-4o-mini");
  assert.equal(withOverrides[withOverrides.indexOf("--base-url") + 1], "http://127.0.0.1:9/v1");
  assert.equal(withOverrides[withOverrides.indexOf("--api-key") + 1], "sk-test");
  assert.equal(withOverrides[withOverrides.indexOf("--temperature") + 1], "0.8");
  // DeepSeek's overrides do not leak into the OpenAI side
  assert.equal(withOverrides.includes("--deepseek-key"), false);
  assert.equal(withOverrides.includes("sk-d"), false);
});

test("the report puts the two clue lists side by side, per word", () => {
  const words = [
    { key: "CHAT", word: "CHAT" },
    { key: "CHATTE", word: "CHATTE" },
    { key: "GRAINETTE", word: "GRAINETTE" },
  ];
  const rowsA = rows([
    ["CHAT", ["FÉLIN DOMESTIQUE", "IL A PLUSIEURS VIES"]],
    ["CHATTE", ["FÉLIN FEMELLE"]],
  ]);
  const rowsB = rows([
    ["CHAT", ["FÉLIN"]],
    ["GRAINETTE", ["PETITE GRAINE"]],
  ]);
  const statsA = sideStats({ rows: rowsA, report: { model: "deepseek-flash", usage: { promptTokens: 10, completionTokens: 10 } } });
  const statsB = sideStats({ rows: rowsB, report: { model: "gpt-4o-mini", usage: { promptTokens: 10, completionTokens: 10 } } });
  const text = renderComparison({
    rowsA,
    rowsB,
    statsA,
    statsB,
    sideA: { label: "DeepSeek", namespace: "fr-fr.corpus.jsonl" },
    sideB: { label: "OpenAI", namespace: "fr-fr.corpus.openai.jsonl" },
    style: "corpus",
    words,
    profile: "scripts/assets/clue-style.fr-fr.md",
    generatedAt: "2026-01-01",
  });
  // both sides, quoted, on the same row
  assert.match(text, /\| \*\*CHAT\*\* \| « FÉLIN DOMESTIQUE »<br>« IL A PLUSIEURS VIES » \| « FÉLIN » \|/);
  // a word one side missed is reported as such, not silently skipped
  assert.match(text, /« FÉLIN FEMELLE » \| — \|/); // CHATTE: only A
  assert.match(text, /— \| « PETITE GRAINE » \|/); // GRAINETTE: only B
  assert.match(text, /1 mot\(s\) que OpenAI n'a pas couverts/);
  assert.match(text, /1 mot\(s\) que DeepSeek n'a pas couverts/);
  assert.match(text, /# DeepSeek vs OpenAI — 3 mots, style `corpus`/);
  assert.match(text, /## Rejets/);
});

test("a generated file is read back with its faithful spelling", () => {
  const rows = parseGeneratedRows(
    'GRAINETTE,"PETITE GRAINE","ELLE A DU GRAIN A MOUDRE"\n\nCHAT,"FÉLIN"'
  );
  assert.deepEqual(rows, [
    { key: "GRAINETTE", word: "GRAINETTE", clues: ["PETITE GRAINE", "ELLE A DU GRAIN A MOUDRE"] },
    { key: "CHAT", word: "CHAT", clues: ["FÉLIN"] },
  ]);
  // a line with no clue is not a row
  assert.deepEqual(parseGeneratedRows('CHAT,\n""'), []);
});
