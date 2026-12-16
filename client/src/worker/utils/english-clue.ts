import type { Meta } from "./locale-profile";

/**
 * English clue agreement.
 *
 * French and Spanish agree every word of a clue's head noun phrase, in gender
 * and number, and a verb with its person: `definition-search.ts` does that from
 * the tables of a locale profile. English needs other rules, not other tables:
 *
 * - one word changes, the **last** noun of the phrase (`SMALL CAT FOR A WITCH`
 *   → `SMALL CATS FOR A WITCH`), and the article goes (`A CAT` → `CATS`);
 * - the clue of a verb has five forms at most (`GO`, `GOES`, `WENT`, `GONE`,
 *   `GOING`);
 * - most short words are a noun *and* a verb, so the same clue list (`WALK` →
 *   "STROLL", "GO ON FOOT", "LEISURELY STROLL") holds both and each clue only
 *   suits one reading of `WALKS`.
 *
 * Everything here answers null when the clue cannot be agreed with confidence.
 */

/** The morphology map, as these rules read it. */
export type Lexicon = {
  /** Every reading of a word (`STROLL` → noun, infinitive, present). */
  readings(word: string): Meta[];
  /** Every form of a lemma, the commonest spelling of a form first. */
  forms(lemma: string): Meta[];
};

/** UPOS tags for a list of lowercase tokens. */
type Tagger = (tokens: string[]) => string[];

/** The forms English inflects for. */
type Slot = "base" | "third" | "past" | "pastParticiple" | "ing" | "singular" | "plural";

const VERB_SLOTS: ReadonlySet<Slot> = new Set(["base", "third", "past", "pastParticiple", "ing"]);

export function slotOf(meta: Meta): Slot | null {
  if (meta.categorie === "Verbe") {
    if (meta.mode === "infinitive") return "base";
    if (meta.mode === "participle") return meta.temps === "past" ? "pastParticiple" : "ing";
    if (meta.mode !== "indicative") return null;
    if (meta.temps === "past") return "past";
    return meta.personne === "thirdPerson" ? "third" : "base";
  }
  if (meta.categorie !== "Nom commun") return null;
  if (meta.nombre === "plural") return "plural";
  return meta.nombre === "singular" ? "singular" : null;
}

const ARTICLES = new Set(["A", "AN"]);
const DEMONSTRATIVES: Record<string, string> = { THIS: "THESE", THAT: "THOSE" };
/** Determiners that only go with one thing: no plural without a rewrite. */
const SINGULAR_ONLY = new Set(["EACH", "EVERY", "ANOTHER", "EITHER", "NEITHER", "MANY"]);
/** Before a plural that stays one (`MANY YEARS` for AEON). */
const QUANTIFIERS = new Set(["SOME", "MANY", "ALL", "BOTH", "SEVERAL", "FEW", "THESE", "THOSE", "MORE", "MOST", "OTHER"]);
const RELATIVES = new Set(["WHO", "THAT", "WHICH"]);
/** Words a noun phrase ends at, whatever the tagger says. */
const PREPOSITIONS = new Set([
  "OF", "IN", "ON", "AT", "TO", "FOR", "WITH", "WITHOUT", "FROM", "BY", "ABOUT", "UNDER", "OVER",
  "INTO", "ONTO", "AS", "LIKE", "NEAR", "BETWEEN", "AMONG", "THROUGH", "WHERE", "WHEN", "WHOSE",
]);
/** A word that can be a verb is one before these (`STRAND THE`, `CUT OFF`). */
const OBJECT_OPENERS = new Set([
  "A", "AN", "THE", "IT", "THEM", "HIM", "HER", "ONE'S", "SOMEONE", "SOMETHING", "ONESELF",
  "AWAY", "OFF", "OUT", "UP", "DOWN", "BACK",
]);
/** Nouns with a plural in the map that a clue does not want (`RAIN GEARS`). */
const MASS = new Set([
  "BEHAVIOR", "CLOTHING", "EQUIPMENT", "FODDER", "FOOD", "FURNITURE", "GEAR", "HEADGEAR", "INFORMATION",
  "JEWELRY", "MACHINERY", "MONEY", "OFFSPRING", "PROTECTION", "STUFF", "TRANSPORTATION", "WORK",
]);
/**
 * Singular nouns that are a fine clue for a plural: a group (`TEAM` for METS), a
 * stuff (`FRUIT` for PEARS), or a word about the answer (`PART OF A SUIT`).
 * These are the heads five or more published clues use that way; they halve the
 * check's false alarms on clues the list was not built from.
 */
