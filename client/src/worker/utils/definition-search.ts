import { normalizeWord } from "./normalize";

/**
 * Resolution of a word's clue list, with *définition accordée*.
 *
 * The data files (`client/public/{locale}.zip`) are **faithful**: `dico.txt`
 * carries the accents and the spaces of composed answers, `definitions.txt`
 * keys are the faithful spelling of a form (`AALÉNIEN`, `À CONTRE-LUMIÈRE`) and
 * `morphalou-map.txt` spells its `FORM`/`LEMMA` columns the same way. The grid
 * only ever holds bare letters, so the **key** both files are looked up with is
 * the fold (`normalizeWord`): accents, apostrophes, hyphens and spaces dropped.
 * Everything shown to the player keeps its accents.
 *
 * A form's own clues come first (they are already in that form's inflection);
 * when a form has none, the clues of its lemmas are reused and re-inflected to
 * the form's morphology, under a note like `"féminin pluriel de CHATTE"`.
 */

const userMarker = '__USER__';

/** One form's clues, keyed by the folded form. `title` keeps the accents. */
type DefinitionsEntry = {
  /** Faithful spelling (`AALÉNIEN`, `À CONTRE-LUMIÈRE`), for display. */
  title: string;
  /** Clue texts, faithful too; may contain the user marker (see `toText`). */
  clues: string[];
};

type Meta = {
  /** Folded lemma: the key a lemma's clues are found with. */
  lemma: string;
  /** Faithful surface form (`DÉCHIFFRÉ`), what re-inflected clues must render. */
  form: string;
  categorie: string;
  genre: string;
  nombre: string;
  mode: string;
  temps: string;
  personne: string;
};

export type DefinitionResult = { title: string; text: string; note?: string };

/**
 * Short French description of a form's morphology, to explain why a lemma's
 * clues are shown instead ("pluriel de …", "passé simple 1re pers. de …").
 */
function morphoLabel(m: Meta): string {
  if (m.categorie === "Verbe") {
    if (m.mode === "infinitive") return "infinitif";
    if (m.mode === "participle") return m.temps === "past" ? "participe passé" : "participe présent";
    const tense = (
      { present: "présent", imperfect: "imparfait", future: "futur", simplePast: "passé simple", past: "passé" } as Record<string, string>
    )[m.temps] ?? "";
    const mode = (
      { subjunctive: "subjonctif", conditional: "conditionnel", imperative: "impératif" } as Record<string, string>
    )[m.mode] ?? "";
    const person = (
      { firstPerson: "1re pers.", secondPerson: "2e pers.", thirdPerson: "3e pers." } as Record<string, string>
    )[m.personne] ?? "";
    return [mode, tense, person].filter(Boolean).join(" ");
  }
  const parts = [];
  if (m.genre === "feminine") parts.push("féminin");
  else if (m.genre === "masculine") parts.push("masculin");
  if (m.nombre === "plural") parts.push("pluriel");
  else if (m.nombre === "singular") parts.push("singulier");
  else if (m.nombre === "invariable") parts.push("invariable");
  return parts.join(" ");
}

/** Prepositions that end the head noun phrase ("chien DE berger" → "de" stops). */
const COMPLEMENTS = new Set([
  "DE", "D", "DU", "DES", "A", "AU", "AUX", "EN", "POUR", "AVEC", "SANS",
  "SUR", "DANS", "SOUS", "COMME", "QUI", "QUE", "DONT",
]);

/**
 * Subject pronouns that open a sentence clue ("il habite la région"). Noun-phrase
 * agreement can't handle subject-verb agreement, and would misread a finite verb
 * as a noun/adjective (`vit` → "vits", `habite` → "habitées"), so such clues are
 * left unchanged instead of being corrupted.
 */
const SENTENCE_STARTERS = new Set([
  "IL", "ELLE", "ILS", "ELLES", "JE", "J", "TU", "NOUS", "VOUS", "ON",
  "CE", "C", "CA", "CELA",
]);

/** An adjective with genre "invariable" (`rouge`) agrees with any gender. */
function genreMatches(a: string, b: string) {
  return a === b || a === "invariable" || b === "invariable";
}

/** Closed-class function words (determiners + 3rd-person pronouns) and their agreement forms. */
type FunctionWord = { masc: string; fem: string; mascPl: string; femPl: string };

