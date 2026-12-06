/**
 * Locale-aware resolution (phase B of
 * `.agents/plans/definitions-improvements.md`): Spanish re-inflects like
 * French, English shows the lemma's clues as written, and each locale answers
 * with its own closed-class table and its own note wording.
 *
 * The morphology maps themselves are built by `scripts/build-morphology.mjs`
 * (tested in `scripts/build-morphology.test.mjs`); here the map is a fixture in
 * the same TSV the zip carries, and the last block runs against the real
 * `es-es.zip` / `en-en.zip` when they are present.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { unzipSync } from "fflate";
import { WordsSearch } from "../../src/worker/utils/definition-search";
import {
  enEn,
  esEs,
  frFr,
  functionWordKey,
  localeProfile,
} from "../../src/worker/utils/locale-profile";

/** The map line format: FORM, LEMMA, CATEGORIE, GENRE, NOMBRE, MODE, TEMPS, PERSONNE. */
const mapLine = (
  form: string,
  lemma: string,
  categorie: string,
  genre = "",
  nombre = "",
  mode = "",
  temps = "",
  personne = ""
) => [form, lemma, categorie, genre, nombre, mode, temps, personne].join("\t");

describe("localeProfile", () => {
  it("finds the profile for a locale, by language when the region differs", () => {
    expect(localeProfile("fr-fr")).toBe(frFr);
    expect(localeProfile("es-es")).toBe(esEs);
    expect(localeProfile("en-en")).toBe(enEn);
    // a region variant resolves to the same language
    expect(localeProfile("es-ar")).toBe(esEs);
    expect(localeProfile("en-gb")).toBe(enEn);
    // unknown locale: the only locale that ships a complete map today
    expect(localeProfile("xx-xx")).toBe(frFr);
  });

  it("scopes the tagger to the locales that re-inflect", () => {
    // Spanish agrees clues, so it needs homonym disambiguation
    expect(esEs.inflect).toBe(true);
    expect(esEs.tagger?.model).toBe("/es-upos.bin");
    expect(frFr.inflect).toBe(true);
    expect(frFr.tagger?.model).toBe("/fr-upos.bin");
    // English does not re-inflect, so a tagger would have nothing to decide
    expect(enEn.inflect).toBe(false);
    expect(enEn.tagger).toBeNull();
  });

  it("keys the closed-class tables on the spelled capitals", () => {
    // the fold would merge the article `el` and the pronoun `él`
    expect(functionWordKey("el")).toBe("EL");
    expect(functionWordKey("él")).toBe("ÉL");
    expect(functionWordKey("l'")).toBe("L");
    expect(functionWordKey("(el")).toBe("EL");
  });
});