const FITS_PLURAL = new Set(
  `
  ACCESSORY ACTION ACTIVITY ALTERNATIVE AREA ARRAY ART ASSORTMENT AUDIENCE AUTHOR BAND BASE
  BEHAVIOR BILL BIRTHPLACE BOOK BRAND BRASS BREAD BUNCH BUSINESS CALL CANDY CATEGORY CEREAL
  CHANGE CHARGE CHOICE CITY CLASS CLIENTELE CLOTHING CLUB CLUE COLLECTION COLUMN COMEDY
  COMPANION COMPANY CONCERN COUNT COUPLE COURSE CRAFT CREW CROWD CURRENCY DEGREE DELIVERY
  DEPARTMENT DISH DISPLAY DOWN DRAMA DUO END EQUIPMENT EVENT EXPORT FAMILY FARE FEAR FEATURE
  FEELING FIELD FILLER FILM FLEET FOCUS FODDER FOLK FOLLOWER FOOD FORM FORTE FOWL FRUIT
  FURNITURE GAME GANG GARMENT GEAR GIFT GOOD GOVERNOR GROUP HAIR HEAD HEADGEAR HERD HIGH
  HOUSE INCOME INFORMATION INGREDIENT INPUT INVENTORY ITEM JEWELRY KIN KIND LAND LAST LIFE
  LIGHT LINE LINEUP LIST LISTING LITTER LOAD LOCALE LOT MACHINERY MAGAZINE MAKEUP MATERIAL
  MATTER MEAL MEASURE MILIEU MODEL MONEY MUSICAL NAME NEED NEIGHBOR NICKNAME NOVEL OFFERING
  OFFSPRING OPPOSITE OPTION ORDER OUT OUTFIT OUTPUT PAIR PART PARTNER PIECE PLACE PRIDE
  PROBLEM PRODUCT PROTECTION PURCHASE QUARRY QUARTET QUINTET RANGE READING REGION REPERTOIRE
  RESIDUE RESULT RIVAL RIVER ROUND SECTION SEDIMENT SET SHORT SHOW SIDE SIGHT SIGN SITE
  SNACK SONG SOURCE SPECIALTY SQUAD STACK STAFF STAR START STATE STOCK STORY STUDY STUFF
  SUBJECT SUIT SUPPLY TARGET TEAM TERM TIME TITLE TOOL TOPIC TOPPING TRADEMARK
  TRANSPORTATION TRIO TUNE TYPE UNIT UNIVERSITY VIEW WATER WAY WORD WORK WORLD
`.trim().split(/\s+/)
);
/** Plurals that are a fine clue for one thing (`DIGS` for HOME, `WORDS OF REGRET` for APOLOGY). */
const FITS_SINGULAR = new Set(
  `
  BUCKS CIRCUMSTANCES CONDITIONS CONTENTS DAYS DETAILS DIGS DUDS EARS EYES FACTS FALLS FEATHERS
  FEELINGS FRAGMENTS FUNDS GOODS GROUNDS HEAVENS INITIALS JAWS LETTERS LINES LOCKS LOTS MEASURES
  NOTES ORDERS ORIGINS PARTS PROCEEDINGS PROGRAMS QUARTERS RECORDS RELATIONS REMAINS REMARKS
  RULES SHENANIGANS SPIRITS STEPS STRINGS STRIPS SUPPLIES SURROUNDINGS TERMS THINGS TIMES TRAPPINGS
  TRAVELS TROOPS WARES WHEELS WOODS WORDS WORKS WRITINGS YEARS
`.trim().split(/\s+/)
);
/** One of these is several people: `PLAYERS` for CAST. */
const GROUPS = new Set(["CAST", "CREW", "STAFF", "TEAM", "TROUPE", "POSSE", "BAND", "FAMILY", "GANG", "JURY", "CHOIR", "ORCHESTRA"]);
const ENDS_PHRASE = new Set(["ADP", "PRON", "SCONJ", "VERB", "AUX", "PART", "ADV", "DET", "CCONJ"]);

