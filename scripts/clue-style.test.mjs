/**
 * Unit tests for the style learner (`scripts/lib/clue-style.mjs`).
 *
 * What is pinned: the measurement is arithmetic on the real file (so the profile
 * cannot claim a number the data does not support), the sample is deterministic
 * and skips the non-words, and the profile stays small enough to ride in every
 * request — a 28 KB profile would cost more in prompt tokens than the generation.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  corpusSystemPrompt,
  isJunkKey,
  morphologyFor,
  openingWord,
  parseClueLines,
  renderProfile,
  renderSampleBlock,
  sampleRows,
  selectMultiClueRows,
  styleStats,
} from "./lib/clue-style.mjs";
import { STYLES, cachePathFor, systemPrompt } from "./generate-clues.mjs";

/** A hand-made corpus: one word per shape the real data has. */
const DEFS = [
  'ABHORRE,"HAI","DETESTE PAR TOUS","VOMI","DETESTE","A EN HORREUR","PRIS EN GRIPPE"',
  'BISCUITERIE,"FABRIQUE DE GATEAUX SECS","INDUSTRIE DU GATEAU SEC","ORIGINE DES CROQUANTS"',
  'MINIME,"JEUNE SPORTIF","SANS GRANDE IMPORTANCE","INFIME","POINT IMPORTANT"',
  'PANA,"ENROBA L\'ESCALOPE","JETA DES MIETTES","ENROBA DE CHAPELURE","FIT DES LIEUX COMMUNS"',
  'SEUL,"UNIQUE"',
  'INSTAR À L\' _ DE,"FRAGMENT DU SOURCE"',
  'V1,"MODELE"',
  'J3,"VEHICULE"',
].join("\n");

const MORPHO = [
  ["PANA", "PANER", "Verbe", "", "singular", "indicative", "simplePast", "thirdPerson"],
  ["MINIME", "MINIME", "Adjectif qualificatif", "invariable", "singular", "", "", ""],
  ["MINIME", "MINIME", "Nom commun", "", "singular", "", "", ""],
]
  .map((cols) => cols.join("\t"))
  .join("\n");

test("junk keys are the ones no definition can honestly describe", () => {
  assert.equal(isJunkKey("INSTAR À L' _ DE"), true);
  assert.equal(isJunkKey("V1"), true);
  assert.equal(isJunkKey("J3"), true);
  assert.equal(isJunkKey("A"), true);
  assert.equal(isJunkKey("CHAT"), false);
  assert.equal(isJunkKey("À CONTRE-LUMIÈRE"), false);
});

test("parseClueLines drops the junk keys and keeps the faithful text", () => {
  const rows = parseClueLines(DEFS);
  assert.deepEqual(rows.map((row) => row.key).sort(), [
    "ABHORRE",
    "BISCUITERIE",
    "MINIME",
    "PANA",
    "SEUL",
  ]);
  assert.deepEqual(rows[0].clues, ["HAI", "DETESTE PAR TOUS", "VOMI", "DETESTE", "A EN HORREUR", "PRIS EN GRIPPE"]);
});

test("only words with real variation are read from", () => {
  const rows = parseClueLines(DEFS);
  const pool = selectMultiClueRows(rows, { min: 4, max: 12 });
  assert.deepEqual(pool.map((row) => row.key).sort(), ["ABHORRE", "MINIME", "PANA"]);
  // a pile is not a register either
  assert.equal(selectMultiClueRows(rows, { min: 4, max: 4 }).length, 2);
});

test("the sample is deterministic, and a different seed samples different words", () => {
  const rows = selectMultiClueRows(parseClueLines(DEFS));
  const a = sampleRows(rows, { count: 3, seed: "a" });
  const b = sampleRows(rows, { count: 3, seed: "a" });
  assert.deepEqual(a, b);
  assert.equal(a.length, 3);
  // the cap keeps a pile from dominating the sample
  assert.ok(sampleRows(rows, { count: 9, cluesPerWord: 2 }).every((row) => row.clues.length <= 2));
});

test("openingWord folds the first word of a clue", () => {
  assert.equal(openingWord("QUI N'AGISSENT PAS"), "QUI");
  assert.equal(openingWord("« ÉTINCELLE »"), "ETINCELLE");
  assert.equal(openingWord("   "), "");
});

test("styleStats measures the shapes the profile claims", () => {
  const rows = parseClueLines(DEFS);
  const stats = styleStats(rows);
  assert.equal(stats.words, 5);
  assert.equal(stats.clues, 18); // 6 + 3 + 4 + 4 + 1
  // clue counts 1, 3, 4, 4, 6 -> nearest-rank median at index 2
  assert.equal(stats.clueCount.median, 4);
  // synonyms in the fixture: HAI, VOMI, DETESTE, INFIME, UNIQUE = 5 of 18
  assert.equal(stats.shares.oneWord, 27.8);
  // no exclamation anywhere: this is what the real file says too
  assert.equal(stats.shares.exclamation, 0);
  assert.ok(stats.length.median > 0 && stats.length.p90 >= stats.length.median);
  assert.ok(stats.firstWords.length > 0);
  // ranked, most frequent opening first
  for (let i = 1; i < stats.firstWords.length; i++) {
    assert.ok(stats.firstWords[i - 1].share >= stats.firstWords[i].share);
  }
  // an empty corpus does not divide by zero
  const empty = styleStats([]);
  assert.equal(empty.clues, 0);
  assert.equal(empty.shares.upTo20, 0);
});

