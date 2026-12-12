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
    expect(enEn.inflect).toBe(true);
    expect(enEn.tagger?.model).toBe("/en-upos.bin");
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

describe("Spanish agreement", () => {
  const noun = (form: string, lemma: string, genre: string, nombre: string) =>
    mapLine(form, lemma, "Nom commun", genre, nombre);
  const adj = (form: string, lemma: string, genre: string, nombre: string) =>
    mapLine(form, lemma, "Adjectif qualificatif", genre, nombre);
  const finite = (form: string, lemma: string, nombre: string, temps: string, personne: string) =>
    mapLine(form, lemma, "Verbe", "", nombre, "indicative", temps, personne);
  const infinitive = (form: string) => mapLine(form, form, "Verbe", "", "", "infinitive");

  const morphoMap = [
    noun("CASA", "CASA", "feminine", "singular"),
    noun("CASAS", "CASA", "feminine", "plural"),
    finite("CASAS", "CASAR", "singular", "present", "secondPerson"),
    infinitive("CASAR"),
    noun("EDIFICIO", "EDIFICIO", "masculine", "singular"),
    noun("EDIFICIOS", "EDIFICIO", "masculine", "plural"),
    adj("ALTO", "ALTO", "masculine", "singular"),
    adj("ALTOS", "ALTO", "masculine", "plural"),
    adj("ALTA", "ALTO", "feminine", "singular"),
    adj("ALTAS", "ALTO", "feminine", "plural"),
    noun("GATO", "GATO", "masculine", "singular"),
    noun("GATA", "GATO", "feminine", "singular"),
    noun("FELINO", "FELINO", "masculine", "singular"),
    noun("FELINA", "FELINO", "feminine", "singular"),
    noun("MÉDICO", "MÉDICO", "masculine", "singular"),
    noun("MÉDICAS", "MÉDICO", "feminine", "plural"),
    noun("MÉDICOS", "MÉDICO", "masculine", "plural"),
    noun("DOCTORES", "DOCTOR", "masculine", "plural"),
    noun("DOCTORA", "DOCTOR", "feminine", "singular"),
    infinitive("UNIR"),
    finite("UNO", "UNIR", "singular", "present", "firstPerson"),
    finite("UNES", "UNIR", "singular", "present", "secondPerson"),
    finite("UNÍS", "UNIR", "plural", "present", "secondPerson"),
    infinitive("JUNTAR"),
    finite("JUNTAS", "JUNTAR", "singular", "present", "secondPerson"),
    infinitive("TAPAR"),
    finite("TAPO", "TAPAR", "singular", "present", "firstPerson"),
    finite("TAPÓ", "TAPAR", "singular", "past", "thirdPerson"),
    mapLine("TAPO", "TAPARSE", ""),
    infinitive("CUBRIR"),
    finite("CUBRO", "CUBRIR", "singular", "present", "firstPerson"),
    finite("CUBRE", "CUBRIR", "singular", "present", "thirdPerson"),
    finite("CUBRIÓ", "CUBRIR", "singular", "past", "thirdPerson"),
  ].join("\n");

  const TAGS: Record<string, string> = {
    un: "DET", edificio: "NOUN", alto: "ADJ", o: "CCONJ", que: "SCONJ", no: "ADV", se: "PRON",
    cubre: "VERB", cubro: "VERB", "cubrió": "VERB", unir: "VERB", juntar: "VERB", uno: "VERB",
  };
  const load = (definitions = "") => {
    const search = new WordsSearch(esEs);
    search.loadDefinitions(definitions, morphoMap);
    search.setTagger((tokens) => tokens.map((t) => TAGS[t] ?? "NOUN"));
    return search;
  };
  const check = (word: string, clue: string) => load().checkAgreement([{ word, clue }])[0];

  describe("suggested clues", () => {
    it("agrees a clue with its own noun, not with the answer's gender", () => {
      const [house] = load('CASA,"UN EDIFICIO ALTO"').getDefinitions(["CASAS"]);
      expect(house.text).toBe("UNOS EDIFICIOS ALTOS");
    });

    it("conjugates every infinitive of a list, keeping its punctuation", () => {
      const [verb] = load('CASAR,"UNIR, JUNTAR O UNIR DOS COSAS"').getDefinitions(["CASAS"]);
      // CASAS is also a plural noun: the verb stays singular
      expect(verb.text).toBe("UNES, JUNTAS O UNES DOS COSAS");
    });

    it("answers both spellings of a fold, with the pronoun of a reflexive verb", () => {
      const texts = load('TAPAR,"CUBRIR","CUBRIRSE"').getDefinitions(["TAPO"]).map((r) => r.text);
      expect(texts).toEqual(["CUBRO\nME CUBRO", "CUBRIÓ\nSE CUBRIÓ"]);
    });

    it("conjugates a pronominal lemma the map only links", () => {
      const results = load('TAPARSE,"CUBRIRSE"').getDefinitions(["TAPO"]);
      expect(results[0].text).toBe("ME CUBRO");
      expect(results[0].note).toBe("presente 1.ª pers. de TAPARSE");
    });
  });

  describe("check", () => {
    it("flags a clue in the wrong number and leaves a noun its gender", () => {
      const issue = check("CASAS", "EDIFICIO");
      expect(issue.expected).toBe("EDIFICIOS");
      expect(issue.headLabel).toBe("singular");
      expect(check("CASA", "EDIFICIO")).toBeUndefined();
      expect(check("DOCTORES", "MÉDICO").expected).toBe("MÉDICOS");
    });

    it("compares the gender of two nouns that have both", () => {
      expect(check("GATA", "FELINO").expected).toBe("FELINA");
      expect(check("GATA", "FELINA")).toBeUndefined();
      expect(check("CASA", "FELINO")).toBeUndefined();
    });

    it("offers no rewrite when the form that agrees does not exist", () => {
      const issue = check("DOCTORA", "MÉDICOS");
      expect(issue).toBeDefined();
      expect(issue.expected).toBeUndefined();
    });

    it("reads the accent: CUBRIÓ is not CUBRO", () => {
      // TAPO is *tapo* and *tapó*: both clues are right
      expect(check("TAPO", "CUBRO")).toBeUndefined();
      expect(check("TAPO", "CUBRIÓ")).toBeUndefined();
      const issue = check("CASAS", "UNO");
      expect(issue.expected).toBe("UNES");
      expect(issue.headLabel).toBe("presente 1.ª pers. singular");
    });

    it("writes the pronoun with a reflexive infinitive, and never mixes two persons", () => {
      expect(check("CUBRO", "TAPARSE").expected).toBe("ME TAPO");
      const mixed = check("CUBRO", "SE CUBRE");
      expect(mixed.head).toBe("CUBRE");
      expect(mixed.expected).toBeUndefined();
    });

    it("looks for no head past a relative, or in a gloss about the word", () => {
      expect(check("CASAS", "QUE NO CUBRE")).toBeUndefined();
      expect(check("CASAS", "APELLIDO")).toBeUndefined();
    });
  });
});

