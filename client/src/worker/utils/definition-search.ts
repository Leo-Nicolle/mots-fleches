import { normalizeClue, normalizeWord } from "./normalize";
import { agreeEnglish, checkEnglish, type Lexicon } from "./english-clue";
import {
  agreeFunctionWord,
  frFr,
  functionWordKey,
  type LocaleProfile,
  type Meta,
} from "./locale-profile";

/**
 * Resolution of a word's clue list, with *définition accordée*.
 *
 * The data files (`client/public/{locale}.zip`) are **faithful**: `dico.txt`
 * carries the accents and the spaces of composed answers, `definitions.txt`
 * keys are the faithful spelling of a form (`AALÉNIEN`, `À CONTRE-LUMIÈRE`) and
 * the morphology map (`morpho-map.txt`, `morphalou-map.txt` in fr-fr) spells
 * its `FORM`/`LEMMA` columns the same way. The grid only ever holds bare
 * letters, so the **key** both files are looked up with is the fold
 * (`normalizeWord`): accents, apostrophes, hyphens and spaces dropped.
 * Everything shown to the player keeps its accents.
 *
 * A form's own clues come first (they are already in that form's inflection);
 * when a form has none, the clues of its lemmas are reused and re-inflected to
 * the form's morphology, under a note like `"féminin pluriel de CHATTE"`.
 *
 * The language-specific half — closed-class tables, the words that bound a
 * head noun phrase, the note wording, whether to re-inflect at all — comes from
 * a {@link LocaleProfile}; this class is the same for every locale.
 */

const userMarker = '__USER__';

/** One form's clues, keyed by the folded form. `title` keeps the accents. */
type DefinitionsEntry = {
  /** Faithful spelling (`AALÉNIEN`, `À CONTRE-LUMIÈRE`), for display. */
  title: string;
  /** Clue texts, faithful too; may contain the user marker (see `toText`). */
  clues: string[];
};

export type DefinitionResult = { title: string; text: string; note?: string };

/**
 * One clue whose head word is not inflected like the word it defines
 * (*définition accordée*): `FÉLIN` for LIONS, `IL OUBLIE` for OUBLIENT.
 *
 * Advisory only — the tradition is a style rule, so the check step warns and
 * never blocks the export.
 */
export type AgreementIssue = {
  /** Index of the pair in the request, so the caller finds its slot again. */
  id: number;
  /** The answer, as the caller asked for it (bare grid letters). */
  word: string;
  /** The clue as written, whitespace collapsed. */
  clue: string;
  /** The clue's head word, as written (`FÉLIN`). */
  head: string;
  /** That head word's morphology (`"masculin singulier"`). */
  headLabel: string;
  /** The answer's morphology (`"masculin pluriel"`). */
  wordLabel: string;
  /** The head word written to agree (`FÉLINS`), when the map can build it. */
  expected?: string;
};

/** A morphology field two readings can be compared on. */
type Feature = "mode" | "temps" | "personne" | "nombre" | "genre";

/** A group of readings that agree in the same way. */
type Family = { features: readonly Feature[]; match(meta: Meta): boolean };

/**
 * Nouns: the number, and the gender of a word that has both (`GATO`/`GATA`, see
 * `WordsSearch.alternates`). A thing's gender is its own: EDIFICIO is a fine
 * clue for CASA. Morphalou leaves most *Nom commun* genders empty, so in French
 * this is the number only.
 */
const NOUN: Family = {
  features: ["nombre", "genre"],
  match: (m) => m.categorie === "Nom commun" || m.categorie === "Nom propre",
};

/** Adjectives: all of them carry a gender, so the gender is compared too. */
const ADJECTIVE: Family = {
  features: ["nombre", "genre"],
  match: (m) => m.categorie === "Adjectif qualificatif",
};

/** Participles agree like adjectives, in their own tense. */
const PARTICIPLE: Family = {
  features: ["mode", "temps", "nombre", "genre"],
  match: (m) => m.categorie === "Verbe" && m.mode === "participle",
};

/** Finite verbs, and the infinitive a clue is written in. */
const FINITE: Family = {
  features: ["mode", "temps", "personne", "nombre"],
  match: (m) => m.categorie === "Verbe" && m.mode !== "participle" && m.mode !== "gerund",
};

/**
 * The families to judge a pair in, in the order they are tried. A pair is only
 * reported when **every** family both sides have a reading for conflicts: one
 * reading that makes the clue read correctly is enough to leave it alone (a
 * clue headed by *saillie*, which is both the noun and the participle of
 * *saillir*, is judged as whatever the tagger says it is here — and stays quiet
 * if either reading agrees).
 *
 * The order therefore decides which conflict gets reported, and the tagger
 * decides it: it says what the head word *is* in this clue.
 */
function familiesFor(tag: string | undefined): readonly Family[] {
  if (tag === "VERB" || tag === "AUX") return [FINITE, PARTICIPLE, NOUN, ADJECTIVE];
  if (tag === "ADJ") return [ADJECTIVE, NOUN, FINITE, PARTICIPLE];
  if (tag === "NOUN" || tag === "PROPN") return [NOUN, ADJECTIVE, FINITE, PARTICIPLE];
  return [NOUN, ADJECTIVE, PARTICIPLE, FINITE];
}

/** The clue's head word, see `WordsSearch.headWord`. */
type HeadWord = {
  /** As written, without its punctuation. */
  word: string;
  metas: Meta[];
  tag?: string;
  /** A pronominal infinitive (`CUBRIRSE`); `metas` are those of CUBRIR. */
  reflexive: boolean;
  /** The reflexive pronoun written just before it (`SE` CUBRE), or "". */
  pronoun: string;
};

