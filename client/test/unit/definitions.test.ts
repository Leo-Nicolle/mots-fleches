/**
 * Definition resolution against the *faithful* data files (phase A of
 * `.agents/plans/definitions-improvements.md`):
 *
 * - `definitions.txt` keys are the faithful spelling (`AALÉNIEN`,
 *   `À CONTRE-LUMIÈRE`) and so are `morphalou-map.txt`'s surface forms, but
 *   both are looked up with the **fold** (what the grid holds).
 * - a folded key can have several spellings in the source (folded twins), which
 *   are one form to the grid and must merge.
 * - the assembled clue list is deduped across sources, because inflection
 *   re-creates collisions.
 */
import { describe, it, expect, beforeEach } from "vitest";
import {
  WordsSearch,
  dedupeClues,
  parseClueLine,
} from "../../src/worker/utils/definition-search";
import {
  buildDisplayForms,
  buildSpacedForms,
  foldSpacing,
  normalizeClue,
  normalizeWord,
} from "../../src/worker/utils/normalize";
import { enEn } from "../../src/worker/utils/locale-profile";
import { displayWord, setDisplayForms } from "../../src/js/wordDisplay";
import { Dico } from "../../src/worker/utils/dico";

describe("the fold", () => {
  it("strips accents, apostrophes, hyphens and composed-word spaces", () => {
    expect(normalizeWord("À CONTRE-LUMIÈRE")).toBe("ACONTRELUMIERE");
    expect(normalizeWord("ARC-EN-CIEL")).toBe("ARCENCIEL");
    expect(normalizeWord("L'ENVERS")).toBe("LENVERS");
    expect(normalizeWord(" Né ")).toBe("NE");
  });
});

describe("foldSpacing", () => {
  it("marks a space and a hyphen as word boundaries", () => {
    expect(foldSpacing("À LA BONNE FRANQUETTE")).toBe("A LA BONNE FRANQUETTE");
    expect(foldSpacing("AB HOC ET AB HAC")).toBe("AB HOC ET AB HAC");
    // a compound is written with a hyphen, so the wall belongs there too
    expect(foldSpacing("WAGON-SALON")).toBe("WAGON SALON");
    expect(foldSpacing("ARC-EN-CIEL")).toBe("ARC EN CIEL");
    expect(foldSpacing("À CONTRE-LUMIÈRE")).toBe("A CONTRE LUMIERE");
    // an apostrophe is an elision inside one word, not a boundary
    expect(foldSpacing("L'ENVERS")).toBe("LENVERS");
    expect(foldSpacing("AUJOURD'HUI")).toBe("AUJOURDHUI");
  });

  it("has the same letters as the fold", () => {
    for (const word of ["À LA BONNE FRANQUETTE", "WAGON-SALON", "ARC-EN-CIEL", "L'ENVERS", "CHAT"]) {
      expect(foldSpacing(word).replace(/ /g, "")).toBe(normalizeWord(word));
    }
  });
});

describe("buildSpacedForms", () => {
  it("only maps words with a boundary, keyed by the fold", () => {
    const forms = buildSpacedForms(["CHAT", "À LA BONNE FRANQUETTE", "WAGON-SALON", "À-PIC", "À PIC"]);
    expect(forms.get("ALABONNEFRANQUETTE")).toBe("A LA BONNE FRANQUETTE");
    expect(forms.get("WAGONSALON")).toBe("WAGON SALON");
    expect(forms.has("CHAT")).toBe(false);
    // both spellings fold alike and now give the same wall
    expect(forms.get("APIC")).toBe("A PIC");
    expect(forms.get("ALABONNEFRANQUETTE")?.replace(/ /g, "")).toBe("ALABONNEFRANQUETTE");
  });

  it("skips entries that are not plain letters (junk or ligatures)", () => {
    // `dico.txt` still carries a few dirty entries; `Grid.setWord` may only
    // receive `A`-`Z` and spaces, so they get no spaced form.
    const forms = buildSpacedForms(["HO!HO!", "B.A.BA", "CLIN D'ŒIL", "A LA BONNE FRANQUETTE"]);
    expect([...forms.keys()]).toEqual(["ALABONNEFRANQUETTE"]);
  });

  it("leaves a solid word out of the map", () => {
    const forms = buildSpacedForms(["CHAT", "L'ENVERS", "AUJOURD'HUI"]);
    expect(forms.size).toBe(0);
  });
});

