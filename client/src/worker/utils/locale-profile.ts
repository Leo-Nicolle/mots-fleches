/**
 * What a locale contributes to clue resolution (*définition accordée*).
 *
 * The resolution machinery in `definition-search.ts` is language-agnostic: it
 * reads a morphology map (`form → lemma + morpho`), the form's own clues, and
 * re-inflects a reused lemma's clues to agree with the searched form. What
 * differs per language is *data*, and that is what this module holds:
 *
 *   - the **closed-class tables** (`il → elle → ils → elles`,
 *     `el → la → los → las`) — a determiner or a pronoun must agree, and its
 *     forms are irregular enough that no rule finds them;
 *   - the words that close a head noun phrase (`chien DE berger`) and the ones
 *     that open a clause (`IL habite la région`), which bound the agreement;
 *   - the **wording of the note** under a reused lemma's clues
 *     (`"féminin pluriel de CHAT"`, `"plural of CAT"`, `"femenino plural de
 *     GATO"`), which is in the language of the puzzle, not of the UI;
 *   - whether the clue is re-inflected at all, and which POS model to load.
 *
 * The **morphology vocabulary** is deliberately shared across locales: the
 * build (`scripts/build-morphology.mjs` for UD treebanks,
 * `scripts/build-definitions.mjs` for Morphalou) normalizes every source into
 * these values, so a Spanish `adj` line and a French `Adjectif qualificatif`
 * line are the same thing to the resolver:
 *
 * | column | values |
 * |---|---|
 * | `categorie` | `Verbe`, `Nom commun`, `Nom propre`, `Adjectif qualificatif` |
 * | `genre` | `feminine`, `masculine`, `neuter`, `invariable`, `` (unknown) |
 * | `nombre` | `singular`, `plural`, `invariable`, `` |
 * | `mode` | `indicative`, `subjunctive`, `conditional`, `imperative`, `infinitive`, `participle`, `gerund`, `` |
 * | `temps` | `present`, `imperfect`, `future`, `simplePast`, `past`, `conditional`, `` |
 * | `personne` | `firstPerson`, `secondPerson`, `thirdPerson`, `` |
 *
 * `gerund` exists so an `-ando`/`-iendo` clue word is *not* agreed like a past
 * participle (a gerund never agrees); only `participle` takes gender/number.
 */