/** A clue token without the punctuation around it (`SENTIR,` → `SENTIR`). */
function bareWord(token: string): string {
  return token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}']+$/gu, "");
}

function isReflexive(profile: LocaleProfile, word: string): boolean {
  return !!profile.reflexive && Object.values(profile.reflexive.pronouns).includes(word);
}

/** UPOS tags of a word that can head a clue. */
const CONTENT_TAGS = new Set(["NOUN", "PROPN", "ADJ", "VERB", "AUX"]);

/** An adjective with genre "invariable" (`rouge`) agrees with any gender. */
function genreMatches(a: string, b: string) {
  return a === b || a === "invariable" || b === "invariable";
}

/** UPOS tags that are never inflected for number/gender agreement. */
const NON_INFLECTABLE = new Set([
  "ADP", "ADV", "CCONJ", "SCONJ", "PUNCT", "PART", "INTJ", "SYM", "NUM", "X",
]);

export class WordsSearch {
  /** Locale tables and note wording (see `locale-profile.ts`). */
  private profile: LocaleProfile;

  /**
   * Every defined form, keyed by the folded form. The key is folded because the
   * grid answer is (bare letters); the entries keep the faithful spellings for
   * display.
   *
   * A fold can cover several real words — `NE` folds the negation and `NÉ`
   * (2 781 keys in fr-fr do, `COTE` four times: *cote*, *coté*, *côte*,
   * *côté*) — and the data holds each of them as its own line, with its own
   * clues. They are kept **one entry per spelling** so the panel shows every
   * reading instead of merging them under a single title.
   */
  private definitions: Map<string, DefinitionsEntry[]>;
  private userDefinitions: [string, string[]][];
  /**
   * Morphology map: folded form → candidate lemmas (that have clues), for
   * every dictionary word. A form maps to several lemmas when it is ambiguous
   * (`AI` = the sloth and a form of `AVOIR`).
   */
  private lemmaMap: Map<string, Meta[]>;
  /** Reverse of `lemmaMap`: folded lemma → its surface forms (same `meta`). */
  private reverse: Map<string, { form: string; meta: Meta }[]>;
  /** Folded lemma → its faithful spelling, for the "de LEMME" notes. */
  private lemmaTitles: Map<string, string>;
  /** UPOS tagger (Rust/WASM), when loaded; null falls back to heuristics. */
  private tag: ((tokens: string[]) => string[]) | null = null;

  constructor(profile: LocaleProfile = frFr) {
    this.profile = profile;
    this.userDefinitions = [];
    this.definitions = new Map();
    this.lemmaMap = new Map();
    this.reverse = new Map();
    this.lemmaTitles = new Map();
  }

  /** Install the UPOS tagger for homonym disambiguation during inflection. */
  setTagger(tag: ((tokens: string[]) => string[]) | null) {
    this.tag = tag;
  }

  /**
   * `definitions` is the per-form file (one line per defined form, clues in that
   * form's own inflection, faithful spelling). `morphoMap` is the TSV
   * `FORM\tLEMMA\tCATEGORIE\t…` in the zip (`morphalou-map.txt` for fr-fr,
   * `morpho-map.txt` for the locales built by `build-morphology.mjs`); it maps
   * an inflected form back to the lemmas whose clues to reuse. A locale without
   * a map simply gets no lemma fallback.
   *
   * Both are looked up by the fold, so an accented or composed form
   * (`À CONTRE-LUMIÈRE` → `ACONTRELUMIERE`) still matches the bare letters the
   * grid holds.
   */
  loadDefinitions(definitions: string, morphoMap?: string) {
    this.definitions = new Map();
    for (const line of definitions.split('\n')) {
      const comma = line.indexOf(',');
      if (comma < 0) continue;
      // NFC so a decomposed spelling (`E` + combining acute, which the source
      // has for a few dozen words) is the same word as its composed form, in
      // the index and on screen.
      const title = line.slice(0, comma).trim().normalize("NFC");
      const key = normalizeWord(title);
      if (!key) continue;
      const clues = parseClueLine(line.slice(comma + 1));
      const entries = this.definitions.get(key);
      if (!entries) {
        this.definitions.set(key, [{ title, clues }]);
        continue;
      }
      // Two lines with the *same* spelling are one word whose clues were split
      // (`CARREE` and `CARRÉE` after the re-accent, or the same key twice in the
      // source): merge them. Two lines with *different* spellings are different
      // words (`NE` / `NÉ`) and stay apart.
      const twin = entries.find((entry) => entry.title === title);
      if (twin) twin.clues.push(...clues);
      else entries.push({ title, clues });
    }
    for (const entries of this.definitions.values()) {
      for (const entry of entries) entry.clues = dedupeClues(entry.clues);
    }

    this.lemmaMap = new Map();
    this.lemmaTitles = new Map();
    if (morphoMap) {
      for (const line of morphoMap.split('\n')) {
        if (!line) continue;
        const cols = line.split('\t');
        if (cols.length < 8) continue;
        const [form, lemma, categorie, genre, nombre, mode, temps, personne] = cols;
        if (!form || !lemma) continue;
        const formKey = normalizeWord(form);
        const lemmaKey = normalizeWord(lemma);
        if (!formKey || !lemmaKey) continue;
        // The faithful spelling is what a re-inflected clue must render, so it
        // is carried on the meta (`DÉCHIFFRÉ`, not `DECHIFFRE`).
        const meta: Meta = { lemma: lemmaKey, form, categorie, genre, nombre, mode, temps, personne };
        const list = this.lemmaMap.get(formKey);
        if (list) list.push(meta);
        else this.lemmaMap.set(formKey, [meta]);
        // Several lines spell the same lemma; keep the most faithful spelling
        // for the note (`NAÎTRE`, not the occasional folded `NAITRE`).
        const knownTitle = this.lemmaTitles.get(lemmaKey);
        if (!knownTitle || diacritics(lemma) > diacritics(knownTitle)) {
          this.lemmaTitles.set(lemmaKey, lemma);
        }
      }
    }

    // Reverse index for inflection: lemma → its surface forms. Not keyed by the
    // folded form the map is indexed with: a re-inflected clue must come back
    // *spelled* (`PEQUEÑAS`, `VÉGÉTALES`), or the answer would carry the fold's
    // missing accents into the pane.
    this.reverse = new Map();
    for (const metas of this.lemmaMap.values()) {
      for (const m of metas) {
        const list = this.reverse.get(m.lemma);
        if (list) list.push({ form: m.form, meta: m });
        else this.reverse.set(m.lemma, [{ form: m.form, meta: m }]);
      }
    }
  }