describe("English resolution", () => {
  const noun = (lemma: string, plural = `${lemma}S`) => [
    mapLine(lemma, lemma, "Nom commun", "", "singular"),
    mapLine(plural, lemma, "Nom commun", "", "plural"),
  ];
  const verb = (base: string, third: string, past: string, participle: string, ing: string) => [
    mapLine(base, base, "Verbe", "", "", "indicative", "present"),
    mapLine(base, base, "Verbe", "", "", "infinitive"),
    mapLine(third, base, "Verbe", "", "singular", "indicative", "present", "thirdPerson"),
    mapLine(past, base, "Verbe", "", "", "indicative", "past"),
    mapLine(participle, base, "Verbe", "", "", "participle", "past"),
    mapLine(ing, base, "Verbe", "", "", "participle", "present"),
  ];
  const map = [
    ...noun("WALK"), ...verb("WALK", "WALKS", "WALKED", "WALKED", "WALKING"),
    ...noun("STROLL"), ...verb("STROLL", "STROLLS", "STROLLED", "STROLLED", "STROLLING"),
    ...verb("GO", "GOES", "WENT", "GONE", "GOING"),
    ...verb("LIE", "LIES", "LAY", "LAIN", "LYING"),
    ...noun("CAT"), ...noun("FELINE"), ...noun("LIAR"), ...noun("METEOR"), ...noun("TEAM"),
    ...noun("PERSON", "PEOPLE"), ...noun("FOOT", "FEET"), ...noun("WITCH", "WITCHES"),
    mapLine("INFORMATION", "INFORMATION", "Nom commun", "", "singular"),
  ].join("\n");
  const tags: Record<string, string> = {
    a: "DET", the: "DET", leisurely: "ADJ", small: "ADJ", stroll: "NOUN", cat: "NOUN", cats: "NOUN",
    feline: "NOUN", person: "NOUN", team: "NOUN", who: "PRON", lies: "VERB", lie: "VERB", people: "NOUN", felines: "NOUN", many: "ADJ", go: "VERB", on: "ADP",
    foot: "NOUN", for: "ADP", witch: "NOUN", and: "CCONJ", or: "CCONJ", about: "ADP", it: "PRON", goes: "VERB",
  };
  const load = (definitions: string) => {
    const search = new WordsSearch(enEn);
    search.setTagger((tokens) => tokens.map((t) => tags[t] ?? "X"));
    search.loadDefinitions(definitions, map);
    return search;
  };
  const suggested = (definitions: string, word: string) =>
    load(definitions).getDefinitions([word]).map(({ note, text }) => [note, ...text.split("\n")]);
  const check = (word: string, clue: string) => load("").checkAgreement([{ word, clue }])[0];

  it("puts the last noun of a clue in the plural, without its article", () => {
    const clues = 'CAT,"A SMALL FELINE","FELINE FOR A WITCH","PERSON WHO LIES","INFORMATION","__ BURGLAR"';
    expect(suggested(clues, "CATS")).toEqual([
      ["plural of CAT", "SMALL FELINES", "FELINES FOR A WITCH", "PEOPLE WHO LIE", "INFORMATION", "__ BURGLAR"],
    ]);
  });

  it("gives each reading of a form the clues that suit it", () => {
    const clues = 'WALK,"GO ON FOOT","LEISURELY STROLL"';
    expect(suggested(clues, "WALKS")).toEqual([
      ["plural of WALK", "LEISURELY STROLLS"],
      ["3rd person singular present tense of WALK", "GOES ON FOOT"],
    ]);
    // a clue that cannot be agreed comes last, as written
    expect(suggested('WALK,"LEISURELY STROLL","GO ON FOOT"', "WALKING")).toEqual([
      ["present participle of WALK", "GOING ON FOOT", "LEISURELY STROLL"],
    ]);
  });

  it("flags a verb in the wrong form, with the rewrite", () => {
    expect(check("WALKED", "Go on foot")).toMatchObject({
      head: "Go", headLabel: "infinitive", wordLabel: "past tense", expected: "WENT",
    });
    expect(check("WALKED", "WENT ON FOOT")).toBeUndefined();
    expect(check("WALK", "GOES ON FOOT")).toMatchObject({ expected: "GO" });
    expect(check("WALKS", "GOES ON FOOT")).toBeUndefined();
  });

  it("flags a singular for a plural, rewriting the article with it", () => {
    expect(check("CATS", "A SMALL FELINE")).toMatchObject({ head: "A SMALL FELINE", expected: "SMALL FELINES" });
    expect(check("CATS", "SMALL FELINES")).toBeUndefined();
  });

  it("flags a plural for a singular, unless the answer is not counted", () => {
    expect(check("CAT", "Felines")).toMatchObject({ headLabel: "plural", wordLabel: "singular", expected: "FELINE" });
    expect(check("CAT", "PEOPLE WHO LIE")).toMatchObject({ head: "PEOPLE WHO LIE", expected: "PERSON WHO LIES" });
    expect(check("CAT", "MANY FELINES")).toBeUndefined();
    expect(check("INFORMATION", "FELINES")).toBeUndefined();
  });

  it("stays quiet on clues that change the part of speech, groups and blanks", () => {
    expect(check("WALKED", "LEISURELY")).toBeUndefined();
    expect(check("WALKING", "STROLL")).toBeUndefined();
    expect(check("CATS", "TEAM")).toBeUndefined();
    expect(check("CATS", "INFORMATION")).toBeUndefined();
    expect(check("CATS", "SEE 30 DOWN")).toBeUndefined();
    expect(check("CATS", "__ AND DOGS")).toBeUndefined();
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

  it("keeps every reading the agreement check compares", () => {
    // a missing person or accent is a false alarm on a correct clue
    expect(map).toContain("HABLABA\tHABLAR\tVerbe\t\tsingular\tindicative\timperfect\tthirdPerson");
    expect(map).toContain("HABLÓ\tHABLAR\tVerbe\t\tsingular\tindicative\tpast\tthirdPerson");
    expect(map).toContain("HABLADAS\tHABLAR\tVerbe\tfeminine\tplural\tparticiple\tpast");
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
    // the lemma block is an *extra*.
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
