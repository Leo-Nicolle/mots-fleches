import { test } from "node:test";
import assert from "node:assert/strict";
import {
  fold,
  diacritics,
  participleLike,
  parseClues,
  buildSpellings,
  dedupeClues,
  reaccentText,
  makePicker,
  parseMap,
} from "./build-definitions.mjs";

test("fold is the grid-answer key: accents, apostrophes, hyphens and spaces dropped", () => {
  assert.equal(fold(" À CONTRE-LUMIÈRE "), "ACONTRELUMIERE");
  assert.equal(fold("ARC-EN-CIEL"), "ARCENCIEL");
  assert.equal(fold("L'ENVERS"), "LENVERS");
  assert.equal(fold("Né"), "NE");
});

test("buildSpellings lists every faithful spelling of a folded key in dico order", () => {
  const spellings = buildSpellings(["CHAT", "CHAT", "CHÂT", "COTE", "CÔTE", "COTE"]);
  assert.deepEqual(spellings.get("CHAT"), ["CHAT", "CHÂT"]);
  assert.deepEqual(spellings.get("COTE"), ["COTE", "CÔTE"]);
});

test("participleLike separates participles from finite forms", () => {
  // participles / agreement forms
  for (const word of ["NÉ", "NÉE", "NÉS", "NÉES", "COTÉ", "COTÉE", "DÉCHIFFRÉS", "ÉTÉ"]) {
    assert.equal(participleLike(word), true, word);
  }
  // finite forms and infinitives never end on an accented vowel
  for (const word of ["DECHIFFRE", "DECHIFFREZ", "DECHIFFRER", "ABÎME", "AIME", "NE"]) {
    assert.equal(participleLike(word), false, word);
  }
});

test("parseClues handles commas and escaped apostrophes", () => {
  assert.deepEqual(parseClues('"A, B","IL REJOINT L\'OMERIQUE",,,'), [
    "A, B",
    "IL REJOINT L'OMERIQUE",
  ]);
});

/** A picker over a synthetic dico/corpus pair. */
function picker(spellings, corpus, ratio = 4) {
  return makePicker({
    spellings: new Map(Object.entries(spellings)),
    corpus: new Map(
      Object.entries(corpus).map(([key, entries]) => [
        key,
        entries.map(([spelling, rank]) => ({ spelling, rank })),
      ])
    ),
    ratio,
  });
}

test("the dominant corpus spelling wins a folded key", () => {
  const pick = picker(
    { ETE: ["ETE", "ÉTÉ"], MATIERE: ["MATIERE", "MATIÈRE"] },
    {
      ETE: [["ÉTÉ", 72], ["ETE", 10634]],
      MATIERE: [["MATIÈRE", 927], ["MATIERE", 58524]],
    }
  );
  assert.equal(pick("ETE"), "ÉTÉ");
  assert.equal(pick("MATIERE"), "MATIÈRE");
});

test("a genuinely ambiguous key is left alone instead of being guessed", () => {
  // `abaisses` and `abaissés` are both common (2:1), so the source spelling is
  // kept rather than a coin-flip accent.
  const spellings = { ABAISSES: ["ABAISSES", "ABAISSÉS"] };
  const corpus = { ABAISSES: [["ABAISSÉS", 167976], ["ABAISSES", 350190]] };
  assert.equal(picker(spellings, corpus)("ABAISSES"), null);
  // `ne` (negation) dominates `né` by 8x: that one is decided, even though the
  // participle reading is real (see the note in the plan).
  assert.equal(picker({ NE: ["NE", "NÉ"] }, { NE: [["NE", 47], ["NÉ", 417]] })("NE"), "NE");
  // the threshold is what decides: a 4.5x winner is inside `--accent-ratio 5`
  const close = { MOT: ["MOT", "MÔT"] };
  const ranks = { MOT: [["MOT", 100], ["MÔT", 450]] };
  assert.equal(picker(close, ranks, 4)("MOT"), "MOT");
  assert.equal(picker(close, ranks, 5)("MOT"), null);
});

test("a key the corpus never uses falls back to the most accented dico spelling", () => {
  const pick = picker({ AALENIEN: ["AALENIEN", "AALÉNIEN"] }, {});
  assert.equal(pick("AALENIEN"), "AALÉNIEN");
});