  getDefinitions(words: string[]): DefinitionResult[] {
    const out: DefinitionResult[] = [];
    for (const w of words) {
      const form = normalizeWord(w);
      // Clue lines assembled for this word, from every source; deduped at the
      // end because inflection re-creates collisions ("CRYPTER" twice →
      // "cryptai" twice).
      const seen = new Set<string>();

      // Every reading of the fold (`NE`, `NÉ`), each with its own clues. The
      // clues are deduped across them, so a clue the two share shows once.
      for (const own of this.definitions.get(form) ?? []) {
        const text = collectLines(own.clues, seen);
        if (text) out.push({ title: own.title, text });
      }

      const metas = this.withPronominal(this.lemmaMap.get(form) ?? []);
      // Effective gender/number of the form, for agreement: Morphalou leaves the
      // "Nom commun" gender empty, so it comes from whichever candidate carries
      // it (`NANTAISES` → the adjective reading is feminine plural).
      const eff = effectiveFeatures(metas);
      // One entry per distinct lemma (Morphalou lists several morphos per lemma),
      // and per spelling of a finite verb: `CANTO` is *canto* and *cantó*, two
      // answers whose clues are conjugated differently.
      const readings = new Map<string, Meta>();
      for (const m of metas) {
        if (m.lemma === form) continue;
        const first = readings.get(m.lemma);
        if (!first) readings.set(m.lemma, m);
        else if (FINITE.match(first) && FINITE.match(m) && first.form !== m.form) {
          const key = `${m.lemma} ${m.form}`;
          if (!readings.has(key)) readings.set(key, m);
        }
      }
      if (this.profile.grammar === "english") {
        out.push(...this.englishDefinitions(form, metas, seen));
        continue;
      }
      for (const m of readings.values()) {
        const lemma = m.lemma;
        // The lemma has one spelling in the morphology map; prefer the entry
        // that spells it that way when the fold has several (`NAÎTRE`).
        const entries = this.definitions.get(lemma);
        if (!entries?.length) continue;
        const lemmaTitle = this.lemmaTitles.get(lemma) ?? entries[0].title;
        const entry = entries.find((e) => e.title === lemmaTitle) ?? entries[0];
        const target = withFeatures(m, eff);
        const text = collectLines(this.inflectClues(entry.clues, target), seen);
        if (!text) continue;
        out.push({
          title: entry.title,
          text,
          note: this.profile.describe(target, lemmaTitle),
        });
      }
    }
    return out;
  }

  /**
   * The clues of an English form's lemmas. `WALKS` is a plural and a verb, and
   * WALK has clues for both: each reading gets the clues that suit it. Those
   * that suit none are kept as written, after the first reading's.
   */
  private englishDefinitions(form: string, metas: Meta[], seen: Set<string>): DefinitionResult[] {
    const out: DefinitionResult[] = [];
    for (const lemma of new Set(metas.map((m) => m.lemma))) {
      const entry = lemma === form ? undefined : this.definitions.get(lemma)?.[0];
      if (!entry) continue;
      const split = entry.clues.indexOf(userMarker);
      const clues = split < 0 ? entry.clues : entry.clues.slice(0, split);
      const user = split < 0 ? [] : entry.clues.slice(split);
      // One reading per category: WALKED, past tense and participle, is clued
      // the same way twice.
      const targets = metas.filter(
        (m, i) => m.lemma === lemma && metas.findIndex((o) => o.lemma === lemma && o.categorie === m.categorie) === i
      );
      const agreed = targets.map((target) => clues.map((clue) => agreeEnglish(clue, target, this.lexicon, this.tag)));
      const left = clues.filter((_, i) => agreed.every((list) => list[i] === null));
      targets.forEach((target, t) => {
        const own = agreed[t].filter((clue): clue is string => clue !== null);
        const text = collectLines(t === 0 ? [...own, ...left, ...user] : own, seen);
        if (!text) return;
        const title = this.lemmaTitles.get(lemma) ?? entry.title;
        out.push({ title: entry.title, text, note: this.profile.describe(target, title) });
      });
    }
    return out;
  }

  private readonly lexicon: Lexicon = {
    readings: (word) => fwdLookup(this.lemmaMap, word) ?? [],
    forms: (lemma) => (this.reverse.get(lemma) ?? []).map(({ meta }) => meta),
  };