const FUNCTION_WORDS: Record<string, FunctionWord> = {
  IL: { masc: "IL", fem: "ELLE", mascPl: "ILS", femPl: "ELLES" },
  ELLE: { masc: "IL", fem: "ELLE", mascPl: "ILS", femPl: "ELLES" },
  ILS: { masc: "IL", fem: "ELLE", mascPl: "ILS", femPl: "ELLES" },
  ELLES: { masc: "IL", fem: "ELLE", mascPl: "ILS", femPl: "ELLES" },
  LE: { masc: "LE", fem: "LA", mascPl: "LES", femPl: "LES" },
  LA: { masc: "LE", fem: "LA", mascPl: "LES", femPl: "LES" },
  LES: { masc: "LE", fem: "LA", mascPl: "LES", femPl: "LES" },
  UN: { masc: "UN", fem: "UNE", mascPl: "DES", femPl: "DES" },
  UNE: { masc: "UN", fem: "UNE", mascPl: "DES", femPl: "DES" },
  DES: { masc: "UN", fem: "UNE", mascPl: "DES", femPl: "DES" },
  MON: { masc: "MON", fem: "MA", mascPl: "MES", femPl: "MES" },
  MA: { masc: "MON", fem: "MA", mascPl: "MES", femPl: "MES" },
  MES: { masc: "MON", fem: "MA", mascPl: "MES", femPl: "MES" },
  TON: { masc: "TON", fem: "TA", mascPl: "TES", femPl: "TES" },
  TA: { masc: "TON", fem: "TA", mascPl: "TES", femPl: "TES" },
  TES: { masc: "TON", fem: "TA", mascPl: "TES", femPl: "TES" },
  SON: { masc: "SON", fem: "SA", mascPl: "SES", femPl: "SES" },
  SA: { masc: "SON", fem: "SA", mascPl: "SES", femPl: "SES" },
  SES: { masc: "SON", fem: "SA", mascPl: "SES", femPl: "SES" },
  CE: { masc: "CE", fem: "CETTE", mascPl: "CES", femPl: "CES" },
  CET: { masc: "CET", fem: "CETTE", mascPl: "CES", femPl: "CES" },
  CETTE: { masc: "CE", fem: "CETTE", mascPl: "CES", femPl: "CES" },
  CES: { masc: "CE", fem: "CETTE", mascPl: "CES", femPl: "CES" },
};

function agreeFunctionWord(fw: FunctionWord, feminine: boolean, plural: boolean): string {
  return plural ? (feminine ? fw.femPl : fw.mascPl) : (feminine ? fw.fem : fw.masc);
}

/** UPOS tags that are never inflected for number/gender agreement. */
const NON_INFLECTABLE = new Set([
  "ADP", "ADV", "CCONJ", "SCONJ", "PUNCT", "PART", "INTJ", "SYM", "NUM", "X",
]);

export class WordsSearch {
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