describe("Spanish resolution", () => {
  const definitions = [
    // the lemma's clue, reused for a form that has none
    'CASA,"VIVIENDA PEQUEÑA"',
    'GATO,"UN FELINO DOMÉSTICO"',
  ].join("\n");

  const morphoMap = [
    mapLine("CASA", "CASA", "Nom commun", "feminine", "singular"),
    mapLine("CASAS", "CASA", "Nom commun", "feminine", "plural"),
    mapLine("VIVIENDA", "VIVIENDA", "Nom commun", "feminine", "singular"),
    mapLine("VIVIENDAS", "VIVIENDA", "Nom commun", "feminine", "plural"),
    mapLine("PEQUEÑA", "PEQUEÑO", "Adjectif qualificatif", "feminine", "singular"),
    mapLine("PEQUEÑAS", "PEQUEÑO", "Adjectif qualificatif", "feminine", "plural"),
    mapLine("GATO", "GATO", "Nom commun", "masculine", "singular"),
    mapLine("GATA", "GATO", "Nom commun", "feminine", "singular"),
  ].join("\n");

  it("reuses a lemma's clues, re-inflected to the form's gender and number", () => {
    const search = new WordsSearch(esEs);
    search.loadDefinitions(definitions, morphoMap);
    const [result] = search.getDefinitions(["CASAS"]);
    expect(result.title).toBe("CASA");
    expect(result.text).toBe("VIVIENDAS PEQUEÑAS");
    expect(result.note).toBe("femenino plural de CASA");
  });

  it("agrees the Spanish determiner when the POS tagger knows it", () => {
    const search = new WordsSearch(esEs);
    search.loadDefinitions(definitions, morphoMap);
    // a stub tagger: the WASM model is not loaded in unit tests, and the
    // function-word branch only fires on DET/PRON
    search.setTagger((tokens) => tokens.map(() => "DET"));
    const [result] = search.getDefinitions(["GATA"]);
    expect(result.text.startsWith("UNA ")).toBe(true);
  });

  it("keeps the pronoun él apart from the article el", () => {
    const search = new WordsSearch(esEs);
    search.loadDefinitions(
      ['GATO,"ÉL DUERME"', 'PERRO,"EL ANIMAL"'].join("\n"),
      [
        mapLine("GATO", "GATO", "Nom commun", "masculine", "singular"),
        mapLine("GATA", "GATO", "Nom commun", "feminine", "singular"),
        mapLine("PERRO", "PERRO", "Nom commun", "masculine", "singular"),
        mapLine("PERRA", "PERRO", "Nom commun", "feminine", "singular"),
      ].join("\n")
    );
    // both words tag as DET/PRON, so only the spelled key can tell them apart
    search.setTagger((tokens) => tokens.map(() => "PRON"));
    expect(search.getDefinitions(["GATA"])[0].text).toBe("ELLA DUERME");
    search.setTagger((tokens) => tokens.map(() => "DET"));
    expect(search.getDefinitions(["PERRA"])[0].text).toBe("LA ANIMAL");
  });

  it("notes a verb form's mood and tense", () => {
    const search = new WordsSearch(esEs);
    search.loadDefinitions(
      'HABLAR,"USAR LA PALABRA"',
      [
        mapLine("HABLAR", "HABLAR", "Verbe", "", "", "infinitive"),
        mapLine("HABLANDO", "HABLAR", "Verbe", "", "", "gerund"),
        mapLine("HABLABAN", "HABLAR", "Verbe", "", "plural", "indicative", "imperfect", "thirdPerson"),
      ].join("\n")
    );
    expect(search.getDefinitions(["HABLANDO"])[0].note).toBe("gerundio de HABLAR");
    const [past] = search.getDefinitions(["HABLABAN"]);
    expect(past.note).toBe("pretérito imperfecto 3.ª pers. de HABLAR");
  });

  it("returns nothing when the locale has no clue data", () => {
    // es-es.zip ships no definitions.txt today: the map alone resolves nothing
    const search = new WordsSearch(esEs);
    search.loadDefinitions("", morphoMap);
    expect(search.getDefinitions(["CASAS"])).toEqual([]);
  });
});

describe("English resolution", () => {
  it("shows a lemma's clues as written, under a note", () => {
    const search = new WordsSearch(enEn);
    search.loadDefinitions(
      'CAT,"SMALL DOMESTIC FELINE"',
      [
        mapLine("CAT", "CAT", "Nom commun", "", "singular"),
        mapLine("CATS", "CAT", "Nom commun", "", "plural"),
      ].join("\n")
    );
    const [result] = search.getDefinitions(["CATS"]);
    expect(result.title).toBe("CAT");
    // English does not re-inflect: `SMALL DOMESTIC FELINE` is shown untouched
    expect(result.text).toBe("SMALL DOMESTIC FELINE");
    expect(result.note).toBe("plural of CAT");
  });

  it("notes verb forms in English", () => {
    const search = new WordsSearch(enEn);
    search.loadDefinitions(
      'WALK,"MOVE ON FOOT"',
      [
        mapLine("WALK", "WALK", "Verbe", "", "singular", "indicative", "present", "firstPerson"),
        mapLine("WALKED", "WALK", "Verbe", "", "singular", "indicative", "past", "thirdPerson"),
        mapLine("WALKING", "WALK", "Verbe", "", "", "participle", "present"),
      ].join("\n")
    );
    expect(search.getDefinitions(["WALKED"])[0].note).toBe("3rd person singular past tense of WALK");
    expect(search.getDefinitions(["WALKING"])[0].note).toBe("present participle of WALK");
  });
});

const esZip = path.resolve(__dirname, "../../public/es-es.zip");
const enZip = path.resolve(__dirname, "../../public/en-en.zip");
const publicDir = path.resolve(__dirname, "../../public");
const readZip = (file: string, name: string, fallback?: string) => {
  const files = unzipSync(readFileSync(file));
  const entry = files[name] ?? (fallback ? files[fallback] : undefined);
  return entry ? new TextDecoder().decode(entry).trim() : "";
};

/**
 * The maps built by `scripts/build-morphology.mjs` are git-ignored (like the
 * zips), so these run only against a built checkout.
 */