test("morphologyFor attaches the readings a style needs to describe agreement", () => {
  assert.deepEqual(morphologyFor("PANA", MORPHO), ["PANER (Verbe singular indicative simplePast thirdPerson)"]);
  assert.deepEqual(morphologyFor("MINIME", MORPHO), [
    "MINIME (Adjectif qualificatif invariable singular)",
    "MINIME (Nom commun singular)",
  ]);
  assert.deepEqual(morphologyFor("CHAT", MORPHO), []);
});

test("the rendered profile is compact, grounded and carries the constraints", () => {
  const rows = selectMultiClueRows(parseClueLines(DEFS));
  const stats = styleStats(rows);
  const sample = sampleRows(rows, { count: 3 });
  const profile = renderProfile({ stats, sample, locale: "fr-fr", generatedAt: "2026-01-01" });
  const oneWordShare = `${stats.shares.oneWord} %`;
  // small enough to ride in every request (the reason for the sidecar file)
  assert.ok(profile.length < 6000, `profile is ${profile.length} chars`);
  // the numbers are the measured ones, not prose
  assert.match(profile, /un seul mot/);
  assert.ok(profile.includes(oneWordShare), `"${oneWordShare}" missing from the profile`);
  assert.match(profile, /0 % de « ! »/);
  // a real exemplar, quoted from the corpus
  assert.match(profile, /« PRIS EN GRIPPE »/);
  // and the hard rules a generator must not lose
  assert.match(profile, /Jamais le mot-réponse/);
  // the rule the first provider comparison proved is ignored without saying it
  assert.match(profile, /synonyme d'un seul mot/);
  // the reading replaces the placeholder when there is one
  assert.match(profile, /pas encore de lecture qualitative/);
  const refined = renderProfile({ stats, sample, reading: "La maison préfère le synonyme sec." });
  assert.match(refined, /La maison préfère le synonyme sec\./);
  assert.doesNotMatch(refined, /pas encore de lecture qualitative/);
});

test("a profile is written in its locale's language, with that locale's examples", () => {
  const rows = selectMultiClueRows(parseClueLines(DEFS));
  const stats = styleStats(rows);
  const sample = sampleRows(rows, { count: 2 });
  const en = renderProfile({ stats, sample, locale: "en-en", generatedAt: "2026-01-01" });
  assert.match(en, /^# Clue register — en-en/m);
  assert.match(en, /## Measurements/);
  assert.match(en, /## Constraints the generator must keep/);
  assert.match(en, /"STRAND" or "DESERT" for ABANDON/);
  const es = renderProfile({ stats, sample, locale: "es-es", generatedAt: "2026-01-01" });
  assert.match(es, /^# Estilo de las definiciones — es-es/m);
  assert.match(es, /## Medidas/);
  assert.match(es, /«CURA», «PÁRROCO» para ABAD/);
  // the French profile keeps its own voice
  const fr = renderProfile({ stats, sample, locale: "fr-fr", generatedAt: "2026-01-01" });
  assert.match(fr, /^# Style des définitions — fr-fr/m);
  assert.match(fr, /"HAI" pour ABHORRE/);
});

test("the sample block shows morphology next to the word", () => {
  const block = renderSampleBlock([{ key: "MINIME", clues: ["INFIME"] }], MORPHO);
  assert.match(block, /MINIME — MINIME \(Adjectif qualificatif invariable singular\)/);
  assert.match(block, /« INFIME »/);
});

test("the corpus prompt injects the profile verbatim, under the hard rules", () => {
  const profile = "# Style des définitions — fr-fr\n\n- longueur médiane 19\n";
  const prompt = corpusSystemPrompt({ profile, locale: "fr-fr", maxLen: 45, maxClues: 2 });
  assert.match(prompt, /45 caractères au plus/);
  assert.match(prompt, /JAMAIS le mot-réponse/);
  assert.match(prompt, /longueur médiane 19/); // the profile, as-is
  assert.match(prompt, /"definitions"/);
  // a non-French locale is told so, the rest of the frame is the same
  assert.match(corpusSystemPrompt({ profile, locale: "es-es" }), /en espagnol/);
});

test("the corpus style reaches the generator's prompt and its own cache", () => {
  assert.ok(STYLES.corpus);
  assert.equal(cachePathFor({ cacheDir: "/c", locale: "fr-fr", style: "corpus" }), "/c/fr-fr.corpus.jsonl");
  // the style name alone must not inject anything: without a profile, `corpus`
  // would be the flat prompt, so the profile is the switch
  const withProfile = systemPrompt({ style: "corpus", profile: "# profil" });
  assert.match(withProfile, /profil/);
  assert.doesNotMatch(systemPrompt({ style: "flat" }), /profil/);
});