  /**
   * A pronominal lemma is often only a link (`CUBREN → CUBRIRSE`, no features):
   * it is conjugated like the plain verb, so it takes that verb's readings.
   */
  private withPronominal(metas: Meta[]): Meta[] {
    const suffix = this.profile.reflexive?.infinitiveSuffix;
    if (!suffix) return metas;
    return metas.flatMap((m) => {
      if (m.categorie || !m.lemma.endsWith(suffix)) return [m];
      const base = m.lemma.slice(0, -suffix.length);
      const verbs = metas.filter((other) => other.categorie === "Verbe" && other.lemma === base);
      return verbs.length ? verbs.map((verb) => ({ ...verb, lemma: m.lemma })) : [m];
    });
  }

  /**
   * Advisory *définition accordée* check, for the check step (plan part D).
   *
   * The tradition is that a clue's head word is inflected like its answer —
   * `FÉLINS` for LIONS, `TAIRENT` for OMIRENT — and a French clue list that
   * breaks it reads wrong to a solver. This is a style rule, never a validity
   * rule: a mismatch is reported with the form the head word would take, and
   * anything the data cannot judge is left alone (see {@link familiesFor}).
   *
   * Only a locale whose profile turns `checkAgreement` on is judged at all.
   */
  checkAgreement(pairs: { word: string; clue: string }[]): AgreementIssue[] {
    if (!this.profile.checkAgreement) return [];
    const issues: AgreementIssue[] = [];
    pairs.forEach((pair, id) => {
      const issue = this.agreementIssue(id, pair.word, pair.clue);
      if (issue) issues.push(issue);
    });
    return issues;
  }

  private agreementIssue(id: number, word: string, clue: string): AgreementIssue | null {
    const answer = normalizeWord(word);
    const metas = answer ? this.lemmaMap.get(answer) : undefined;
    if (!metas?.length) return null;
    // The clue is judged on its laid-out text undone (`CRITIQUE-\nRONT` is
    // CRITIQUERONT, not CRITIQUE), which is also the form reported back.
    const text = normalizeClue(clue);
    if (this.profile.grammar === "english") {
      const found = checkEnglish(text, metas, this.lexicon, this.tag);
      if (!found) return null;
      const { head, headMeta, answerMeta, expected } = found;
      const { features } = this.profile;
      return {
        id,
        word,
        clue: text,
        head,
        headLabel: features(headMeta),
        wordLabel: features(answerMeta),
        ...(expected ? { expected } : {}),
      };
    }
    const head = this.headWord(text);
    if (!head) return null;
    const found = this.mismatch(head, metas);
    if (!found) return null;

    const target = withFeatures(found.answer, effectiveFeatures(metas));
    // The label reads best from the most explicit reading; the rewrite starts
    // from the reading of the same category as the answer (`OUVRAGES` is a noun
    // here, whatever its adjective homograph says).
    const label = mostStated(found.heads, found.features);
    const source = found.heads.find((meta) => meta.categorie === found.answer.categorie) ?? label;
    // The form the head word would take. Only offered where it is the same word
    // written to agree — a verb re-conjugated, a word re-numbered, or a form of
    // the answer's own lemma — since anything else would be a rewrite
    // (`OUVRAGES` for ANNALES could only become `OUVRAGÉES`).
    const row = this.inflectRow(source, target);
    // A paradigm with a hole (no feminine of PUNTERO) has no form that agrees.
    const agrees = row && !disagreements([row], [target], found.conflicts).length;
    const candidate = agrees ? row.form : null;
    const fixable =
      source.lemma === found.answer.lemma ||
      source.categorie === "Verbe" ||
      source.categorie === "Nom commun" ||
      found.conflicts.every((conflict) => conflict === "nombre");
    const expected = fixable && candidate ? this.withPronoun(candidate, head, source, target) : null;
    const fix = expected && expected.toUpperCase() !== head.word.toUpperCase() ? { expected } : {};
    return {
      id,
      word,
      clue: text,
      head: head.word,
      headLabel: this.profile.features(label),
      wordLabel: this.profile.features(target),
      ...fix,
    };
  }