type Parsed = { tokens: string[]; words: string[]; tags: string[] | null };

/** A token without its punctuation; `'` stays (`ONE'S`). */
const bare = (token: string) => token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}']+$/gu, "");

function parse(clue: string, tag: Tagger | null): Parsed | null {
  // A fill-in-the-blank has no head to agree.
  // … and `SEE 30 DOWN`, `QUIP PART 2` are about the grid.
  if (/_|\.\.\.|--|…|\d.*(ACROSS|DOWN)|(PART|SEE) \d/i.test(clue)) return null;
  const tokens = clue.split(" ");
  const words = tokens.map((token) => bare(token).toUpperCase());
  if (!words.some(Boolean)) return null;
  return { tokens, words, tags: tag ? tag(words.map((word) => word.toLowerCase())) : null };
}

const has = (metas: Meta[], slot: Slot) => metas.some((meta) => slotOf(meta) === slot);

/** The `slot` form of the lemma `word` is a reading of, or null. */
function formAs(word: string, from: (slot: Slot) => boolean, to: Slot, lexicon: Lexicon): string | null {
  for (const meta of lexicon.readings(word)) {
    const slot = slotOf(meta);
    if (!slot || !from(slot)) continue;
    const form = lexicon.forms(meta.lemma).find((row) => slotOf(row) === to);
    if (form) return form.form;
  }
  return null;
}

/** Put new words back in their tokens, keeping the punctuation; null drops one. */
function render(clue: Parsed, changes: Map<number, string | null>): string {
  return clue.tokens
    .map((token, i) => {
      const change = changes.get(i);
      if (change === undefined) return token;
      return change === null ? "" : token.replace(bare(token), () => change);
    })
    .filter(Boolean)
    .join(" ");
}

// ── verbs ───────────────────────────────────────────────────────────────────

/**
 * Where the verb phrase's own verb is, or -1 when the clue is not (certainly) a
 * verb phrase. `is` says which forms count as the verb. A one-word clue is one
 * as soon as the word can be a verb: `DESERT` is as good a verb as a noun.
 */
function verbAt({ words, tags }: Parsed, lexicon: Lexicon, is: (slot: Slot) => boolean): number {
  let at = words[0] === "TO" ? 1 : 0;
  while (tags?.[at] === "ADV" && tags[at + 1] === "VERB") at++;
  // `UP` and `LIKE A BAT` are listed as verbs too.
  const verb = words[at] ?? "";
  if (verb.includes("'") || OBJECT_OPENERS.has(verb) || (PREPOSITIONS.has(verb) && words.length > at + 1)) return -1;
  const metas = lexicon.readings(verb);
  if (!metas.some((meta) => VERB_SLOTS.has(slotOf(meta)!) && is(slotOf(meta)!))) return -1;
  if (words.filter(Boolean).length === 1) return at;
  const tagged = tags?.[at] === "VERB" || tags?.[at] === "AUX";
  const onlyVerb = metas.every((meta) => meta.categorie === "Verbe");
  return tagged || onlyVerb || OBJECT_OPENERS.has(words[at + 1]) ? at : -1;
}