/** One morphology-map line, as the resolver holds it. */
export type Meta = {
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

/** Closed-class function word (determiner or 3rd-person pronoun) and its forms. */
export type FunctionWord = {
  masc: string;
  fem: string;
  mascPl: string;
  femPl: string;
};

/**
 * The key a closed-class table is looked up with: the **spelled** capitals,
 * separators dropped (`l'` → `L`).
 *
 * Not the fold: Spanish distinguishes `el` (the) from `él` (he), and the fold
 * would merge them into one key, so the article would rewrite the pronoun.
 */
export function functionWordKey(word: string): string {
  return (word.toUpperCase().match(/\p{Lu}+/gu) ?? []).join("");
}

/** Pick the agreeing form of a closed-class word (`le` → `la` / `les`). */
export function agreeFunctionWord(fw: FunctionWord, feminine: boolean, plural: boolean): string {
  return plural ? (feminine ? fw.femPl : fw.mascPl) : (feminine ? fw.fem : fw.masc);
}

/** Everything one language needs to resolve and re-inflect a clue list. */
export type LocaleProfile = {
  /** Locale key, matching the `{locale}.zip` data file. */
  id: string;
  /**
   * Re-inflect a reused lemma's clues to agree with the searched form. False
   * means the lemma's clues are shown as written (still under a note, so the
   * reader knows whose clues they are).
   */
  inflect: boolean;
  /**
   * Whose rules agree a clue. Unset: the Romance ones of `definition-search.ts`,
   * driven by the tables below. `english`: those of `english-clue.ts`.
   */
  grammar?: "english";
  /**
   * UPOS tagger kernel + model, loaded by the definition worker. Only needed
   * when the clue is re-inflected: the tagger disambiguates homonyms
   * (`vit` = VERB, `habite` = VERB) that agreement would otherwise corrupt.
   */
  tagger: { wasm: string; model: string } | null;
  /** Capitalised words that close the head noun phrase (`chien DE berger`). */
  complements: ReadonlySet<string>;
  /** Clause openers: the whole clue is left alone instead of being agreed. */
  sentenceStarters: ReadonlySet<string>;
  /**
   * Words the check step never looks past for a clue's head word. Empty for
   * French, where the verb of `QUI SE RAPPORTE AUX FÉLINS` is judged.
   */
  headStops: ReadonlySet<string>;
  /**
   * What joins the infinitives of a list (`CAUSAR O HACER`), next to a comma:
   * they are all conjugated with the first one. Empty: only the first word is.
   */
  coordinators: ReadonlySet<string>;
  /** What may stand before the verb a clue opens with (`NO SABER`). */
  negations: ReadonlySet<string>;
  /**
   * Pronominal verbs written as one word in the infinitive (`CUBRIRSE`), and the
   * pronoun each person takes before the verb, by `personne nombre`.
   */
  reflexive?: { infinitiveSuffix: string; pronouns: Readonly<Record<string, string>> };
  /** Agreeing closed-class words, keyed by {@link functionWordKey}. */
  functionWords: Readonly<Record<string, FunctionWord>>;
  /**
   * The note under a reused lemma's clues (`"féminin pluriel de CHAT"`),
   * in the language of the locale.
   */
  describe(meta: Meta, lemmaTitle: string): string;
  /**
   * Short label of one reading's morphology, for the *définition accordée*
   * check (`"masculin pluriel"`, `"passé simple 3e pers. pluriel"`). Same
   * wording as {@link LocaleProfile.describe}, without the lemma.
   */
  features(meta: Meta): string;
  /**
   * Whether the check step compares the head word of a typed clue with its
   * answer (advisory, never blocking). Off by default: the check can only
   * judge a locale whose morphology map covers its words *and* whose clues are
   * inflected at all.
   */
  checkAgreement: boolean;
};

// ── French ──────────────────────────────────────────────────────────────────

/** Prepositions that end the head noun phrase ("chien DE berger" → "de" stops). */
const FR_COMPLEMENTS = new Set([
  "DE", "D", "DU", "DES", "A", "AU", "AUX", "EN", "POUR", "AVEC", "SANS",
  "SUR", "DANS", "SOUS", "COMME", "QUI", "QUE", "DONT",
]);

/**
 * Subject pronouns that open a sentence clue ("il habite la région"). Noun-
 * phrase agreement can't handle subject-verb agreement, and would misread a
 * finite verb as a noun/adjective (`vit` → "vits", `habite` → "habitées"), so
 * such clues are left unchanged instead of being corrupted.
 */
const FR_SENTENCE_STARTERS = new Set([
  "IL", "ELLE", "ILS", "ELLES", "JE", "J", "TU", "NOUS", "VOUS", "ON",
  "CE", "C", "CA", "CELA",
]);

const FR_FUNCTION_WORDS: Record<string, FunctionWord> = {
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

const FR_MODES: Record<string, string> = {
  subjunctive: "subjonctif",
  conditional: "conditionnel",
  imperative: "impératif",
};

const FR_TENSES: Record<string, string> = {
  present: "présent",
  imperfect: "imparfait",
  future: "futur",
  simplePast: "passé simple",
  past: "passé",
};

const FR_PERSONS: Record<string, string> = {
  firstPerson: "1re pers.",
  secondPerson: "2e pers.",
  thirdPerson: "3e pers.",
};

const FR_GENRES: Record<string, string> = {
  masculine: "masculin",
  feminine: "féminin",
  neuter: "neutre",
  invariable: "invariable",
};

const FR_NOMBRES: Record<string, string> = {
  singular: "singulier",
  plural: "pluriel",
  invariable: "invariable",
};

/** Short French description of a form's morphology ("passé simple 1re pers."). */
function describeFrench(meta: Meta): string {
  if (meta.categorie === "Verbe") {
    if (meta.mode === "infinitive") return "infinitif";
    if (meta.mode === "participle") {
      return meta.temps === "past" ? "participe passé" : "participe présent";
    }
    return [FR_MODES[meta.mode], FR_TENSES[meta.temps], FR_PERSONS[meta.personne]]
      .filter(Boolean)
      .join(" ");
  }
  return [FR_GENRES[meta.genre], FR_NOMBRES[meta.nombre]].filter(Boolean).join(" ");
}

/**
 * The same label, with the number a verb's person leaves out: the check step
 * compares a clue with its answer field by field, so `IL` vs `ILS` has to read
 * as a difference (`passé simple 3e pers. singulier` / `… pluriel`).
 */
function featuresFrench(meta: Meta): string {
  if (meta.categorie !== "Verbe" || meta.mode === "infinitive" || meta.mode === "participle") {
    return describeFrench(meta);
  }
  return [FR_MODES[meta.mode], FR_TENSES[meta.temps], FR_PERSONS[meta.personne], FR_NOMBRES[meta.nombre]]
    .filter(Boolean)
    .join(" ");
}

export const frFr: LocaleProfile = {
  id: "fr-fr",
  inflect: true,
  tagger: { wasm: "/upos.wasm", model: "/fr-upos.bin" },
  complements: FR_COMPLEMENTS,
  headStops: new Set(),
  coordinators: new Set(),
  negations: new Set(),
  sentenceStarters: FR_SENTENCE_STARTERS,
  functionWords: FR_FUNCTION_WORDS,
  describe(meta, lemmaTitle) {
    const label = describeFrench(meta);
    return label ? `${label} de ${lemmaTitle}` : `forme de ${lemmaTitle}`;
  },
  features: featuresFrench,
  checkAgreement: true,
};

// ── Spanish ─────────────────────────────────────────────────────────────────

/**
 * Spanish closes the head noun phrase on prepositions and on the relative
 * `que` (`el hombre DE la casa`, `la casa QUE compró`). `y`/`o` are left out:
 * they join two noun phrases that would each have to agree, and the resolver
 * only agrees the head.
 */
const ES_COMPLEMENTS = new Set([
  "DE", "DEL", "A", "AL", "EN", "POR", "PARA", "CON", "SIN", "SOBRE", "BAJO",
  "ENTRE", "HACIA", "DESDE", "SEGÚN", "DURANTE", "CONTRA", "COMO", "QUE",
]);

/**
 * A preposition or a relative opens something the clue's head is not in (`QUE NO
 * ES NUEVO`, `EN ESPAÑA`). The last ones open a gloss *about* the word (`DICHO DE
 * UN ANIMAL`, `APELLIDO`): they do not stand for it, so they need not agree.
 */
const ES_HEAD_STOPS = new Set([
  ...ES_COMPLEMENTS, "SEGUN", "QUIEN", "QUIENES", "CUYO", "CUYA", "CUYOS", "CUYAS",
  "DONDE", "CUANDO", "DICHO", "DICHA", "DÍCESE", "DICESE",
  "APELLIDO", "DIMINUTIVO", "HIPOCORÍSTICO",
]);

const ES_REFLEXIVES: Record<string, string> = {
  "firstPerson singular": "ME",
  "secondPerson singular": "TE",
  "thirdPerson singular": "SE",
  "firstPerson plural": "NOS",
  "secondPerson plural": "OS",
  "thirdPerson plural": "SE",
};

/** Subject pronouns and demonstratives that make a clue a full clause. */
const ES_SENTENCE_STARTERS = new Set([
  "ÉL", "ELLA", "ELLOS", "ELLAS", "YO", "TÚ", "NOSOTROS", "NOSOTRAS",
  "USTED", "USTEDES", "SE", "ESTO", "ESO", "AQUEL", "AQUELLA", "HAY",
]);

/**
 * The agreeing closed class. Keyed by the spelled capitals, so `él` (he) and
 * `el` (the) stay apart even though they fold alike.
 *
 * `algún`/`ningún` are the apocopated masculine singulars Spanish uses before a
 * noun; they are what a clue actually holds (`ALGÚN DÍA`), so they get the same
 * entry as `alguno`. `la`/`los`/`las` are both article and object pronoun; the
 * table gives the article's agreement, which is right far more often (`LA QUE
 * CANTA` → `EL QUE CANTA`) and is what a clue's determiner needs.
 */
const ES_FUNCTION_WORDS: Record<string, FunctionWord> = {
  EL: { masc: "EL", fem: "LA", mascPl: "LOS", femPl: "LAS" },
  LA: { masc: "EL", fem: "LA", mascPl: "LOS", femPl: "LAS" },
  LOS: { masc: "EL", fem: "LA", mascPl: "LOS", femPl: "LAS" },
  LAS: { masc: "EL", fem: "LA", mascPl: "LOS", femPl: "LAS" },
  UN: { masc: "UN", fem: "UNA", mascPl: "UNOS", femPl: "UNAS" },
  UNA: { masc: "UN", fem: "UNA", mascPl: "UNOS", femPl: "UNAS" },
  UNOS: { masc: "UN", fem: "UNA", mascPl: "UNOS", femPl: "UNAS" },
  UNAS: { masc: "UN", fem: "UNA", mascPl: "UNOS", femPl: "UNAS" },
  ÉL: { masc: "ÉL", fem: "ELLA", mascPl: "ELLOS", femPl: "ELLAS" },
  ELLA: { masc: "ÉL", fem: "ELLA", mascPl: "ELLOS", femPl: "ELLAS" },
  ELLOS: { masc: "ÉL", fem: "ELLA", mascPl: "ELLOS", femPl: "ELLAS" },
  ELLAS: { masc: "ÉL", fem: "ELLA", mascPl: "ELLOS", femPl: "ELLAS" },
  ESTE: { masc: "ESTE", fem: "ESTA", mascPl: "ESTOS", femPl: "ESTAS" },
  ESTA: { masc: "ESTE", fem: "ESTA", mascPl: "ESTOS", femPl: "ESTAS" },
  ESTOS: { masc: "ESTE", fem: "ESTA", mascPl: "ESTOS", femPl: "ESTAS" },
  ESTAS: { masc: "ESTE", fem: "ESTA", mascPl: "ESTOS", femPl: "ESTAS" },
  ESE: { masc: "ESE", fem: "ESA", mascPl: "ESOS", femPl: "ESAS" },
  ESA: { masc: "ESE", fem: "ESA", mascPl: "ESOS", femPl: "ESAS" },
  ESOS: { masc: "ESE", fem: "ESA", mascPl: "ESOS", femPl: "ESAS" },
  ESAS: { masc: "ESE", fem: "ESA", mascPl: "ESOS", femPl: "ESAS" },
  AQUEL: { masc: "AQUEL", fem: "AQUELLA", mascPl: "AQUELLOS", femPl: "AQUELLAS" },
  AQUELLA: { masc: "AQUEL", fem: "AQUELLA", mascPl: "AQUELLOS", femPl: "AQUELLAS" },
  AQUELLOS: { masc: "AQUEL", fem: "AQUELLA", mascPl: "AQUELLOS", femPl: "AQUELLAS" },
  AQUELLAS: { masc: "AQUEL", fem: "AQUELLA", mascPl: "AQUELLOS", femPl: "AQUELLAS" },
  MI: { masc: "MI", fem: "MI", mascPl: "MIS", femPl: "MIS" },
  MIS: { masc: "MI", fem: "MI", mascPl: "MIS", femPl: "MIS" },
  TU: { masc: "TU", fem: "TU", mascPl: "TUS", femPl: "TUS" },
  TUS: { masc: "TU", fem: "TU", mascPl: "TUS", femPl: "TUS" },
  SU: { masc: "SU", fem: "SU", mascPl: "SUS", femPl: "SUS" },
  SUS: { masc: "SU", fem: "SU", mascPl: "SUS", femPl: "SUS" },
  NUESTRO: { masc: "NUESTRO", fem: "NUESTRA", mascPl: "NUESTROS", femPl: "NUESTRAS" },
  NUESTRA: { masc: "NUESTRO", fem: "NUESTRA", mascPl: "NUESTROS", femPl: "NUESTRAS" },
  NUESTROS: { masc: "NUESTRO", fem: "NUESTRA", mascPl: "NUESTROS", femPl: "NUESTRAS" },
  NUESTRAS: { masc: "NUESTRO", fem: "NUESTRA", mascPl: "NUESTROS", femPl: "NUESTRAS" },
  MUCHO: { masc: "MUCHO", fem: "MUCHA", mascPl: "MUCHOS", femPl: "MUCHAS" },
  MUCHA: { masc: "MUCHO", fem: "MUCHA", mascPl: "MUCHOS", femPl: "MUCHAS" },
  MUCHOS: { masc: "MUCHO", fem: "MUCHA", mascPl: "MUCHOS", femPl: "MUCHAS" },
  MUCHAS: { masc: "MUCHO", fem: "MUCHA", mascPl: "MUCHOS", femPl: "MUCHAS" },
  TODO: { masc: "TODO", fem: "TODA", mascPl: "TODOS", femPl: "TODAS" },
  TODA: { masc: "TODO", fem: "TODA", mascPl: "TODOS", femPl: "TODAS" },
  TODOS: { masc: "TODO", fem: "TODA", mascPl: "TODOS", femPl: "TODAS" },
  TODAS: { masc: "TODO", fem: "TODA", mascPl: "TODOS", femPl: "TODAS" },
  OTRO: { masc: "OTRO", fem: "OTRA", mascPl: "OTROS", femPl: "OTRAS" },
  OTRA: { masc: "OTRO", fem: "OTRA", mascPl: "OTROS", femPl: "OTRAS" },
  OTROS: { masc: "OTRO", fem: "OTRA", mascPl: "OTROS", femPl: "OTRAS" },
  OTRAS: { masc: "OTRO", fem: "OTRA", mascPl: "OTROS", femPl: "OTRAS" },
  ALGUNO: { masc: "ALGÚN", fem: "ALGUNA", mascPl: "ALGUNOS", femPl: "ALGUNAS" },
  ALGÚN: { masc: "ALGÚN", fem: "ALGUNA", mascPl: "ALGUNOS", femPl: "ALGUNAS" },
  ALGUNA: { masc: "ALGÚN", fem: "ALGUNA", mascPl: "ALGUNOS", femPl: "ALGUNAS" },
  ALGUNOS: { masc: "ALGÚN", fem: "ALGUNA", mascPl: "ALGUNOS", femPl: "ALGUNAS" },
  ALGUNAS: { masc: "ALGÚN", fem: "ALGUNA", mascPl: "ALGUNOS", femPl: "ALGUNAS" },
  NINGUNO: { masc: "NINGÚN", fem: "NINGUNA", mascPl: "NINGUNOS", femPl: "NINGUNAS" },
  NINGÚN: { masc: "NINGÚN", fem: "NINGUNA", mascPl: "NINGUNOS", femPl: "NINGUNAS" },
  NINGUNA: { masc: "NINGÚN", fem: "NINGUNA", mascPl: "NINGUNOS", femPl: "NINGUNAS" },
};

/** Spanish morphology note: `"femenino plural de GATO"`, `"presente de subjuntivo 3.ª pers. de HABLAR"`. */
function describeSpanish(meta: Meta): string {
  if (meta.categorie === "Verbe") {
    if (meta.mode === "infinitive") return "infinitivo";
    if (meta.mode === "participle") return "participio";
    if (meta.mode === "gerund") return "gerundio";
    const tense = (
      { present: "presente", imperfect: "pretérito imperfecto", future: "futuro", simplePast: "pretérito perfecto simple", past: "pretérito perfecto simple" } as Record<string, string>
    )[meta.temps] ?? "";
    const person = (
      { firstPerson: "1.ª pers.", secondPerson: "2.ª pers.", thirdPerson: "3.ª pers." } as Record<string, string>
    )[meta.personne] ?? "";
    // A subjunctive is named after its tense (`presente de subjuntivo`); the
    // conditional and the imperative have no useful tense to add.
    let mood = "";
    if (meta.mode === "subjunctive") mood = tense ? `${tense} de subjuntivo` : "subjuntivo";
    else if (meta.mode === "conditional") mood = "condicional";
    else if (meta.mode === "imperative") mood = "imperativo";
    else mood = tense;
    return [mood, person].filter(Boolean).join(" ");
  }
  const parts: string[] = [];
  if (meta.genre === "feminine") parts.push("femenino");
  else if (meta.genre === "masculine") parts.push("masculino");
  if (meta.nombre === "plural") parts.push("plural");
  else if (meta.nombre === "singular") parts.push("singular");
  else if (meta.nombre === "invariable") parts.push("invariable");
  return parts.join(" ");
}

/**
 * The same label, with what the check step compares and the note leaves out: a
 * verb's number, a participle's gender and number.
 */
function featuresSpanish(meta: Meta): string {
  const label = describeSpanish(meta);
  if (meta.categorie !== "Verbe") return label;
  const genre = meta.mode === "participle" ? meta.genre : "";
  const agreement = describeSpanish({ ...meta, categorie: "", genre });
  return meta.mode === "participle" || meta.personne ? [label, agreement].filter(Boolean).join(" ") : label;
}

export const esEs: LocaleProfile = {
  id: "es-es",
  inflect: true,
  tagger: { wasm: "/upos.wasm", model: "/es-upos.bin" },
  complements: ES_COMPLEMENTS,
  headStops: ES_HEAD_STOPS,
  coordinators: new Set(["O", "U", "Y", "E", "NI"]),
  negations: new Set(["NO"]),
  reflexive: { infinitiveSuffix: "SE", pronouns: ES_REFLEXIVES },
  sentenceStarters: ES_SENTENCE_STARTERS,
  functionWords: ES_FUNCTION_WORDS,
  describe(meta, lemmaTitle) {
    const label = describeSpanish(meta);
    return label ? `${label} de ${lemmaTitle}` : `forma de ${lemmaTitle}`;
  },
  features: featuresSpanish,
  checkAgreement: true,
};

// ── English ─────────────────────────────────────────────────────────────────

const ORDINALS: Record<string, string> = {
  firstPerson: "1st person",
  secondPerson: "2nd person",
  thirdPerson: "3rd person",
};

const EN_TENSES: Record<string, string> = {
  present: "present",
  imperfect: "past",
  future: "future",
  simplePast: "past",
  past: "past",
  conditional: "conditional",
};

/** English morphology note: `"plural of CAT"`, `"past tense of WALK"`. */
function describeEnglish(meta: Meta): string {
  if (meta.categorie === "Verbe") {
    if (meta.mode === "infinitive") return "infinitive";
    if (meta.mode === "gerund") return "present participle";
    if (meta.mode === "participle") {
      return EN_TENSES[meta.temps] === "past" ? "past participle" : "present participle";
    }
    const parts: string[] = [];
    const person = ORDINALS[meta.personne] ?? "";
    if (person) parts.push(person);
    // French says "3e pers." and means person + number; English needs both
    // (`walked` is 1st, 2nd and 3rd person past).
    if (meta.nombre === "plural") parts.push("plural");
    else if (meta.nombre === "singular") parts.push("singular");
    const tense = EN_TENSES[meta.temps] ?? "";
    if (tense) parts.push(...(tense === "past" ? ["past", "tense"] : [tense, "tense"]));
    return parts.join(" ");
  }
  const parts: string[] = [];
  if (meta.nombre === "plural") parts.push("plural");
  else if (meta.nombre === "singular") parts.push("singular");
  if (meta.genre === "feminine") parts.push("feminine");
  else if (meta.genre === "masculine") parts.push("masculine");
  return parts.join(" ");
}

/** English agrees by its own rules (`english-clue.ts`), so the tables are empty. */
export const enEn: LocaleProfile = {
  id: "en-en",
  inflect: true,
  grammar: "english",
  tagger: { wasm: "/upos.wasm", model: "/en-upos.bin" },
  complements: new Set(),
  headStops: new Set(),
  coordinators: new Set(),
  negations: new Set(),
  sentenceStarters: new Set(),
  functionWords: {},
  describe(meta, lemmaTitle) {
    const label = describeEnglish(meta);
    return label ? `${label} of ${lemmaTitle}` : `form of ${lemmaTitle}`;
  },
  features: describeEnglish,
  checkAgreement: true,
};

const PROFILES: Record<string, LocaleProfile> = {
  "fr-fr": frFr,
  "es-es": esEs,
  "en-en": enEn,
};

/**
 * The profile for a locale key. An unknown locale resolves by its language
 * (`fr-ca` → `fr-fr`), and anything else falls back to French — the only
 * locale that ships a full morphology map today.
 */
export function localeProfile(locale: string): LocaleProfile {
  const exact = PROFILES[locale];
  if (exact) return exact;
  const language = locale.slice(0, 2).toLowerCase();
  for (const profile of Object.values(PROFILES)) {
    if (profile.id.startsWith(language)) return profile;
  }
  return frFr;
}