  /**
   * The clue's head word: its first content word (`QUI SE RAPPORTE AUX FÉLINS`
   * → `RAPPORTE`, `LE PETIT CHAT` → `PETIT`), with the readings the morphology
   * map knows for it and the tag it was given. `clue` is already
   * {@link normalizeClue}d, one space between tokens.
   *
   * A contraction is skipped (`d'une`, `l'ouest` fold onto `dune`, `louest`),
   * and so is anything the map does not know, so no head is better than a bad
   * one. A word of the profile's `headStops` ends the search: what follows it is
   * no longer what the clue is about (`QUE NO ES NUEVO`, `EN ESPAÑA`).
   */
  private headWord(clue: string): HeadWord | null {
    const tokens = clue.split(" ");
    const words = tokens.map(bareWord);
    // The dictionary and the grid write clues in capitals; tag them lowercased
    // so the tagger's "capitalised → proper noun" signal doesn't fire on every
    // word (same call as `inflectClue`).
    const tags = this.tag ? this.tag(words.map((t) => t.toLowerCase())) : null;
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      if (!word || word.includes("'")) continue;
      if (this.profile.headStops.has(word.toUpperCase())) return null;
      const reflexive = this.reflexiveInfinitive(word);
      const tag = reflexive ? "VERB" : tags?.[i];
      if (tag && !CONTENT_TAGS.has(tag)) continue;
      // Without a tag, the closed-class tables are the only way to know that
      // `LES` (`LES ÉCUREUILS…`) is not the word the clue is about.
      if (!tag && this.isClosedClass(word)) continue;
      const metas = reflexive ? [reflexive] : this.readingsOf(word);
      if (!metas?.length) {
        // An unknown verb still is what the clue is about: not its object.
        if (tag === "VERB") return null;
        continue;
      }
      const before = words[i - 1]?.toUpperCase() ?? "";
      return { word, metas, tag, reflexive: !!reflexive, pronoun: isReflexive(this.profile, before) ? before : "" };
    }
    return null;
  }

  /**
   * The readings of a clue word. A written accent picks among them (`HABLÓ` is
   * only the past, not the present `HABLO`); without one nothing is known, since
   * capitals are often left bare.
   */
  private readingsOf(word: string): Meta[] | undefined {
    const metas = fwdLookup(this.lemmaMap, word);
    if (!metas || !diacritics(word)) return metas;
    const spelled = metas.filter((m) => m.form === word.toUpperCase().normalize("NFC"));
    return spelled.length ? spelled : metas;
  }

  /** The infinitive inside a pronominal one (`CUBRIRSE` → CUBRIR), if it is one. */
  private reflexiveInfinitive(word: string): Meta | null {
    const suffix = this.profile.reflexive?.infinitiveSuffix;
    const upper = word.toUpperCase();
    if (!suffix || !upper.endsWith(suffix)) return null;
    const base = fwdLookup(this.lemmaMap, upper.slice(0, -suffix.length));
    return base?.find((m) => m.categorie === "Verbe" && m.mode === "infinitive") ?? null;
  }

  /**
   * Put the reflexive pronoun an inflected verb needs next to it: CUBRIRSE →
   * `SE CUBRIERON`, `ME CUBRO`. Null when the pronoun has to be attached to the
   * verb (`CÚBRETE`), which moves its accent, or when the clue already carries
   * one for another person (`SE CUBRE` → `ME CUBRO` is two words to rewrite).
   */
  private withPronoun(verb: string, head: HeadWord, source: Meta, target: Meta): string | null {
    const { reflexive } = this.profile;
    if (!reflexive || target.categorie !== "Verbe") return verb;
    const finite = !!stated(target.personne) && target.mode !== "imperative";
    const pronoun = reflexive.pronouns[`${target.personne} ${target.nombre}`];
    if (head.pronoun) return finite && pronoun === head.pronoun ? verb : null;
    if (!head.reflexive) return verb;
    if (target.mode === "participle") return verb;
    if (target.mode === "infinitive") return `${source.form}${reflexive.infinitiveSuffix}`;
    return finite && pronoun ? `${pronoun} ${verb}` : null;
  }

  /** A determiner, pronoun, preposition or clause opener (see the profile). */
  private isClosedClass(token: string): boolean {
    // The tables are spelled (`SEGÚN`, `ÉL`), a clue may not be.
    const keys = [normalizeWord(token), functionWordKey(token)];
    return keys.some(
      (key) =>
        this.profile.complements.has(key) ||
        this.profile.sentenceStarters.has(key) ||
        !!this.profile.functionWords[key]
    );
  }

  /**
   * Compare a clue's head word with the answer. Returns what to report, or null
   * when a reading on either side makes the clue read correctly — and when no
   * family covers both, which is not a fault either.
   */
  private mismatch(
    head: HeadWord,
    answers: Meta[]
  ): { heads: Meta[]; answer: Meta; features: readonly Feature[]; conflicts: Feature[] } | null {
    let report: { heads: Meta[]; answer: Meta; features: readonly Feature[]; conflicts: Feature[] } | null = null;
    for (const family of familiesFor(head.tag)) {
      const comparable = (metas: Meta[]) =>
        metas.filter(family.match).map((m) => (family === NOUN && !this.alternates(m.lemma) ? { ...m, genre: "" } : m));
      const heads = comparable(head.metas);
      const answerReadings = comparable(answers);
      if (!heads.length || !answerReadings.length) continue;
      const conflicts = disagreements(heads, answerReadings, family.features);
      // One reading that agrees clears the pair: the check would rather say
      // nothing than argue about a homograph.
      if (!conflicts.length) return null;
      report ??= {
        heads,
        answer: closest(answerReadings, heads, family.features),
        features: family.features,
        conflicts,
      };
    }
    return report;
  }

  /**
   * Inflect a lemma's clues to agree with `target` (définition accordée).
   * User-written clues are kept as they are: the user wrote them for a form.
   */
  private inflectClues(clues: string[], target: Meta): string[] {
    let isUser = false;
    return clues.map((clue) => {
      if (clue === userMarker) { isUser = true; return clue; }
      return isUser ? clue : this.inflectClue(clue, target);
    });
  }

  private inflectClue(clue: string, target: Meta): string {
    // A locale that does not re-inflect (en-en) still shows the lemma's clues;
    // it just shows them as written.
    if (!this.profile.inflect) return clue;
    const tokens = clue.split(' ');
    const words = tokens.map(bareWord);
    /** A word's punctuation stays where it was (`SENTIR,` → `SIENTE,`). */
    const render = (out: string[]) =>
      out.map((word, i) => (word === words[i] ? tokens[i] : tokens[i].replace(words[i], () => word))).join(' ');
    // The dictionary stores clues in all-caps; tag lowercased so the tagger's
    // "capitalized → proper noun" signal doesn't fire on every word.
    const tags = this.tag ? this.tag(words.map((w) => w.toLowerCase())) : null;

    // Verb target: conjugate the head verb (first word) to the target's
    // mode/temps/personne/nombre, and the infinitives listed with it.
    if (target.categorie === 'Verbe') {
      const out = words.slice();
      for (const i of this.headVerbs(tokens, words)) {
        const inflected = this.inflectVerb(words[i], target);
        // All or nothing: half a list conjugated reads worse than none.
        if (!inflected) return clue;
        out[i] = inflected;
      }
      return render(out);
    }

    // Noun/adjective target: agree gender/number, with POS-driven disambiguation.
    if (!tags) return this.inflectClueHeuristic(clue, target);

    const plural = target.nombre === 'plural';
    const { complements, headStops } = this.profile;
    const end = words.findIndex((w) => complements.has(w) || headStops.has(w));
    const headEnd = end < 0 ? words.length : end;
    /** The clue's own nouns, inflected: they set the gender of what goes with them. */
    const nouns = words.map((w, i) => {
      if (i >= headEnd || w.includes("'") || (tags[i] !== 'NOUN' && tags[i] !== 'PROPN')) return null;
      const src = fwdAgreement(fwdLookup(this.lemmaMap, w));
      return src?.categorie === 'Nom commun' ? this.inflectRow(src, target) : null;
    });
    /** The target as the word at `i` must agree with it: with the noun's gender. */
    const governed = (i: number): Meta => {
      const before = nouns.slice(0, i).findLast(Boolean);
      const after = nouns.slice(i + 1).find(Boolean);
      const noun = tags[i] === 'DET' ? after ?? before : before ?? after;
      return noun && (noun.genre === 'feminine' || noun.genre === 'masculine')
        ? { ...target, genre: noun.genre }
        : target;
    };
    return render(words.map((w, i) => {
      if (!w || i >= headEnd || w.includes("'")) return w;
      const noun = nouns[i];
      if (noun) return noun.form;

      const tag = tags[i];
      const metas = fwdLookup(this.lemmaMap, w);
      const agreed = governed(i);

      // function words (determiners/pronouns): il→elle, un→une, le→la, …
      const fw = this.profile.functionWords[functionWordKey(w)];
      if (fw && (tag === 'DET' || tag === 'PRON')) {
        const own = functionWordKey(w);
        const feminine = stated(agreed.genre) ? agreed.genre === 'feminine' : own === fw.fem && own !== fw.masc;
        return agreeFunctionWord(fw, feminine, plural);
      }

      // verbs: past participles agree like adjectives; finite verbs conjugate
      // to the subject (3rd person + number, same tense/mood).
      const verb = tag === 'VERB' || tag === 'AUX' ? fwdVerb(metas) : null;
      if (verb) {
        if (verb.mode === 'participle') return this.inflect(verb, agreed) ?? w;
        if (verb.mode && verb.mode !== 'infinitive') return this.conjugateFinite(verb, target.nombre) ?? w;
        return w;
      }

      if (NON_INFLECTABLE.has(tag)) return w;

      // NOUN / PROPN / ADJ
      const src = fwdAgreement(metas);
      if (!src) return w;
      return this.inflect(src, agreed) ?? w;
    }));
  }

  /**
   * The verbs a clue opens with: its first word (after a `NO`), then every infinitive listed
   * with it (`CAUSAR, OCASIONAR O HACER DAÑO` → all three). The list ends at the
   * first complement, whose own infinitives do not agree (`DEJAR DE COMER O
   * BEBER`). A clue that opens with anything else is not conjugated: it is the
   * gloss of a homograph (`APELLIDO` for MINAR). A locale without `coordinators`
   * has the first word only, whatever its mood.
   */
  private headVerbs(tokens: string[], words: string[]): number[] {
    const { coordinators, complements, negations } = this.profile;
    const first = negations.has(words[0]) && words.length > 1 ? 1 : 0;
    const heads = [first];
    if (!coordinators.size) return heads;
    if (!this.isInfinitive(words[first])) return [];
    for (let i = first + 1; i < words.length && !complements.has(words[i]); i++) {
      const listed = tokens[i - 1].endsWith(',') || coordinators.has(words[i - 1]);
      if (listed && this.isInfinitive(words[i])) heads.push(i);
    }
    return heads;
  }

  private isInfinitive(word: string): boolean {
    return (
      !!this.reflexiveInfinitive(word) ||
      !!fwdLookup(this.lemmaMap, word)?.some((m) => m.categorie === 'Verbe' && m.mode === 'infinitive')
    );
  }

  /** One clue verb conjugated like `target`, with its reflexive pronoun. */
  private inflectVerb(word: string, target: Meta): string | null {
    const reflexive = this.reflexiveInfinitive(word);
    const verb = reflexive ?? fwdVerb(this.readingsOf(word));
    const inflected = verb && this.inflect(verb, target);
    if (!inflected) return null;
    return this.withPronoun(inflected, { word, metas: [verb], reflexive: !!reflexive, pronoun: "" }, verb, target);
  }

  /** Fallback when the POS tagger isn't loaded (previous heuristic behavior). */
  private inflectClueHeuristic(clue: string, target: Meta): string {
    const words = clue.split(' ');
    if (this.profile.sentenceStarters.has(words[0])) return clue;
    let inHead = true;
    return words.map((w) => {
      if (w.includes("'")) return w;
      if (inHead && this.profile.complements.has(w)) { inHead = false; return w; }
      if (!inHead) return w;
      const src = fwdAgreement(fwdLookup(this.lemmaMap, w));
      if (!src) return w;
      return this.inflect(src, target) ?? w;
    }).join(' ');
  }

  /** Conjugate a finite verb to 3rd person + `nombre`, keeping mode/temps. */
  private conjugateFinite(src: Meta, nombre: string): string | null {
    const forms = this.reverse.get(src.lemma);
    if (!forms) return null;
    for (const { form, meta } of forms) {
      if (meta.categorie === 'Verbe' && sameField(meta.mode, src.mode) && sameField(meta.temps, src.temps) &&
          meta.personne === 'thirdPerson' && meta.nombre === nombre) return form;
    }
    return null;
  }

  /** Re-inflect `source` (a clue word) to agree with `target` (the searched form). */
  private inflect(source: Meta, target: Meta): string | null {
    return this.inflectRow(source, target)?.form ?? null;
  }

  /** {@link inflect}, with the morphology of the form it found. */
  private inflectRow(source: Meta, target: Meta): Meta | null {
    const forms = this.reverse.get(source.lemma);
    if (!forms) return null;
    const isVerb = target.categorie === 'Verbe';
    // With no gender to agree with, a word keeps its own (RÈGLE RELATIVE → RÈGLES
    // RELATIVES): most French nouns state none.
    const genre = [target.genre, source.genre].find(stated) ?? 'masculine';
    const rows = forms.map(({ meta }) => meta).filter((meta) => meta.categorie === source.categorie);
    if (source.categorie === 'Nom commun' && !isVerb) {
      // A noun keeps its own gender (EDIFICIOS for CASAS) unless the answer is a
      // word that changes with it: an adjective, or GATA (FELINO → FELINA).
      const changes = target.categorie !== 'Nom commun' || this.alternates(target.lemma);
      const wanted = changes ? genre : source.genre;
      const numbered = rows.filter((meta) => sameField(meta.nombre, target.nombre));
      return (
        numbered.find((meta) => meta.genre === wanted) ??
        numbered.find((meta) => meta.genre === source.genre) ??
        numbered[0] ??
        null
      );
    }
    return rows.find((meta) => {
      if (isVerb) {
        return sameField(meta.mode, target.mode) && sameField(meta.temps, target.temps) &&
          sameField(meta.personne, target.personne) && sameField(meta.nombre, target.nombre) &&
          (target.mode !== 'participle' || genreMatches(meta.genre, genre) || !stated(meta.genre));
      }
      if (source.categorie !== 'Adjectif qualificatif') {
        // ENSEIGNANT does not agree into ENSEIGNÉS: same participle, same tense.
        if (source.mode !== 'participle' || meta.mode !== 'participle' || !sameField(meta.temps, source.temps)) return false;
      }
      // An adjective of one ending states no gender (`GRANDE`).
      return (genreMatches(meta.genre, genre) || !stated(meta.genre)) && sameField(meta.nombre, target.nombre);
    }) ?? null;
  }

  /** Does this lemma have a masculine and a feminine (`GATO`/`GATA`, `ROJO`/`ROJA`)? */
  private alternates(lemma: string): boolean {
    const genres = new Set(
      (this.reverse.get(lemma) ?? [])
        .filter(({ meta }) => meta.categorie === 'Nom commun' || meta.categorie === 'Adjectif qualificatif')
        .map(({ meta }) => meta.genre)
    );
    return genres.has('feminine') && genres.has('masculine');
  }

  setUserDefinitions(userDefinitions: [string, string[]][]) {
    // Clean the previous user definitions: drop every clue they contributed and
    // the marker that separates them.
    for (const [word, oldDefs] of this.userDefinitions) {
      const key = normalizeWord(word);
      const entries = this.definitions.get(key);
      if (!entries?.length) continue;
      const gone = new Set(oldDefs.map((d) => normalizeWord(d)));
      for (const entry of entries) {
        entry.clues = entry.clues.filter(
          (clue) => clue !== userMarker && !gone.has(normalizeWord(clue))
        );
      }
      const kept = entries.filter((entry) => entry.clues.length);
      if (kept.length) this.definitions.set(key, kept);
      else this.definitions.delete(key);
    }
    // Add the new ones behind the marker (which `Definition.vue` reads to split
    // user clues from dictionary clues).
    for (const [word, newDefs] of userDefinitions) {
      const key = normalizeWord(word);
      const clean = newDefs.map((d) => d.replaceAll('\n', ' ').trim()).filter(Boolean);
      const entries = this.definitions.get(key);
      if (!entries?.length) {
        if (!clean.length) continue;
        this.definitions.set(key, [{ title: word, clues: [userMarker, ...clean] }]);
        continue;
      }
      // A user clue is for the word they typed, so it joins the first reading.
      const entry = entries[0];
      const known = new Set(entry.clues.map((clue) => normalizeWord(clue)));
      const added: string[] = [];
      for (const clue of clean) {
        if (known.has(normalizeWord(clue))) continue;
        known.add(normalizeWord(clue));
        added.push(clue);
      }
      if (!added.length) continue;
      if (!entry.clues.includes(userMarker)) entry.clues.push(userMarker);
      entry.clues.push(...added);
    }
    this.userDefinitions = userDefinitions;
  }
}

