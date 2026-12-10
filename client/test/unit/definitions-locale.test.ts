/**
 * End-to-end check of the **shipped** locale data (phase A): the real
 * `client/public/fr-fr.zip` must load, resolve a grid answer through the fold,
 * show faithful accents and reuse a lemma's clues.
 *
 * The zip is git-ignored (it is rebuilt by `scripts/build-definitions.mjs`), so
 * the suite skips when it is not there — a checkout without the data still runs
 * the unit tests above.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { unzipSync } from "fflate";
import { WordsSearch } from "../../src/worker/utils/definition-search";
import { buildDisplayForms, buildSpacedForms } from "../../src/worker/utils/normalize";
import { displayWord, setDisplayForms } from "../../src/js/wordDisplay";

const zipPath = path.resolve(__dirname, "../../public/fr-fr.zip");
const available = existsSync(zipPath);

describe.skipIf(!available)("shipped fr-fr definitions", () => {
  let search: WordsSearch;
  const read = (name: string) =>
    new TextDecoder().decode(unzipSync(readFileSync(zipPath))[name]).trim();

  beforeAll(() => {
    const files = unzipSync(readFileSync(zipPath));
    search = new WordsSearch();
    search.loadDefinitions(
      new TextDecoder().decode(files["definitions.txt"]).trim(),
      new TextDecoder().decode(files["morphalou-map.txt"]).trim()
    );
  }, 120_000);

  /** All clue lines of every result for `word`. */
  const cluesOf = (word: string) =>
    search.getDefinitions([word]).flatMap((r) => r.text.split("\n").filter((l) => l && l !== "__USER__"));

  it("keys the definitions file with the faithful spelling", () => {
    expect(read("definitions.txt")).toContain('AALÉNIEN,"ÉTAGE DU JURASSIQUE MOYEN"');
  });

  it("resolves a bare grid answer to the accented form", () => {
    const [result] = search.getDefinitions(["AALENIEN"]);
    expect(result.title).toBe("AALÉNIEN");
  });

  it("re-accents clue text (matière, été)", () => {
    const clues = cluesOf("ABACA");
    expect(clues).toContain("MATIÈRE TEXTILE VÉGÉTALE");
    expect(search.getDefinitions(["ETE"])[0].title).toBe("ÉTÉ");
  });

  it("keeps a composed answer's spaces in the title, folded key for lookup", () => {
    // `À POSTERIORI` folds to `APOSTERIORI`: the space is a word wall, not a
    // letter, and only the fold is what the grid holds.
    const [result] = search.getDefinitions(["APOSTERIORI"]);
    expect(result.title).toBe("À POSTERIORI");
  });

  it("inflects a lemma's clue to the form, with accented surface forms", () => {
    // CHATS → CHAT's clues, re-inflected to masculine plural; the map's surface
    // forms are faithful, so a plural participle comes back accented.
    const results = search.getDefinitions(["CHATS"]);
    expect(results.some((r) => r.note?.includes("pluriel"))).toBe(true);
  });

  it("builds the display map the suggestion lists render from", () => {
    const forms = buildDisplayForms(read("dico.txt").split(","));
    setDisplayForms(forms);
    // a suggestion shows the word as it is written, the slot keeps the fold
    expect(displayWord("ETE")).toBe("ÉTÉ");
    expect(displayWord("ALABONNEFRANQUETTE")).toBe("À LA BONNE FRANQUETTE");
    expect(displayWord("ARCENCIEL")).toBe("ARC-EN-CIEL");
    // 30k+ entry map, a few MB: cheap enough to build once per locale load
    expect(forms.size).toBeGreaterThan(20_000);
    // ambiguous folds (`ÂGE`/`AGÉ`) and 1-2 letter answers stay bare
    expect(displayWord("A")).toBe("A");
    expect(displayWord("CHAT")).toBe("CHAT");
  });

  it("looks up every reading of an ambiguous fold", () => {
    // The grid only holds `NE`: the negation, the participle and (through the
    // lemma fallback) *naître* must all be found, not just one of them.
    const results = search.getDefinitions(["NE"]);
    const titles = results.map((r) => r.title);
    expect(titles).toContain("NE");
    expect(titles).toContain("NÉ");
    expect(results.some((r) => r.note?.includes("NAÎTRE") || r.note?.includes("NAITRE"))).toBe(true);
    // and a four-spelling fold shows all four, each with its own clues
    const cote = search.getDefinitions(["COTE"]).map((r) => r.title);
    expect(cote).toEqual(expect.arrayContaining(["COTE", "COTÉ", "CÔTE", "CÔTÉ"]));
  });

  it("walls a compound answer whether it is written with a space or a hyphen", () => {
    const forms = buildSpacedForms(read("dico.txt").split(","));
    // the reported case: a hyphenated compound must not land solid
    expect(forms.get("WAGONSALON")).toBe("WAGON SALON");
    expect(forms.get("ARCENCIEL")).toBe("ARC EN CIEL");
    expect(forms.get("ALABONNEFRANQUETTE")).toBe("A LA BONNE FRANQUETTE");
    // an apostrophe stays inside the word
    expect(forms.has("LENVERS")).toBe(false);
  });

  it("never shows the same clue twice for one word", () => {
    for (const word of ["CHATS", "MAISONS", "CHATTE", "ABACA"]) {
      const clues = cluesOf(word);
      expect(new Set(clues).size).toBe(clues.length);
    }
  });

  describe("définition accordée check", () => {
    it("flags a clue whose head word does not agree, with the form to write", () => {
      const [issue] = search.checkAgreement([{ word: "LIONS", clue: "FÉLIN" }]);
      expect(issue.head).toBe("FÉLIN");
      expect(issue.headLabel).toBe("singulier");
      expect(issue.wordLabel).toBe("pluriel");
      expect(issue.expected).toBe("FÉLINS");
      // the agreed clue is not a warning
      expect(search.checkAgreement([{ word: "LIONS", clue: "FÉLINS" }])).toEqual([]);
    });

    it("flags an adjective in the wrong gender and number", () => {
      // Morphalou states adjective genders, so `VÉGÉTAL` stands out against the
      // feminine plural it should be.
      const [issue] = search.checkAgreement([{ word: "VÉGÉTALES", clue: "VÉGÉTAL" }]);
      expect(issue.headLabel).toBe("masculin singulier");
      expect(issue.wordLabel).toBe("féminin pluriel");
      expect(issue.expected).toBe("VÉGÉTALES");
    });

    it("judges a verb clue on its tense, person and number", () => {
      // OMIRENT is *omettre* at the passé simple, 3rd person plural: a present
      // tense clue is not agreed, a passé simple one is.
      const [issue] = search.checkAgreement([{ word: "OMIRENT", clue: "OUBLIENT" }]);
      expect(issue.headLabel).toBe("présent 3e pers. pluriel");
      expect(issue.expected).toBe("OUBLIÈRENT");
      expect(search.checkAgreement([{ word: "OMIRENT", clue: "OUBLIÈRENT" }])).toEqual([]);
    });

    it("stays quiet where the map cannot judge the pair", () => {
      // a word outside the morphology map, and a clue with no known head
      expect(search.checkAgreement([{ word: "ABACA", clue: "FÉLIN" }])).toEqual([]);
      expect(search.checkAgreement([{ word: "LIONS", clue: "ZZZZ" }])).toEqual([]);
      // a verb answer with a noun clue: no shared family, so no verdict
      expect(search.checkAgreement([{ word: "OMIRENT", clue: "CHAT" }])).toEqual([]);
      // a noun's gender is not compared: Morphalou leaves the *Nom commun*
      // gender empty, so `chatte` and `chat` agree as far as the check knows
      expect(search.checkAgreement([{ word: "CHATTE", clue: "CHAT" }])).toEqual([]);
    });
  });
});