  constructor() {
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
   * form's own inflection, faithful spelling). `morphalouMap` is the TSV
   * `FORM\tLEMMA\tCATEGORIE\t…` emitted by `build-definitions.mjs`; it maps an
   * inflected form back to the lemmas whose clues to reuse.
   *
   * Both are looked up by the fold, so an accented or composed form
   * (`À CONTRE-LUMIÈRE` → `ACONTRELUMIERE`) still matches the bare letters the
   * grid holds.
   */
  loadDefinitions(definitions: string, morphalouMap?: string) {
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
    if (morphalouMap) {
      for (const line of morphalouMap.split('\n')) {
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

    // Reverse index for inflection: lemma → its forms (shares `meta` objects).
    this.reverse = new Map();
    for (const [form, metas] of this.lemmaMap) {
      for (const m of metas) {
        const list = this.reverse.get(m.lemma);
        if (list) list.push({ form, meta: m });
        else this.reverse.set(m.lemma, [{ form, meta: m }]);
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

      const metas = this.lemmaMap.get(form) ?? [];
      // Effective gender/number of the form, for agreement. Morphalou leaves the
      // "Nom commun" gender empty, so take it from whichever candidate carries it
      // (`NANTAISES` → the adjective reading is feminine plural).
      const effGenre = metas.find((m) => m.genre === 'feminine' || m.genre === 'masculine')?.genre;
      const effNombre = metas.find((m) => m.nombre === 'singular' || m.nombre === 'plural')?.nombre;
      // One entry per distinct lemma (Morphalou lists several morphos per lemma).
      const byLemma = new Map<string, Meta>();
      for (const m of metas) {
        if (m.lemma === form) continue;
        if (!byLemma.has(m.lemma)) byLemma.set(m.lemma, m);
      }
      for (const [lemma, m] of byLemma) {
        // The lemma has one spelling in the morphology map; prefer the entry
        // that spells it that way when the fold has several (`NAÎTRE`).
        const entries = this.definitions.get(lemma);
        if (!entries?.length) continue;
        const lemmaTitle = this.lemmaTitles.get(lemma) ?? entries[0].title;
        const entry = entries.find((e) => e.title === lemmaTitle) ?? entries[0];
        const target: Meta = { ...m, genre: effGenre ?? m.genre, nombre: effNombre ?? m.nombre };
        const label = morphoLabel(target);
        const text = collectLines(this.inflectClues(entry.clues, target), seen);
        if (!text) continue;
        out.push({
          title: entry.title,
          text,
          note: label ? `${label} de ${lemmaTitle}` : `forme de ${lemmaTitle}`,
        });
      }
    }
    return out;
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
    const words = clue.split(' ');
    // The dictionary stores clues in all-caps; tag lowercased so the tagger's
    // "capitalized → proper noun" signal doesn't fire on every word.
    const tags = this.tag ? this.tag(words.map((w) => w.toLowerCase())) : null;

    // Verb target: conjugate the head verb (first word) to the target's
    // mode/temps/personne/nombre.
    if (target.categorie === 'Verbe') {
      const verb = fwdVerb(fwdLookup(this.lemmaMap, words[0]));
      if (!verb) return clue;
      const inf = this.inflect(verb, target);
      if (!inf) return clue;
      const out = words.slice();
      out[0] = inf;
      return out.join(' ');
    }

    // Noun/adjective target: agree gender/number, with POS-driven disambiguation.
    if (!tags) return this.inflectClueHeuristic(clue, target);

    const feminine = (target.genre || 'masculine') === 'feminine';
    const plural = target.nombre === 'plural';
    let inHead = true;
    return words.map((w, i) => {
      if (w.includes("'")) return w;
      if (inHead && COMPLEMENTS.has(w)) { inHead = false; return w; }
      if (!inHead) return w;

      const tag = tags[i];
      const metas = fwdLookup(this.lemmaMap, w);

      // function words (determiners/pronouns): il→elle, un→une, le→la, …
      const fw = FUNCTION_WORDS[normalizeWord(w)];
      if (fw && (tag === 'DET' || tag === 'PRON')) {
        return agreeFunctionWord(fw, feminine, plural);
      }

      // verbs: past participles agree like adjectives; finite verbs conjugate
      // to the subject (3rd person + number, same tense/mood).
      if (tag === 'VERB' || tag === 'AUX') {
        const verb = fwdVerb(metas);
        if (!verb) return w;
        if (verb.mode === 'participle') return this.inflect(verb, target) ?? w;
        if (verb.mode && verb.mode !== 'infinitive') return this.conjugateFinite(verb, target.nombre) ?? w;
        return w;
      }

      if (NON_INFLECTABLE.has(tag)) return w;

      // NOUN / PROPN / ADJ
      const src = fwdAgreement(metas);
      if (!src) return w;
      return this.inflect(src, target) ?? w;
    }).join(' ');
  }

  /** Fallback when the POS tagger isn't loaded (previous heuristic behavior). */
  private inflectClueHeuristic(clue: string, target: Meta): string {
    const words = clue.split(' ');
    if (SENTENCE_STARTERS.has(words[0])) return clue;
    let inHead = true;
    return words.map((w) => {
      if (w.includes("'")) return w;
      if (inHead && COMPLEMENTS.has(w)) { inHead = false; return w; }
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
      if (meta.categorie === 'Verbe' && meta.mode === src.mode && meta.temps === src.temps &&
          meta.personne === 'thirdPerson' && meta.nombre === nombre) return form;
    }
    return null;
  }

  /** Re-inflect `source` (a clue word) to agree with `target` (the searched form). */
  private inflect(source: Meta, target: Meta): string | null {
    const forms = this.reverse.get(source.lemma);
    if (!forms) return null;
    const isVerb = target.categorie === 'Verbe';
    const genre = target.genre || 'masculine';
    for (const { form, meta } of forms) {
      if (meta.categorie !== source.categorie) continue;
      if (isVerb) {
        if (meta.mode === target.mode && meta.temps === target.temps &&
            meta.personne === target.personne && meta.nombre === target.nombre) return form;
      } else if (source.categorie === 'Nom commun') {
        if (meta.nombre === target.nombre) return form;
      } else if (source.categorie === 'Adjectif qualificatif') {
        if (genreMatches(meta.genre, genre) && meta.nombre === target.nombre) return form;
      } else if (source.mode === 'participle') {
        if (meta.mode === 'participle' && genreMatches(meta.genre, genre) && meta.nombre === target.nombre) return form;
      }
    }
    return null;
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

export const definitionSearch = new WordsSearch();