/**
 * Split the `"clue1","clue2"` tail of a definitions line. Quotes are the
 * delimiter, so a clue may contain commas and apostrophes.
 */
export function parseClueLine(rest: string): string[] {
  const clues: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] !== '"') continue;
    const start = ++i;
    while (i < rest.length && rest[i] !== '"') i++;
    const clue = rest.slice(start, i).replaceAll('\n', ' ').trim();
    if (clue) clues.push(clue);
  }
  return clues;
}

/**
 * Dedupe clue texts on their folded form, keeping the accented survivor.
 * The user marker is a marker, not a clue: it is kept wherever it is and never
 * counted as a duplicate.
 */
export function dedupeClues(clues: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const clue of clues) {
    if (clue === userMarker) { out.push(clue); continue; }
    const key = normalizeWord(clue);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clue);
  }
  return out;
}

/**
 * Serialize one result's clues to the wire format the definitions panel reads:
 * newline-joined, user clues after the marker. Clues already emitted for this
 * word (`seen`) are skipped, so the same clue never shows twice — not from the
 * form's own list, not from a reused lemma's list, not after inflection.
 */
function collectLines(clues: string[], seen: Set<string>): string {
  const out: string[] = [];
  for (const clue of clues) {
    if (clue === userMarker) { out.push(clue); continue; }
    const key = normalizeWord(clue);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(clue);
  }
  return out.join('\n');
}