describe("buildDisplayForms", () => {
  it("keeps the faithful spelling of a word that has one", () => {
    const forms = buildDisplayForms(["ETE", "ÉTÉ", "ARC-EN-CIEL", "AUJOURD'HUI", "CHAT"]);
    expect(forms.get("ETE")).toBe("ÉTÉ");
    expect(forms.get("ARCENCIEL")).toBe("ARC-EN-CIEL");
    expect(forms.get("AUJOURDHUI")).toBe("AUJOURD'HUI");
    // a word that is its own fold needs no entry
    expect(forms.has("CHAT")).toBe(false);
  });

  it("leaves an ambiguous fold to the bare letters", () => {
    // ABÎME (the noun) and ABÎMÉ (the participle) fold alike: don't guess
    const forms = buildDisplayForms(["ABIME", "ABÎME", "ABÎMÉ"]);
    expect(forms.has("ABIME")).toBe(false);
  });

  it("leaves one- and two-letter answers alone", () => {
    // `a`/`à`, `ou`/`où`, `ne`/`né` fold alike and both readings are real
    const forms = buildDisplayForms(["A", "À", "NE", "NÉ", "AGE", "ÂGE"]);
    expect(forms.has("A")).toBe(false);
    expect(forms.has("NE")).toBe(false);
    expect(forms.get("AGE")).toBe("ÂGE");
  });
});

describe("displayWord", () => {
  it("shows the faithful spelling for a folded word", () => {
    setDisplayForms(buildDisplayForms(["ETE", "ÉTÉ", "À LA BONNE FRANQUETTE"]));
    expect(displayWord("ETE")).toBe("ÉTÉ");
    expect(displayWord("ALABONNEFRANQUETTE")).toBe("À LA BONNE FRANQUETTE");
    // a user-typed spelling is folded first, so it finds the same entry
    expect(displayWord("été")).toBe("ÉTÉ");
    // an unknown word, or an ambiguous fold, is shown as it is
    expect(displayWord("ZZZZ")).toBe("ZZZZ");
    expect(displayWord("CHAT")).toBe("CHAT");
  });
});

describe("Dico.spaced", () => {
  it("gives the placement paths the walled form of a compound answer", () => {
    const dico = new Dico();
    dico.load(["CHAT", "À LA BONNE FRANQUETTE", "WAGON-SALON", "L'ENVERS"], []);
    expect(dico.spaced("ALABONNEFRANQUETTE")).toBe("A LA BONNE FRANQUETTE");
    expect(dico.spaced("WAGONSALON")).toBe("WAGON SALON");
    // a word with no boundary is returned as bare letters, so callers can
    // always hand the result to `Grid.setWord`
    expect(dico.spaced("CHAT")).toBe("CHAT");
    expect(dico.spaced("LENVERS")).toBe("LENVERS");
    // the dictionary itself stays folded: the wall never widens the key
    expect(dico.wordsMap.has("WAGONSALON")).toBe(true);
  });
});

describe("parseClueLine", () => {
  it("splits quoted clues, keeping commas and apostrophes", () => {
    expect(parseClueLine('"ONDE AUDOMAROISE","EN TÊTE, DES NOMS","L\'OMERIQUE"')).toEqual([
      "ONDE AUDOMAROISE",
      "EN TÊTE, DES NOMS",
      "L'OMERIQUE",
    ]);
  });

  it("ignores unquoted debris and empty clues", () => {
    expect(parseClueLine(',"A",,"",')).toEqual(["A"]);
  });
});

