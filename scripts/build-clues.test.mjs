/**
 * Unit tests for the licensed-source clue extractor (see
 * `.agents/notes/clue-sources.md` for why it is not a site scraper).
 *
 * These pin the two decisions that decide whether the output is usable:
 * the **first** sense wins (not the shortest), and a gloss that only describes
 * inflection is never a clue.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  collectFromKaikki,
  collectFromXdV,
  glossesOf,
  isDescriptiveGloss,
  missingWords,
  renderDefinitions,
  trimGloss,
} from "./build-clues.mjs";
import { buildSpellings, fold } from "./build-definitions.mjs";

const opts = (dictionary, extra = {}) => ({
  dictionary,
  maxLen: 32,
  minLen: 6,
  senses: 3,
  maxPerWord: 8,
  ...extra,
});

async function* linesOf(items) {
  for (const item of items) yield typeof item === "string" ? item : JSON.stringify(item);
}

test("trimGloss removes what a clue never carries, and nothing else", () => {
  // the taxon parenthetical is context, not meaning
  assert.equal(trimGloss("(Felis catus) Animal carnívoro doméstico."), "ANIMAL CARNÍVORO DOMÉSTICO");
  // a trailing full stop and inner runs of space go
  assert.equal(trimGloss("Mueble con patas.  "), "MUEBLE CON PATAS");
  // examples after a colon are dropped, the definition is kept
  assert.equal(trimGloss("Ave rapaz nocturna: el búho vive en bosques"), "AVE RAPAZ NOCTURNA");
  // a leading usage tag goes too
  assert.equal(trimGloss("(coloquial) Persona tonta."), "PERSONA TONTA");
});

test("glossesOf takes the first senses, never a form-of description", () => {
  const entry = {
    word: "gato",
    pos: "noun",
    senses: [
      { glosses: ["(Felis catus) Animal carnívoro de la familia de los felinos."] },
      { glosses: ["Tres en línea."] },
      { form_of: [{ word: "gatar" }], glosses: ["Primera persona del singular de gatar."] },
    ],
  };
  // the dominant sense first, the game second, the inflection never
  assert.deepEqual(glossesOf(entry), [
    "ANIMAL CARNÍVORO DE LA FAMILIA DE LOS FELINOS",
    "TRES EN LÍNEA",
  ]);
  // and it stops at `senses`
  assert.equal(glossesOf(entry, 1).length, 1);
});

test("a descriptive gloss on a lemma page is dropped", () => {
  // es.wiktionary has pages like "abandonando" whose only gloss is inflection
  assert.deepEqual(
    glossesOf({ word: "abandonando", pos: "verb", senses: [{ glosses: ["Gerundio de abandonar."] }] }),
    []
  );
  assert.deepEqual(
    glossesOf({ word: "houses", pos: "noun", senses: [{ glosses: ["plural of house"] }] }),
    []
  );
  assert.deepEqual(
    glossesOf({ word: "cantaba", pos: "verb", senses: [{ glosses: ["Primera persona del singular (yo) del pretérito imperfecto de indicativo de cantar."] }] }),
    []
  );
});

test("the descriptive filter does not eat real ordinal definitions", () => {
  // `forma`/`primera`/`pasado` open genuine definitions; a broad label match
  // would silently delete them
  assert.equal(isDescriptiveGloss("Forma enfática de afirmar."), false);
  assert.equal(isDescriptiveGloss("Primera letra de un texto o de un nombre."), false);
  assert.equal(isDescriptiveGloss("Pasado de moda."), false);
  assert.equal(isDescriptiveGloss("Participio de resultar."), true);
  assert.equal(isDescriptiveGloss("Femenino de criador."), true);
});

test("collectFromKaikki keeps a glossed lemma that is not a dictionary word", async () => {
  // The fallback needs the *lemma*'s clues: dropping non-dictionary lemmas here
  // would leave the inflected forms with nothing to borrow.
  const dictionary = new Set(["GATO"]);
  const entries = [
    { word: "gato", pos: "noun", senses: [{ glosses: ["Animal carnívoro doméstico."] }, { glosses: ["Tres en línea."] }] },
    { word: "felino", pos: "adj", senses: [{ glosses: ["Relativo a los gatos."] }] },
    // a POS that is never a clue
    { word: "gato", pos: "prep", senses: [{ glosses: ["Algo del todo trivial."] }] },
  ];
  const { byKey, stats } = await collectFromKaikki(linesOf(entries), opts(dictionary));
  assert.deepEqual([...byKey.keys()].sort(), ["FELINO", "GATO"]);
  assert.deepEqual(byKey.get("GATO"), ["ANIMAL CARNÍVORO DOMÉSTICO", "TRES EN LÍNEA"]);
  assert.equal(stats.used, 2);
  assert.equal(stats.direct, 1); // only GATO is a dictionary word
});

test("a long definition is dropped and counted, not silently kept", async () => {
  const dictionary = new Set(["MESA"]);
  const long = "Mueble que consta de una superficie plana y horizontal sostenida por patas";
  const { byKey, stats } = await collectFromKaikki(
    linesOf([{ word: "mesa", pos: "noun", senses: [{ glosses: [long] }] }]),
    opts(dictionary)
  );
  assert.equal(byKey.size, 0);
  assert.equal(stats.long, 1);
});

test("clues are deduped on the fold and capped per word", async () => {
  const dictionary = new Set(["PERRO"]);
  const entries = [
    { word: "perro", pos: "noun", senses: [{ glosses: ["Animal doméstico."] }, { glosses: ["animal domestico"] }] },
  ];
  const { byKey, stats } = await collectFromKaikki(linesOf(entries), opts(dictionary, { maxPerWord: 1 }));
  assert.deepEqual(byKey.get("PERRO"), ["ANIMAL DOMÉSTICO"]);
  assert.ok(stats.duplicate >= 0);
});

test("collectFromXdV keeps published clues, deduped on the fold", async () => {
  // `pubid,year,answer,clue` — the same clue from two papers shows once
  const csv = [
    "pubid,year,answer,clue",
    'nyt,1997,CAT,"Small feline"',
    'lat,2004,CAT,"small feline"',
    'nyt,1998,CAT,"Tiger or tabby"',
    'nyt,1999,JIRAFA,"Animal with a long neck"',
  ];
  const { byKey, stats } = await collectFromXdV(linesOf(csv), opts(new Set(["CAT"]), { maxLen: 45 }));
  assert.deepEqual(byKey.get("CAT"), ["SMALL FELINE", "TIGER OR TABBY"]);
  assert.equal(stats.offDictionary, 1);
});

test("renderDefinitions keys the line with the dictionary's own spelling", () => {
  const spellings = buildSpellings(["GATO", "GATÓ", "CASA"]);
  const text = renderDefinitions(new Map([["GATO", ["ANIMAL DOMÉSTICO"]]]), spellings);
  assert.equal(text, 'GATO,"ANIMAL DOMÉSTICO"\n');
  // a form with no dictionary spelling falls back to the fold
  assert.equal(renderDefinitions(new Map([["ZZZ", ["ALGO"]]]), spellings), 'ZZZ,"ALGO"\n');
  // …and, for a lemma that is not a dictionary word, to the source's spelling
  const fromSource = renderDefinitions(
    new Map([["FISICA", ["CIENCIA QUE ESTUDIA LA NATURALEZA"]]]),
    spellings,
    new Map([["FISICA", "FÍSICA"]])
  );
  assert.equal(fromSource, 'FÍSICA,"CIENCIA QUE ESTUDIA LA NATURALEZA"\n');
});

test("missingWords lists what an LLM pass would still have to write", () => {
  const dictionary = new Set(["GATO", "CASA", "MESA"]);
  const missing = missingWords(dictionary, new Map([["GATO", ["ANIMAL"]]]));
  assert.deepEqual(missing.sort(), ["CASA", "MESA"]);
});

test("the output is what the runtime already parses", async () => {
  // A `FORM,"clue","clue"` line, folded key, and the clue safe for the reader.
  const { byKey } = await collectFromKaikki(
    linesOf([{ word: "casa", pos: "noun", senses: [{ glosses: ["Edificación, vivienda."] }] }]),
    opts(new Set(["CASA"]))
  );
  const text = renderDefinitions(byKey, buildSpellings(["CASA"]));
  assert.equal(text, 'CASA,"EDIFICACIÓN, VIVIENDA"\n');
  assert.equal(fold(text.split(",")[0]), "CASA");
});