/** How many accents a spelling carries (see `build-definitions.mjs`). */
function diacritics(word: string): number {
  return (word.normalize("NFD").match(/[\u0300-\u036f]/g) ?? []).length;
}

/** A form's effective gender/number, from whichever reading carries one. */
function effectiveFeatures(metas: Meta[]): { genre: string; nombre: string } {
  return {
    genre: metas.find((m) => m.genre === "feminine" || m.genre === "masculine")?.genre ?? "",
    nombre: metas.find((m) => m.nombre === "singular" || m.nombre === "plural")?.nombre ?? "",
  };
}

/**
 * A reading completed with what the form's other readings say. What it states
 * itself wins: CASAS is a plural noun, but as a form of *casar* it is singular.
 *
 * Only stated values go in: the map's `-` is truthy, and `inflect` reads an
 * empty gender as "masculine by default", a `-` as a gender nothing matches.
 */
function withFeatures(meta: Meta, eff: { genre: string; nombre: string }): Meta {
  return {
    ...meta,
    genre: stated(meta.genre) ? meta.genre : eff.genre,
    nombre: stated(meta.nombre) ? meta.nombre : eff.nombre,
  };
}

/**
 * Does the map actually state this field? `-` and `""` are "unknown", and
 * `invariable` means the word does not vary, so all three agree with anything.
 */