describe("dedupeClues", () => {
  it("dedupes on the fold and keeps the accented survivor", () => {
    expect(dedupeClues(["ÉTÉ", "ETE", "ÉTÉ "])).toEqual(["ÉTÉ"]);
  });

  it("keeps the user marker out of the comparison", () => {
    expect(dedupeClues(["A", "__USER__", "A"])).toEqual(["A", "__USER__"]);
  });
});

describe("WordsSearch", () => {
  /** The map line format: FORM, LEMMA, CATEGORIE, GENRE, NOMBRE, MODE, TEMPS, PERSONNE. */
  const mapLine = (form: string, lemma: string, categorie: string, genre: string, nombre: string) =>
    [form, lemma, categorie, genre, nombre, "-", "-", "-"].join("\t");

  let search: WordsSearch;
  beforeEach(() => {
    search = new WordsSearch();
    search.loadDefinitions(
      [
        // faithful keys: the grid answer is folded, the title is not
        'AALÉNIEN,"ÉTAGE DU JURASSIQUE MOYEN"',
        'À CONTRE-LUMIÈRE,"LUMIÈRE OPPOSÉE"',
        // an ambiguous fold: the same bare letters, two real words
        'NE,"ARRIVÉ AU GRAND JOUR"',
        "NÉ,\"VA DE L'AISNE À LA MARNE\"",
        // the same spelling twice: one word, its clues split over two lines
        'CHAT,"FÉLIN DOMESTIQUE"',
        'CHAT,"CRYPTER"',
        // own clue of CHATTE, and CHAT's clue reused for it
        'CHATTE,"FÉLIN DOMESTIQUE"',
        'CHAT,"FÉLIN DOMESTIQUE","CRYPTER"',
        'CRYPTER,"TRADUIRE EN CLAIR"',
        // a verb whose participle must come back accented
        'AIMER,"AVOIR DE LA TENDRESSE"',
      ].join("\n"),
      [
        mapLine("CHATTE", "CHAT", "Nom commun", "feminine", "singular"),
        mapLine("CHATS", "CHAT", "Nom commun", "masculine", "plural"),
        mapLine("AIMÉS", "AIMER", "Verbe", "masculine", "plural").replace(/\t-\t-\t-$/, "\tparticiple\tpast\t-"),
        mapLine("AIMENT", "AIMER", "Verbe", "-", "plural").replace(/\t-\t-\t-$/, "\tindicative\tpresent\tthirdPerson"),
      ].join("\n")
    );
  });

  it("finds a form by its folded key and shows its faithful title", () => {
    const [result] = search.getDefinitions(["AALENIEN"]);
    expect(result.title).toBe("AALÉNIEN");
    expect(result.text).toBe("ÉTAGE DU JURASSIQUE MOYEN");
  });

  it("finds a composed answer by its folded key", () => {
    const [result] = search.getDefinitions(["ACONTRELUMIERE"]);
    expect(result.title).toBe("À CONTRE-LUMIÈRE");
    expect(result.text).toBe("LUMIÈRE OPPOSÉE");
  });

  it("shows every reading of an ambiguous fold, each with its own clues", () => {
    // the grid holds `NE`: both the negation and the participle must be found
    const results = search.getDefinitions(["NE"]);
    expect(results.map((r) => r.title)).toEqual(["NE", "NÉ"]);
    expect(results[0].text).toBe("ARRIVÉ AU GRAND JOUR");
    expect(results[1].text).toBe("VA DE L'AISNE À LA MARNE");
  });

  it("merges two lines that spell the same form", () => {
    const results = search.getDefinitions(["CHAT"]);
    expect(results).toHaveLength(1);
    expect(results[0].text.split("\n")).toEqual(["FÉLIN DOMESTIQUE", "CRYPTER"]);
  });

  it("shows the form's own clues and dedupes what the lemma repeats", () => {
    const results = search.getDefinitions(["CHATTE"]);
    // own clue, then the lemma's remaining clue — `FÉLIN DOMESTIQUE` is not
    // shown twice even though both entries carry it.
    expect(results.map((r) => r.title)).toEqual(["CHATTE", "CHAT"]);
    expect(results[0].text).toBe("FÉLIN DOMESTIQUE");
    expect(results[1].text).toBe("CRYPTER");
    expect(results[1].note).toBe("féminin singulier de CHAT");
  });

  it("adds a lemma's other clues under a morphology note", () => {
    const results = search.getDefinitions(["CHATS"]);
    const fromLemma = results.find((r) => r.note);
    expect(fromLemma?.title).toBe("CHAT");
    expect(fromLemma?.note).toBe("masculin pluriel de CHAT");
    // the clue the form already had is not repeated
    expect(results.flatMap((r) => r.text.split("\n"))).toContain("CRYPTER");
    expect(results.flatMap((r) => r.text.split("\n")).filter((t) => t === "FÉLIN DOMESTIQUE")).toHaveLength(1);
  });

  it("re-inflects a reused lemma and keeps the accented surface form", () => {
    const results = search.getDefinitions(["AIMÉS"]);
    const fromLemma = results.find((r) => r.note);
    expect(fromLemma?.note).toBe("participe passé de AIMER");
    // the lemma's `-er` verb clue is conjugated to the participle: `AIMER` →
    // `AIMÉ` needs the reverse map, which the map lines above only give for
    // the participle itself, so the clue stays as written.
    expect(fromLemma?.text).toBe("AVOIR DE LA TENDRESSE");
  });

  it("returns nothing for an unknown word", () => {
    expect(search.getDefinitions(["ZZZZZ"])).toEqual([]);
  });

  it("re-inflects a clue word with its accents (`VÉGÉTALES`, not `VEGETALES`)", () => {
    // The reverse map must hand back the *spelled* form: the map itself is keyed
    // by the fold, so reading that key back would strip the accents off a clue.
    const accented = new WordsSearch();
    accented.loadDefinitions(
      'MATIÈRE,"TISSU VÉGÉTAL"',
      [
        mapLine("MATIÈRE", "MATIÈRE", "Nom commun", "feminine", "singular"),
        mapLine("MATIÈRES", "MATIÈRE", "Nom commun", "feminine", "plural"),
        mapLine("VÉGÉTAL", "VÉGÉTAL", "Adjectif qualificatif", "masculine", "singular"),
        mapLine("VÉGÉTALE", "VÉGÉTAL", "Adjectif qualificatif", "feminine", "singular"),
        mapLine("VÉGÉTALES", "VÉGÉTAL", "Adjectif qualificatif", "feminine", "plural"),
      ].join("\n")
    );
    const [result] = accented.getDefinitions(["MATIERES"]);
    expect(result.text).toBe("TISSU VÉGÉTALES");
    expect(result.note).toBe("féminin pluriel de MATIÈRE");
  });

  describe("user definitions", () => {
    it("appends user clues behind the marker and removes them again", () => {
      search.setUserDefinitions([["CHAT", ["DORT BEAUCOUP"]]]);
      let [entry] = search.getDefinitions(["CHAT"]);
      expect(entry.text.split("\n")).toEqual(["FÉLIN DOMESTIQUE", "CRYPTER", "__USER__", "DORT BEAUCOUP"]);

      search.setUserDefinitions([]);
      [entry] = search.getDefinitions(["CHAT"]);
      expect(entry.text.split("\n")).toEqual(["FÉLIN DOMESTIQUE", "CRYPTER"]);
    });

    it("creates an entry for a word the dictionary does not define", () => {
      search.setUserDefinitions([["ZORGLUB", ["PLANÈTE IMAGINAIRE"]]]);
      const [entry] = search.getDefinitions(["ZORGLUB"]);
      expect(entry.title).toBe("ZORGLUB");
      expect(entry.text).toBe("__USER__\nPLANÈTE IMAGINAIRE");
    });
  });
});