test("the participle role prefers the accented ending, the verb role avoids it", () => {
  const spellings = { DECHIFFRE: ["DECHIFFRE"], ABAISSE: ["ABAISSE", "ABAISSÉ"], COTE: ["COTE", "COTÉ", "CÔTE", "CÔTÉ"] };
  const corpus = {
    DECHIFFRE: [["DÉCHIFFRÉ", 132884], ["DÉCHIFFRE", 135158]],
    ABAISSE: [["ABAISSE", 41134], ["ABAISSÉ", 46002]],
    COTE: [["COTE", 7681], ["CÔTÉ", 461], ["CÔTE", 2500], ["COTÉ", 3576]],
  };
  const pick = picker(spellings, corpus);
  // a participle line renders the participle
  assert.equal(pick("DECHIFFRE", "participle"), "DÉCHIFFRÉ");
  assert.equal(pick("ABAISSE", "participle"), "ABAISSÉ");
  assert.equal(pick("COTE", "participle"), "COTÉ"); // least decorated accented form
  // a finite verb line renders the finite form
  assert.equal(pick("DECHIFFRE", "verb"), "DÉCHIFFRE");
  assert.equal(pick("ABAISSE", "verb"), "ABAISSE");
  // a noun keeps the corpus favourite when it dominates (`côté` 5x over `côte`)
  assert.equal(pick("COTE"), "CÔTÉ");
  // a noun whose readings are evenly matched keeps the source spelling
  assert.equal(picker({ COTE: ["COTE", "COTÉ", "CÔTE"] }, { COTE: [["CÔTE", 2500], ["COTÉ", 3576], ["COTE", 7681]] })("COTE"), null);
});

test("a composed answer keeps its spaces and lost hyphens come back", () => {
  const pick = picker({ SAINTOMER: [] }, { SAINTOMER: [["SAINT-OMER", 29491]] });
  assert.equal(pick("SAINTOMER"), "SAINT-OMER");
});

test("reaccentText only touches bare words and keeps the source's accents", () => {
  const pick = picker(
    { MATIERE: ["MATIERE", "MATIÈRE"], ETE: ["ETE", "ÉTÉ"], NE: ["NE", "NÉ"] },
    {
      MATIERE: [["MATIÈRE", 927], ["MATIERE", 58524]],
      ETE: [["ÉTÉ", 72], ["ETE", 10634]],
      NE: [["NE", 47], ["NÉ", 417]],
    }
  );
  // only the words the map knows are re-accented
  assert.equal(reaccentText("MATIERE TEXTILE VEGETALE", pick), "MATIÈRE TEXTILE VEGETALE");
  // an already accented word is preserved verbatim
  assert.equal(reaccentText("DÉJÀ ACCENTUÉ", pick), "DÉJÀ ACCENTUÉ");
  // an unknown word is untouched
  assert.equal(reaccentText("XYZQ", pick), "XYZQ");
  // an ambiguous word stays as the source wrote it
  assert.equal(reaccentText("IL NE PENSE", pick), "IL NE PENSE");
});

test("dedupeClues folds before comparing and keeps the accented survivor", () => {
  assert.deepEqual(dedupeClues(["ÉTÉ", "ETE", "ÉTÉS", "A"]), ["ÉTÉ", "ÉTÉS", "A"]);
});

test("diacritics counts combining marks", () => {
  assert.equal(diacritics("ETE"), 0);
  assert.equal(diacritics("ÉTÉ"), 2);
  assert.equal(diacritics("CÔTÉ"), 2);
});

test("parseMap reads the shipped TSV shape", () => {
  const rows = parseMap(
    ["ABAISSÉ\tABAISSER\tVerbe\tmasculine\tsingular\tparticiple\tpast\t-", "garbage"].join("\n")
  );
  assert.deepEqual(rows, [
    {
      form: "ABAISSE",
      lemma: "ABAISSER",
      categorie: "Verbe",
      genre: "masculine",
      nombre: "singular",
      mode: "participle",
      temps: "past",
      personne: "-",
    },
  ]);
});