function stated(value: string | undefined): boolean {
  return !!value && value !== "-" && value !== "invariable";
}

/**
 * The features on which the two sides disagree.
 *
 * A feature is compared only where both sides state something: a clue word's
 * map line often leaves the gender empty, and an empty value must not read as
 * "anything goes" — that is what would let a reading with no gender mask a clue
 * the stated ones reject. Where both do state values they only have to
 * intersect: `CONSTERNE` is listed as the imperative *and* the indicative, and a
 * clue matching either reading reads correctly.
 */
function disagreements(heads: Meta[], answers: Meta[], features: readonly Feature[]): Feature[] {
  return features.filter((feature) => {
    const head = statedValues(heads, feature);
    const answer = statedValues(answers, feature);
    if (!head.length || !answer.length) return false;
    return !head.some((value) => answer.includes(value));
  });
}

/** The values a set of readings states for one feature. */
function statedValues(readings: Meta[], feature: Feature): string[] {
  return [...new Set(readings.map((meta) => meta[feature]).filter(stated))];
}

/**
 * Are two morphology values the same field? Equality, or both unknown (`-` is
 * the map's "not stated", `''` the target built from a stated value): an
 * infinitive line has no number, and asking for one must not make the form
 * impossible to find — that is what hid the rewrite for `saisit` → RATTRAPER.
 */
function sameField(a: string, b: string): boolean {
  if (a === b) return true;
  return (a === '-' || a === '') && (b === '-' || b === '');
}

/** The reading of a form that states the most of the features being compared. */
function mostStated(readings: Meta[], features: readonly Feature[]): Meta {
  const score = (meta: Meta) => features.filter((feature) => stated(meta[feature])).length;
  return readings.reduce((best, meta) => (score(meta) > score(best) ? meta : best));
}

/**
 * The answer reading to write the head word for: the one that asks for the
 * fewest changes (DICE for CANTO is nearer *cantó* than a subjunctive), then the
 * one that states the most.
 */
function closest(answers: Meta[], heads: Meta[], features: readonly Feature[]): Meta {
  const distance = (meta: Meta) => disagreements(heads, [meta], features).length;
  const least = Math.min(...answers.map(distance));
  return mostStated(answers.filter((meta) => distance(meta) === least), features);
}

/** Forward lookup of a folded word in the morphology map. */
function fwdLookup(lemmaMap: Map<string, Meta[]>, word: string): Meta[] | undefined {
  return lemmaMap.get(normalizeWord(word));
}

/** Pick the verb reading of a clue word (for verb targets). */
function fwdVerb(metas: Meta[] | undefined): Meta | null {
  if (!metas) return null;
  const verbs = metas.filter((m) => m.categorie === 'Verbe');
  // Prefer the indicative reading (a finite verb in a sentence), then the
  // infinitive; `habite` is listed as imperative before indicative in Morphalou.
  return verbs.find((m) => m.mode === 'indicative')
    ?? verbs.find((m) => m.mode === 'infinitive')
    ?? verbs.find((m) => m.mode === 'subjunctive')
    ?? verbs[0]
    ?? null;
}

/** Pick the noun/adjective/participle reading of a clue word (for agreement). */
function fwdAgreement(metas: Meta[] | undefined): Meta | null {
  if (!metas) return null;
  return metas.find((m) => m.categorie === 'Adjectif qualificatif')
    ?? metas.find((m) => m.categorie === 'Nom commun')
    ?? metas.find((m) => m.mode === 'participle')
    ?? null;
}