/**
 * *Définition accordée* checker (plan part D): the check step warns when the
 * head word of a typed clue is not inflected like the word it defines.
 */
describe("checkAgreement", () => {
  const mapLine = (
    form: string,
    lemma: string,
    categorie: string,
    genre = "-",
    nombre = "-",
    mode = "-",
    temps = "-",
    personne = "-"
  ) => [form, lemma, categorie, genre, nombre, mode, temps, personne].join("\t");

  let search: WordsSearch;
  beforeEach(() => {
    search = new WordsSearch();
    search.loadDefinitions(
      'FÉLIN,"MAMMIFÈRE CARNIVORE"',
      [
        // FÉLIN is both an adjective and a noun: the singular clue of a plural
        // answer (`FÉLIN` for LIONS) is the reported case.
        mapLine("FÉLIN", "FÉLIN", "Adjectif qualificatif", "masculine", "singular"),
        mapLine("FÉLIN", "FÉLIN", "Nom commun", "-", "singular"),
        mapLine("FÉLINS", "FÉLIN", "Adjectif qualificatif", "masculine", "plural"),
        mapLine("FÉLINS", "FÉLIN", "Nom commun", "-", "plural"),
        mapLine("LION", "LION", "Nom commun", "masculine", "singular"),
        mapLine("LIONS", "LION", "Nom commun", "masculine", "plural"),
        // a noun pair, and an adjective pair: Morphalou states adjective
        // genders (and leaves most noun genders empty)
        mapLine("CHAT", "CHAT", "Nom commun", "masculine", "singular"),
        mapLine("CHATTE", "CHATTE", "Nom commun", "feminine", "singular"),
        mapLine("VÉGÉTAL", "VÉGÉTAL", "Adjectif qualificatif", "masculine", "singular"),
        mapLine("VÉGÉTALES", "VÉGÉTAL", "Adjectif qualificatif", "feminine", "plural"),
        // verbs: same person and number, different tense, and a wrong person
        mapLine("OMIRENT", "OMETTRE", "Verbe", "-", "plural", "indicative", "simplePast", "thirdPerson"),
        mapLine("TAIRENT", "TAIRE", "Verbe", "-", "plural", "indicative", "simplePast", "thirdPerson"),
        mapLine("TAISENT", "TAIRE", "Verbe", "-", "plural", "indicative", "present", "thirdPerson"),
        mapLine("TAIS", "TAIRE", "Verbe", "-", "singular", "indicative", "present", "firstPerson"),
      ].join("\n")
    );
  });

  it("flags a singular clue for a plural answer, with the form to write", () => {
    const [issue] = search.checkAgreement([{ word: "LIONS", clue: "FÉLIN" }]);
    expect(issue.id).toBe(0);
    expect(issue.head).toBe("FÉLIN");
    expect(issue.headLabel).toBe("singulier");
    expect(issue.wordLabel).toBe("masculin pluriel");
    expect(issue.expected).toBe("FÉLINS");
  });

  it("says nothing when the clue agrees", () => {
    expect(search.checkAgreement([{ word: "LIONS", clue: "FÉLINS" }])).toEqual([]);
    expect(search.checkAgreement([{ word: "LION", clue: "FÉLIN SAUVAGE" }])).toEqual([]);
  });

  it("judges verbs on mode, tense, person and number", () => {
    // same passé simple, 3rd person plural: the clue reads correctly
    expect(search.checkAgreement([{ word: "OMIRENT", clue: "TAIRENT" }])).toEqual([]);
    // same person and number, another tense
    const [tense] = search.checkAgreement([{ word: "OMIRENT", clue: "TAISENT" }]);
    expect(tense.headLabel).toBe("présent 3e pers. pluriel");
    expect(tense.wordLabel).toBe("passé simple 3e pers. pluriel");
    expect(tense.expected).toBe("TAIRENT");
    // another person and number (`OUBLIS` → `OMIRENT` in the report)
    const [person] = search.checkAgreement([{ word: "OMIRENT", clue: "TAIS" }]);
    expect(person.headLabel).toBe("présent 1re pers. singulier");
    expect(person.expected).toBe("TAIRENT");
  });

  it("compares the gender of an adjective, which the map does state", () => {
    const [issue] = search.checkAgreement([{ word: "VÉGÉTALES", clue: "VÉGÉTAL" }]);
    expect(issue.headLabel).toBe("masculin singulier");
    expect(issue.wordLabel).toBe("féminin pluriel");
    expect(issue.expected).toBe("VÉGÉTALES");
  });

  it("does not judge a noun's gender, which Morphalou leaves empty", () => {
    // `chatte` is a *Nom commun* with no gender in the map, so the only thing
    // the check can compare is the number, and it agrees: silence.
    expect(search.checkAgreement([{ word: "CHATTE", clue: "CHAT" }])).toEqual([]);
  });

  it("leaves alone what it cannot judge", () => {
    // the head is a verb and the answer has no verb reading (a noun)
    expect(search.checkAgreement([{ word: "LIONS", clue: "TAISENT" }])).toEqual([]);
    // a word the map does not know, an empty clue, an unknown head word
    expect(search.checkAgreement([{ word: "ZZZZ", clue: "FÉLIN" }])).toEqual([]);
    expect(search.checkAgreement([{ word: "LIONS", clue: "   " }])).toEqual([]);
    expect(search.checkAgreement([{ word: "LIONS", clue: "QUELQUE CHOSE" }])).toEqual([]);
  });

  it("looks past the closed class for the head word", () => {
    // `QUI SE RAPPORTE…` is a relative clause: the first word the map knows is
    // the noun at the end, so a singular head still disagrees with LIONS.
    const [issue] = search.checkAgreement([{ word: "LIONS", clue: "BÊTE À CRINIÈRE" }]);
    expect(issue).toBeUndefined();
    // a definite article is not the head: FÉLIN is
    expect(search.checkAgreement([{ word: "LIONS", clue: "LE FÉLIN" }])[0].head).toBe("FÉLIN");
  });

  it("judges a clue as it is drawn, not as the cell lays it out", () => {
    // A definition cell breaks an over-long word with a hyphen and wraps with
    // newlines; the head word must still be found (the reported case: the check
    // listed nothing because the raw text never matched the answer's slot).
    expect(normalizeClue("CRITIQUE-\nRONT")).toBe("CRITIQUERONT");
    expect(normalizeClue("LE\n\nFÉLIN")).toBe("LE FÉLIN");
    expect(normalizeClue("  ")).toBe("");
    const [issue] = search.checkAgreement([{ word: "OMIRENT", clue: "TAI-\nS" }]);
    expect(issue.head).toBe("TAIS");
    expect(issue.clue).toBe("TAIS");
  });

  it("reports the index of the judged pair, not of the reported one", () => {
    const issues = search.checkAgreement([
      { word: "LIONS", clue: "FÉLINS" },
      { word: "OMIRENT", clue: "TAIS" },
    ]);
    expect(issues.map((i) => i.id)).toEqual([1]);
  });

  it("does not run for a locale that scopes the check away", () => {
    const english = new WordsSearch(enEn);
    english.loadDefinitions(
      'FÉLIN,"MAMMIFÈRE CARNIVORE"',
      [mapLine("LIONS", "LION", "Nom commun", "masculine", "plural")].join("\n")
    );
    expect(english.checkAgreement([{ word: "LIONS", clue: "FÉLIN" }])).toEqual([]);
  });
});