/** Changes that turn a base-form verb clue into `to`, with the verbs listed with it. */
function verbChanges(
  clue: Parsed,
  to: Slot,
  lexicon: Lexicon,
  is: (slot: Slot) => boolean
): Map<number, string | null> | null {
  const at = verbAt(clue, lexicon, is);
  if (at < 0) return null;
  const changes = new Map<number, string | null>();
  if (clue.words[0] === "TO" && to !== "base") changes.set(0, null);
  const heads = [at];
  for (let i = at + 1; i < clue.words.length && !PREPOSITIONS.has(clue.words[i]); i++) {
    const listed = clue.tokens[i - 1].endsWith(",") || clue.words[i - 1] === "OR" || clue.words[i - 1] === "AND";
    if (!listed || !lexicon.readings(clue.words[i]).some((meta) => VERB_SLOTS.has(slotOf(meta)!) && is(slotOf(meta)!))) continue;
    if (clue.tags ? clue.tags[i] === "VERB" : heads.at(-1) === i - 2) heads.push(i);
  }
  for (const i of heads) {
    const form = formAs(clue.words[i], (slot) => VERB_SLOTS.has(slot) && is(slot), to, lexicon);
    // All or nothing: half a list conjugated reads worse than none.
    if (!form) return null;
    changes.set(i, form);
  }
  return changes;
}

// ── nouns ───────────────────────────────────────────────────────────────────

