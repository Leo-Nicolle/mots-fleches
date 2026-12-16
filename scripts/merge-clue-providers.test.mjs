/**
 * Unit tests for the provider merge (`scripts/merge-clue-providers.mjs`).
 *
 * What is pinned: the winner's clues come first, exact duplicates never survive,
 * a near duplicate is dropped only when the wording is genuinely the same, and
 * the merge replaces the earlier line of a word (it does not add a second one).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  contentWords,
  jaccard,
  mergeClues,
  mergeProviderRows,
  renderMergeReport,
} from "./merge-clue-providers.mjs";
import { mergeGenerated } from "./generate-clues.mjs";

test("content words drop the grammar, jaccard measures the overlap", () => {
  assert.deepEqual([...contentWords("PARTIE DU JOUR")].sort(), ["JOUR", "PARTIE"]);
  // SANS is not a stopword here: it carries the meaning of « sans doute »
  assert.deepEqual([...contentWords("SANS DOUTE")].sort(), ["DOUTE", "SANS"]);
  assert.equal(jaccard(new Set(["A", "B"]), new Set(["A", "B"])), 1);
  assert.equal(jaccard(new Set(["A", "B"]), new Set(["C"])), 0);
  assert.equal(jaccard(new Set(["A", "B"]), new Set(["B", "C"])), 1 / 3);
  assert.equal(jaccard(new Set(), new Set(["A"])), 0);
});

test("mergeClues keeps the winner first, folds exact duplicates, caps the rest", () => {
  const sources = [
    { provider: "deepseek", clues: ["FÉLIN DOMESTIQUE", "IL A PLUSIEURS VIES"] },
    { provider: "openai", clues: ["felin domestique", "ANIMAL FAMILIER", "CHASSEUR DE SOURIS"] },
  ];
  const merged = mergeClues(sources, { maxClues: 3, nearDup: null });
  // the folded duplicate from the second provider is gone, order preserved
  assert.deepEqual(merged.clues, ["FÉLIN DOMESTIQUE", "IL A PLUSIEURS VIES", "ANIMAL FAMILIER"]);
  assert.equal(merged.dropped.exact, 1);
  // the fourth and later clues are reported as capped, not silently lost
  assert.equal(merged.dropped.capped, 1);
  // a single provider with room keeps everything
  assert.deepEqual(mergeClues([sources[0]], { maxClues: 5 }).clues, sources[0].clues);
});

test("a near duplicate is dropped only when the wording is really the same", () => {
  const sources = [
    { provider: "deepseek", clues: ["PARTIE DU JOUR"] },
    { provider: "openai", clues: ["PARTIE DU JOUR APRÈS MIDI", "MOMENT DE L'APRÈS-MIDI"] },
  ];
  // {PARTIE, JOUR} vs {PARTIE, JOUR, APRES, MIDI}: 2/4 = 0.5 -> kept at 0.8
  const kept = mergeClues(sources, { maxClues: 3, nearDup: 0.8 });
  assert.deepEqual(kept.clues, ["PARTIE DU JOUR", "PARTIE DU JOUR APRÈS MIDI", "MOMENT DE L'APRÈS-MIDI"]);
  // {JOUR, PARTIE} vs {JOUR, PARTIE, MIDI} at 0.66 still survives 0.6, dies at 0.5
  const strict = mergeClues(sources, { maxClues: 3, nearDup: 0.6 });
  assert.equal(strict.clues.length, 3);
  // at 0.4 the first variant is dropped (0.5 overlap) but a differently-worded
  // clue still survives: near-duplicate detection does not empty a word
  const loose = mergeClues(sources, { maxClues: 3, nearDup: 0.4 });
  assert.deepEqual(loose.clues, ["PARTIE DU JOUR", "MOMENT DE L'APRÈS-MIDI"]);
  assert.equal(loose.dropped.near, 1);
});

test("mergeProviderRows unites the keys and says who covered what", () => {
  const sources = [
    {
      provider: "deepseek",
      rows: [
        { key: "CHAT", word: "CHAT", clues: ["FÉLIN"] },
        { key: "CHATTE", word: "CHATTE", clues: ["FÉLIN FEMELLE"] },
      ],
    },
    {
      provider: "openai",
      rows: [
        { key: "CHAT", word: "CHAT", clues: ["ANIMAL FAMILIER"] },
        { key: "GRAINETTE", word: "GRAINETTE", clues: ["PETITE GRAINE"] },
      ],
    },
  ];
  const { entries, stats } = mergeProviderRows({ sources, maxClues: 3 });
  assert.deepEqual(entries.map((entry) => entry.key), ["CHAT", "CHATTE", "GRAINETTE"]);
  assert.deepEqual(entries[0].clues, ["FÉLIN", "ANIMAL FAMILIER"]);
  assert.equal(stats.words, 3);
  assert.equal(stats.multiProvider, 1);
  assert.equal(stats.singleProvider, 2);
  assert.equal(stats.clues, 4);
});

test("the merge report states its sources and its drops", () => {
  const report = renderMergeReport({
    stats: {
      words: 12,
      multiProvider: 9,
      singleProvider: 3,
      clues: 30,
      dropped: { exact: 4, near: 1, capped: 2 },
    },
    sources: [{ provider: "deepseek" }, { provider: "openai" }],
    style: "corpus",
    maxClues: 3,
    nearDup: 0.8,
    zipPath: "client/public/fr-fr.zip",
    wrote: false,
  });
  assert.match(report, /`deepseek` → `openai`/);
  assert.match(report, /\| mots fusionnés \| 12 \|/);
  assert.match(report, /doublons exacts écartés \| 4/);
  assert.match(report, /zip \| non touché/);
});

test("the merged lines replace the old ones instead of stacking up", () => {
  const before = [
    'CHAT,"FÉLIN DOMESTIQUE"', // the flat pass wrote this
    'ABHORRE,"HAI"', // and this
    'ZONE,"ESPACE"', // a source line, never replaced
  ].join("\n");
  const entries = [
    { key: "CHAT", word: "CHAT", clues: ["FÉLIN", "ANIMAL FAMILIER"] },
    { key: "ABHORRE", word: "ABHORRE", clues: ["PRIS EN GRIPPE", "DÉTESTÉ DE TOUS"] },
  ];
  const merged = mergeGenerated({
    definitionsText: before,
    entries,
    replace: new Set(entries.map((entry) => entry.key)),
  });
  assert.equal(merged.replaced, 2);
  assert.equal(merged.added, 2);
  const lines = merged.text.trimEnd().split("\n");
  assert.equal(lines.filter((line) => line.startsWith("CHAT,")).length, 1);
  assert.equal(lines[0], 'ZONE,"ESPACE"');
  assert.ok(lines.includes('CHAT,"FÉLIN","ANIMAL FAMILIER"'));
  assert.ok(lines.includes('ABHORRE,"PRIS EN GRIPPE","DÉTESTÉ DE TOUS"'));
  // the merge is idempotent: a second pass over its own output changes nothing
  const again = mergeGenerated({
    definitionsText: merged.text,
    entries,
    replace: new Set(entries.map((entry) => entry.key)),
  });
  assert.equal(again.text, merged.text);
});