describe.skipIf(!existsSync(esZip))("shipped es-es morphology map", () => {
  let map = "";
  beforeAll(() => {
    map = readZip(esZip, "morpho-map.txt");
  }, 60_000);

  it("carries the vocabulary the resolver branches on", () => {
    // FreeLing's EAGLES tags decoded into the resolver's vocabulary: the gerund
    // is its own mode, the noun carries gender/number, the imperfect is not the
    // imperative.
    expect(map).toContain("HABLANDO\tHABLAR\tVerbe\t\t\tgerund\t\t");
    expect(map).toContain("CASAS\tCASA\tNom commun\tfeminine\tplural");
    expect(map).toMatch(/\tindicative\timperfect\t/);
    expect(map).toMatch(/\tVerbe\t\tsingular\tsubjunctive\tpresent\t/);
  });

  it("links a form to a lemma with features FreeLing attests", () => {
    // `hablaba` → HABLAR, imperfect; `casas` → CASAR (the verb) as well as CASA
    expect(map).toContain("HABLABA\tHABLAR\tVerbe\t\tsingular\tindicative\timperfect\tfirstPerson");
    expect(map).toContain("CASAS\tCASAR\tVerbe\t\tsingular\tindicative\tpresent\tsecondPerson");
  });
});

/**
 * The rebuilt es-es zip: Wikcionario glosses + FreeLing/Wikcionario morphology.
 * This is the end-to-end path the app actually takes — own clue, or a lemma's
 * clue re-inflected to the searched form.
 */
describe.skipIf(!existsSync(esZip))("shipped es-es clues", () => {
  let search: WordsSearch;
  beforeAll(() => {
    const files = unzipSync(readFileSync(esZip));
    const text = (name: string) => new TextDecoder().decode(files[name]).trim();
    search = new WordsSearch(esEs);
    search.loadDefinitions(text("definitions.txt"), text("morpho-map.txt"));
  }, 120_000);

  it("shows a dictionary word its own gloss", () => {
    const [result] = search.getDefinitions(["CASA"]);
    expect(result.title).toBe("CASA");
    expect(result.text).toContain("EDIFICACIÓN DESTINADA A VIVIENDA");
    expect(result.note).toBeUndefined();
  });

  it("reaches an inflected form through its lemma", () => {
    const [result] = search.getDefinitions(["ABANDONANDO"]);
    expect(result.title).toBe("ABANDONAR");
    expect(result.note).toBe("gerundio de ABANDONAR");
    expect(result.text.length).toBeGreaterThan(0);
  });

  it("reaches a plural through its lemma, agreeing the clue", () => {
    const results = search.getDefinitions(["CASAS"]);
    const noun = results.find((r) => r.title === "CASA");
    expect(noun?.note).toBe("femenino plural de CASA");
    expect(noun?.text.length).toBeGreaterThan(0);
  });

  it("leaves a word with no clue and no defined lemma empty", () => {
    expect(search.getDefinitions(["ZORZALILLO"])).toEqual([]);
  });
});

describe.skipIf(!existsSync(enZip))("shipped en-en clues", () => {
  let map = "";
  let search: WordsSearch;
  beforeAll(() => {
    const files = unzipSync(readFileSync(enZip));
    const text = (name: string) => new TextDecoder().decode(files[name]).trim();
    map = text("morpho-map.txt");
    search = new WordsSearch(enEn);
    search.loadDefinitions(text("definitions.txt"), map);
  }, 120_000);

  it("carries the vocabulary the resolver branches on", () => {
    expect(map).toContain("CATS\tCAT\tNom commun\t\tplural\t\t\t");
    // one line per reading: the noun plural and the verb form of `house` both
    expect(map).toContain("HOUSES\tHOUSE\tNom commun\t\tplural");
    expect(map).toContain("HOUSES\tHOUSE\tVerbe\t\tsingular\tindicative\tpresent\tthirdPerson");
  });

  it("shows a dictionary word its own crossword clues", () => {
    const [result] = search.getDefinitions(["HOUSE"]);
    expect(result.title).toBe("HOUSE");
    // a published clue, not a gloss: this is the xd corpus, shown as written
    expect(result.text).toMatch(/DWELLING|HOME|RESIDENCE|BUILDING/i);
    expect(result.note).toBeUndefined();
  });

  it("shows an inflected form its own clues, since the corpus clues every answer", () => {
    // A crossword corpus clues `HOUSES` itself, so its own entry comes first and
    // the lemma block is an *extra* — this is why English needs no re-inflection.
    const [own] = search.getDefinitions(["HOUSES"]);
    expect(own.title).toBe("HOUSES");
    expect(own.note).toBeUndefined();
    expect(own.text.length).toBeGreaterThan(0);
  });

  it("still adds the lemma's clues under a note", () => {
    const withNote = search.getDefinitions(["HOUSES"]).find((r) => r.note);
    expect(withNote?.title).toBe("HOUSE");
    expect(withNote?.note).toBe("plural of HOUSE");
    expect(withNote?.text.length).toBeGreaterThan(0);
  });

  it("notes a verb form's tense", () => {
    const withNote = search.getDefinitions(["WALKED"]).find((r) => r.note);
    expect(withNote?.title).toBe("WALK");
    expect(withNote?.note).toBe("past tense of WALK");
  });
});