/** The noun phrase a clue opens with: its head noun, and the first word after it. */
function nounPhrase(clue: Parsed, lexicon: Lexicon, start = 0): { head: number; end: number } | null {
  const { tokens, words, tags } = clue;
  const isNoun = (i: number) =>
    words[i] === "ONE" || has(lexicon.readings(words[i]), "singular") || has(lexicon.readings(words[i]), "plural");
  let head = -1;
  let end = start;
  for (; end < words.length; end++) {
    const word = words[end];
    // Punctuation closes the phrase once it has its noun (`PET, E.G.`).
    if (head >= 0 && (/[,;:.?!)]$/.test(tokens[end - 1]) || /^[("]/.test(tokens[end]))) break;
    if (!word) { if (head >= 0) break; continue; }
    if (PREPOSITIONS.has(word) || RELATIVES.has(word)) {
      if (head < 0 && !DEMONSTRATIVES[word]) return null;
      if (head >= 0) break;
      continue;
    }
    const tag = tags?.[end];
    if (head >= 0 && tag && ENDS_PHRASE.has(tag)) {
      // `ROPE COMPONENT`, tagged as a verb: which noun is the head is anyone's guess.
      if (has(lexicon.readings(word), "singular") && !has(lexicon.readings(word), "third")) return null;
      break;
    }
    // A clause (`IT MEOWS`), not a phrase.
    if (head < 0 && (tag === "PRON" || tag === "AUX" || tag === "SCONJ" || tag === "CCONJ") && word !== "ONE" && !word.endsWith("'S")) {
      if (tag !== "CCONJ" || end === start) return null;
    }
    if (word.includes("'")) continue;
    if (isNoun(end)) head = end;
    // A later word that is no known noun is the head all the same: `ELVEN LEMBAS`.
    else if (head >= 0 && (tag === "NOUN" || tag === "PROPN")) return null;
  }
  if (head < 0) return null;
  // The noun must close the phrase, or it is something else's modifier.
  if (head !== end - 1) return null;
  const tag = tags?.[head];
  const alone = end - start === 1 && end === words.length;
  if (!alone && tag && tag !== "NOUN" && tag !== "PROPN" && tag !== "ADJ" && words[head] !== "ONE") return null;
  if (!alone && !tags) return null;
  return { head, end };
}

/** Changes that put a clue's head noun in the plural. */
function pluralChanges(clue: Parsed, lexicon: Lexicon, start = 0): Map<number, string | null> | null {
  const phrase = nounPhrase(clue, lexicon, start);
  if (!phrase) return null;
  const { words, tags } = clue;
  const { head, end } = phrase;
  const changes = new Map<number, string | null>();
  if (words[head] === "ONE") {
    if (words[end] === "OF") return null;
    changes.set(head, "ONES");
  } else if (!MASS.has(words[head]) && !has(lexicon.readings(words[head]), "plural")) {
    // Known without a plural (`INFORMATION`): nothing to write.
    const plural = formAs(words[head], (slot) => slot === "singular", "plural", lexicon);
    if (!plural) return null;
    changes.set(head, plural);
  }
  for (let i = start; i < head; i++) {
    if (SINGULAR_ONLY.has(words[i]) || words[i] === "ONE") return null;
    if (ARTICLES.has(words[i]) && i === start) changes.set(i, null);
    else if (DEMONSTRATIVES[words[i]]) changes.set(i, DEMONSTRATIVES[words[i]]);
  }
  // `PERSON WHO LIES` → `PEOPLE WHO LIE`.
  const next = RELATIVES.has(words[end]) ? end + 1 : end;
  const follows = lexicon.readings(words[next] ?? "");
  const finite = tags?.[next] === "VERB" || tags?.[next] === "AUX";
  if (finite && has(follows, "third")) {
    // Without a relative it is a sentence (`CAT IS ONE`).
    if (next === end) return null;
    const base = words[next] === "IS" ? "ARE" : formAs(words[next], (slot) => slot === "third", "base", lexicon);
    if (!base) return null;
    changes.set(next, base);
  }
  // `DOG OR CAT`: both sides.
  if (tags?.[end] === "CCONJ") {
    if (words[end] !== "OR") return null;
    const rest = pluralChanges(clue, lexicon, end + 1);
    if (!rest) return null;
    for (const [i, word] of rest) changes.set(i, word);
  }
  return changes;
}

/** Changes that put a clue's plural head noun in the singular (`SMALL PLACES` → `SMALL PLACE`). */
function singularChanges(clue: Parsed, lexicon: Lexicon): Map<number, string | null> | null {
  const phrase = nounPhrase(clue, lexicon);
  if (!phrase) return null;
  const { words, tags } = clue;
  const { head, end } = phrase;
  // Several things are one answer here: `THREE BODIES IN A LINE`, `CATS AND DOGS`.
  if (tags?.slice(0, head).includes("NUM") || tags?.[end] === "CCONJ") return null;
  if (words.slice(0, head).some((word) => QUANTIFIERS.has(word) || DEMONSTRATIVES[word])) return null;
  if (has(lexicon.readings(words[head]), "singular")) return null;
  const singular = formAs(words[head], (slot) => slot === "plural", "singular", lexicon);
  if (!singular) return null;
  const changes = new Map<number, string | null>([[head, singular]]);
  if (RELATIVES.has(words[end]) && (tags?.[end + 1] === "VERB" || tags?.[end + 1] === "AUX")) {
    const verb = words[end + 1];
    const third = verb === "ARE" ? "IS" : formAs(verb, (slot) => slot === "base", "third", lexicon);
    if (third) changes.set(end + 1, third);
  }
  return changes;
}

// ── suggestions ─────────────────────────────────────────────────────────────

/**
 * A lemma's clue written for one of its forms (`SMALL FELINE` for CATS, `LEAVE
 * THE SHIP` for ABANDONING), or null when it does not suit that reading.
 */
export function agreeEnglish(text: string, target: Meta, lexicon: Lexicon, tag: Tagger | null): string | null {
  const to = slotOf(target);
  if (!to || to === "base" || to === "singular") return null;
  const clue = parse(text, tag);
  if (!clue) return null;
  if (to !== "plural") {
    const changes = verbChanges(clue, to, lexicon, (slot) => slot === "base");
    return changes && render(clue, changes);
  }
  // `GO ON FOOT` is a verb phrase, though GO is a noun too.
  if (clue.words.length > 1 && verbAt(clue, lexicon, (slot) => slot === "base") === 0) return null;
  const changes = pluralChanges(clue, lexicon);
  return changes && render(clue, changes);
}

// ── check ───────────────────────────────────────────────────────────────────

export type EnglishIssue = {
  /** What disagrees, as written: the head word, or the words to rewrite. */
  head: string;
  headMeta: Meta;
  answerMeta: Meta;
  /** The same words written to agree. */
  expected?: string;
};

/**
 * Does a clue certainly not read like its answer?
 *
 * Crossword clues often change the part of speech (`WANTON` for ABANDONED,
 * `THEFT` for STEALING, `HEADGEAR` for HATS), so only two cases are judged: a
 * verb in the wrong form, and a countable noun in the wrong number.
 */
export function checkEnglish(text: string, answers: Meta[], lexicon: Lexicon, tag: Tagger | null): EnglishIssue | null {
  const clue = parse(text, tag);
  if (!clue) return null;
  const slots = new Set(answers.map(slotOf));
  // A word the map also knows as something it cannot inflect (an adjective, a
  // name) may be clued as that.
  if (slots.has(null)) return null;
  const verbs = answers.filter((meta) => meta.categorie === "Verbe");
  const several = clue.words.filter(Boolean).length > 1;

  const at = verbs.length ? verbAt(clue, lexicon, () => true) : -1;
  if (at >= 0) {
    const metas = lexicon.readings(clue.words[at]);
    const heads = metas.filter((meta) => meta.categorie === "Verbe");
    if (heads.some((meta) => slots.has(slotOf(meta)))) return null;
    const finite = has(heads, "base") || has(heads, "third");
    if (several) {
      // `GUIDED VACATIONS`, `STRAY AREAS`: the verb is an adjective, unless its
      // object follows or the word is nothing else (`GOES ON FOOT`).
      const sure = finite && (metas.length === heads.length || answers.length === verbs.length);
      if (!sure && !OBJECT_OPENERS.has(clue.words[at + 1])) return null;
      // `TICKED OFF` for STEAMING: both are adjectives.
      if (!finite && !slots.has("base") && !slots.has("third")) return null;
    } else {
      // An adjective says nothing about the tense (`EMPTY` for ABANDONED), and a
      // noun is a fine clue for an `-ING` one (`WORK` for ACTING).
      if (metas.some((meta) => meta.categorie === "Adjectif qualificatif")) return null;
      if (slots.has("ing") && metas.length > heads.length) return null;
      if (!finite && answers.length > verbs.length) return null;
      if (!finite && !slots.has("base") && !slots.has("third")) return null;
      if (["plural", "singular"].some((slot) => slots.has(slot as Slot) && has(metas, slot as Slot))) return null;
    }
    const answer = verbs[0];
    const head = heads.find((meta) => meta.mode === "infinitive") ?? heads[0];
    return issue(clue, at, head, answer, verbChanges(clue, slotOf(answer)!, lexicon, () => true));
  }

  const plural = slots.has("plural");
  if (plural === slots.has("singular")) return null;
  // A list of examples.
  if (/\bETC\b|\bET AL\b/i.test(text)) return null;
  // A plural after all (`WHEEL OF FORTUNE BUYS`).
  if (plural && has(lexicon.readings(clue.words.at(-1)!), "plural")) return null;
  const changes = plural ? pluralChanges(clue, lexicon) : singularChanges(clue, lexicon);
  const phrase = changes?.size ? nounPhrase(clue, lexicon) : null;
  if (!phrase) return null;
  const head = clue.words[phrase.head];
  if (plural ? MASS.has(head) || FITS_PLURAL.has(head) : FITS_SINGULAR.has(head)) return null;
  const headMeta = lexicon.readings(head).find((meta) => slotOf(meta) === (plural ? "singular" : "plural"));
  const answerMeta = answers.find((meta) => slotOf(meta) === (plural ? "plural" : "singular"));
  if (!headMeta || !answerMeta) return null;
  // An answer that is not counted is fine in the plural: `TALES` for FOLKLORE.
  const counted = lexicon.forms(answerMeta.lemma).some((meta) => slotOf(meta) === "plural");
  if (!plural && (!counted || GROUPS.has(answerMeta.lemma))) return null;
  return issue(clue, phrase.head, headMeta, answerMeta, changes);
}

/** Report the changed words as one span, so the caller can replace them in one go. */
function issue(
  clue: Parsed,
  at: number,
  headMeta: Meta,
  answerMeta: Meta,
  changes: Map<number, string | null> | null
): EnglishIssue {
  if (!changes?.size) return { head: bare(clue.tokens[at]), headMeta, answerMeta };
  const changed = [...changes.keys()].sort((a, b) => a - b);
  const from = changed[0];
  const to = changed.at(-1)! + 1;
  const part: Parsed = { tokens: clue.tokens.slice(from, to), words: clue.words.slice(from, to), tags: null };
  const shifted = new Map([...changes].map(([i, word]) => [i - from, word]));
  return { head: bare(part.tokens.join(" ")), headMeta, answerMeta, expected: bare(render(part, shifted)) };
}
