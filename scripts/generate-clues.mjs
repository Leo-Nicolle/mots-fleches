#!/usr/bin/env node
/**
 * Residue generation: give **every** dictionary word a clue, with a cheap LLM.
 *
 * Phase B left 124 701 French forms with neither a clue of their own nor a
 * spelled lemma to borrow from (`definitions-improvements.md` → C3, and B3 of
 * `definitions/DEFINITIONS-COVERAGE.md`). They are the rare tail — obscure
 * verbs with full paradigms (`BECHEVETER`, `ENGRUMELER`), compounds, odd
 * plurals — so one clue per form is exactly the text a puzzle player needs and
 * no source provides.
 *
 * The pass:
 *
 *   1. **Select** — read the locale zip (`dico.txt`, `definitions.txt`,
 *      `morpho-map.txt`/`morphalou-map.txt`), apply the runtime's own
 *      resolution rule (own clue, then a defined lemma), and keep what resolves
 *      through neither. No human list, no heuristic: it is the same set the
 *      worker fails on.
 *   2. **Order** — by FastText corpus frequency, so `--limit` samples the words
 *      that actually appear in grids first.
 *   3. **Generate** — batches of words per request, JSON mode, thinking off
 *      (`scripts/lib/llm.mjs`), `--max-clues` French *mots fléchés* definitions
 *      per word, `--max-len` characters, agreement with the answer and no
 *      answer leak asked for in the prompt and **enforced** after it.
 *   4. **Validate** — every clue is checked (length, quotes, the answer inside
 *      the clue, duplicates) and the words a batch missed are retried in
 *      further passes. A rejected clue never reaches the file.
 *   5. **Cache** — `.cache/llm-clues/{locale}.jsonl`, one line per word, so a
 *      re-run over the same dictionary makes **zero requests** and the run is
 *      resumable after a crash.
 *   6. **Report + merge** — `--dry-run` measures scope and cost; the default
 *      `--review` writes `definitions.generated.txt` and a report and touches
 *      nothing; `--write-zip` appends the new lines to the zip's
 *      `definitions.txt` (backup first), which is the point where the coverage
 *      becomes 100 %.
 *
 * Nothing else changes: the runtime already renders one line per spelled form,
 * and every generated line is a form's own clue, so no map or client change is
 * needed.
 *
 * Usage:
 *   node scripts/generate-clues.mjs --dry-run                    # scope + cost
 *   node scripts/generate-clues.mjs --limit 200 --words ""      # sample run
 *   node scripts/generate-clues.mjs --limit 200                 # 200 most frequent
 *   node scripts/generate-clues.mjs --write-zip                 # the whole residue
 *
 * Flags:
 *   --locale <key>        zip to complete, `client/public/{key}.zip` (default fr-fr)
 *   --zip <path>          read/write this zip instead (a copy, for a dry rehearsal)
 *   --provider <id>       `deepseek` (default) or `openai`; each provider has its
 *                         own cache/artifact namespace, so two providers can be
 *                         compared on the same words without colliding
 *   --model <id>          default per provider (`deepseek-flash`, `gpt-4o-mini`)
 *   --base-url <url>      OpenAI-compatible endpoint (default per provider)
 *   --api-key <key>       or `DEEPSEEK_API_KEY` / `OPENAI_API_KEY` (never committed)
 *   --batch <n>           words per request (default 20)
 *   --max-clues <n>       definitions per word (default 2)
 *   --max-len <n>         longest definition, in characters (default 40: the
 *                         shipped fr clues run p90 31 / p95 38, and a 32 cap
 *                         only throws away the model's good 33-40 char clues)
 *   --min-len <n>         shortest definition (default 5: "OCÉAN" is a fine clue
 *                         for MER, "RÍO" is not)
 *   --concurrency <n>     requests in flight (default 6)
 *   --style <flat|playful|corpus>  register of the clue list (default flat).
 *                         `playful` asks for one straight definition **and** one
 *                         pun per word; `corpus` injects the style profile
 *                         learned from the dictionary itself
 *                         (`scripts/learn-clue-style.mjs`). Each style defaults
 *                         to its own temperature and length window (see `STYLES`)
 *   --style-profile <path> the profile `--style corpus` injects (default
 *                         `scripts/assets/clue-style.{locale}.md`)
 *   --temperature <x>     default per style: 0.3 flat, 1.0 playful (thinking is
 *                         off, so it applies; DeepSeek accepts 0-2)
 *   --redo                re-ask the words an earlier run generated (its cache
 *                         and `definitions.generated.txt`) and **replace** their
 *                         lines in the zip instead of skipping them — the way a
 *                         style change reaches words that already have a clue
 *   --max-tokens <n>      per request (default 160 × batch)
 *   --attempts <n>        passes over the words a pass missed (default 3)
 *   --limit <n>           only the n most frequent residue words (a cheap sample)
 *   --words <a,b,…>       only these words (their folds are matched)
 *   --words-file <path>   read the word list from a file (one per line, or commas);
 *                         what `compare-clue-providers.mjs` hands to both runs
 *   --force               regenerate even when the cache already has the word
 *   --no-reuse-rejects    do not re-admit clues an earlier report rejected (see
 *                         `recoverRejected`: a tightened-then-relaxed rule can
 *                         turn paid-for text into valid clues for free)
 *   --freq <path|auto|zip|off>  what decides the order the words are generated in:
 *                         a FastText `.vec` corpus (`auto` = ./cc.fr.300.vec.gz
 *                         when present), **`zip`** = the locale's own `freq.bin`
 *                         knowability grades (fallback of `auto`), or `off` for
 *                         the dictionary order. The order only decides which
 *                         words run first and what `--limit` samples.
 *   --freq-limit <n>      corpus lines read for the order (default 200000: the
 *                         order only decides *which* residue words run first)
 *   --cache-dir <dir>     default `.cache/llm-clues`
 *   --out-dir <dir>       default `<cache-dir>/{locale}` (`{locale}.{style}` for
 *                         a non-flat style)
 *   --dry-run             scope + cost estimate; no request, no API key needed
 *   --review              (default) write the files and the report, leave the zip
 *   --write-zip           append the new lines to the zip's definitions.txt (.bak kept)
 *   --include-offensive   also generate clues for the words the app never places
 *                         (`client/src/worker/utils/offensive-words.ts`); they are
 *                         skipped by default, like the words that are not words
 *   --placeholder <text>  a clue for a word the model could not define, so a run
 *                         can reach 100 % anyway (off by default: invented filler
 *                         is worse than a reported gap)
 *   --quiet               no progress output
 *
 * Output: `<out-dir>/definitions.generated.txt` (mergeable lines),
 * `<out-dir>/report.md`, `<out-dir>/report.json`, plus the cache.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  appendFileSync,
  writeFileSync,
  copyFileSync,
} from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import AdmZip from "adm-zip";
import {
  buildSpellings,
  dedupeClues,
  diacritics,
  fold,
  formatDefinitionLine,
  parseClues,
  readCorpusSpellings,
} from "./build-definitions.mjs";
import {
  DEFAULT_BASE_URL,
  DEFAULT_PROVIDER,
  PROVIDERS,
  estimateUsd,
  formatUsd,
  isPeak,
  makeClient,
  pricesFor,
  providerFor,
  resolveApiKey,
} from "./lib/llm.mjs";
import { corpusSystemPrompt } from "./lib/clue-style.mjs";
import { decodeFreq, rankByKnowability } from "./lib/knowability.mjs";
import { offensiveKeys } from "./lib/offensive.mjs";

/**
 * The clue registers. `flat` is one short definition per clue — the register a
 * French *mots fléchés* grid actually uses. `playful` keeps that meaning but
 * adds a pun, and pays for it with a higher temperature and a wider window:
 * the register lives in the prompt, the temperature only decides how far the
 * model wanders from it (DeepSeek accepts 0-2; thinking mode is off, so it
 * applies — `top_p` is fixed at 1.0 for `deepseek-flash` in non-thinking mode).
 *
 * Each style has its own cache and its own prompt version, so switching style
 * never re-bills or re-validates the other one.
 */
export const STYLES = {
  flat: { version: 1, temperature: 0.3, maxLen: 40, label: "définition" },
  playful: { version: 1, temperature: 1.0, maxLen: 45, label: "définition + jeu de mots" },
  // The register the *data* is in: a profile learned from `definitions.txt` by
  // `scripts/learn-clue-style.mjs` (`--style-profile`, default
  // `scripts/assets/clue-style.{locale}.md`). Measured, not guessed.
  corpus: { version: 1, temperature: 0.8, maxLen: 45, label: "style appris sur le corpus" },
};

/**
 * Bump a style's `version` when its prompt or the validation changes meaning, so
 * the cache is invalidated on purpose rather than by side effect (a wording tweak
 * alone does not invalidate it — that would re-bill the whole residue).
 */
export const PROMPT_VERSION = STYLES.flat.version;

/** Why a generated clue was thrown away, shown in the report. */
export const REJECT_REASONS = new Set([
  "empty",
  "not a string",
  "quotes",
  "multiline",
  "too long",
  "too short",
  "no letters",
  "is the answer",
  "contains the answer",
  "contains a form of the answer",
]);

/**
 * Whether a folded key can be an answer at all. `dico.txt` carries scraped
 * artifacts — `FOR30`, `SORRY2004`, `CALL911`, `ROOM222`, `J3`, `KSS!`, the `_`
 * fragments the French source could not spell — and the knowability asset grades
 * some of them *high*, because they were common tokens wherever the grades came
 * from. They are not words: no grid can hold them, and a generated "clue" for
 * them is waste. Keys are folded (letters only when the word is a word).
 */
export function isWordKey(key) {
  return typeof key === "string" && /^[A-ZÀ-ÖØ-ÞŒÆ]{2,24}$/.test(key);
}

/* ─────────────────────────────── parsing ─────────────────────────────── */

/** `dico.txt` is comma-separated, with a few glued newline pairs. */
export function splitDico(text) {
  return String(text)
    .split(/[\n,]/)
    .map((w) => w.trim())
    .filter(Boolean);
}

/**
 * Folded keys that `definitions.txt` defines. The runtime folds the key too, so
 * two lines whose keys fold alike (`NE`, `NÉ`) are one key here — either one
 * makes the grid answer resolvable.
 */
export function parseDefinedKeys(text) {
  const defined = new Set();
  for (const line of String(text).split("\n")) {
    const comma = line.indexOf(",");
    if (comma < 0) continue;
    const key = fold(line.slice(0, comma));
    if (key) defined.add(key);
  }
  return defined;
}

/** Morphology map: folded form → the folded lemmas the map links it to. */
export function parseMorphoMap(text) {
  const formLemmas = new Map();
  for (const line of String(text ?? "").split("\n")) {
    if (!line) continue;
    const cols = line.split("\t");
    if (cols.length < 8) continue;
    const form = fold(cols[0]);
    const lemma = fold(cols[1]);
    if (!form || !lemma) continue;
    const list = formLemmas.get(form);
    if (list) list.add(lemma);
    else formLemmas.set(form, new Set([lemma]));
  }
  return formLemmas;
}

/**
 * The residue: every dictionary form the runtime cannot resolve, mirroring
 * `WordsSearch.getDefinitions` (own clue first, then a defined lemma).
 *
 * @param {object} options
 * @param {string[]} options.words `dico.txt` entries, faithful spelling
 * @param {string} options.definitionsText `definitions.txt`
 * @param {string} [options.morphoMapText] the zip's morphology map
 * @param {Set<string>} [options.skip] folded keys already generated (the cache)
 * @param {string[]} [options.only] restrict to these words (matched by fold)
 * @returns {{residue: {key: string, word: string, spellings: string[]}[], stats: object}}
 */
export function selectResidue({
  words,
  definitionsText,
  morphoMapText = "",
  skip = new Set(),
  excluded = new Set(),
  only = null,
}) {
  const spellings = buildSpellings(words);
  const defined = parseDefinedKeys(definitionsText);
  const formLemmas = parseMorphoMap(morphoMapText);
  const onlySet = only?.length ? new Set(only.map(fold).filter(Boolean)) : null;
  const stats = {
    dicoEntries: words.length,
    forms: 0,
    own: 0,
    viaLemma: 0,
    cached: 0,
    outOfScope: 0,
    notWords: 0,
    offensive: 0,
    residue: 0,
  };
  const residue = [];
  for (const [key, list] of spellings) {
    if (key.length < 2) continue;
    stats.forms++;
    if (!isWordKey(key)) {
      stats.notWords++;
      continue;
    }
    if (excluded.has(key)) {
      stats.offensive++;
      continue;
    }
    if (defined.has(key)) {
      stats.own++;
      continue;
    }
    const lemmas = formLemmas.get(key);
    if (lemmas && [...lemmas].some((lemma) => defined.has(lemma))) {
      stats.viaLemma++;
      continue;
    }
    if (onlySet && !onlySet.has(key)) {
      stats.outOfScope++;
      continue;
    }
    if (skip.has(key)) {
      stats.cached++;
      continue;
    }
    residue.push({ key, word: pickSpelling(list), spellings: list });
  }
  stats.residue = residue.length;
  return { residue, stats };
}

/**
 * The faithful spelling a generated line is keyed with: the most accent-decorated
 * one, then the dictionary's own order. `dico.txt` is the only already-faithful
 * source the locale ships (`À CONTRE-LUMIÈRE`, `AALÉNIEN`), so an ambiguous fold
 * gets the spelling that at least fits the answer's accents.
 */
export function pickSpelling(list) {
  return [...list].sort(
    (a, b) =>
      diacritics(b) - diacritics(a) ||
      b.length - a.length ||
      (list.indexOf(a) - list.indexOf(b))
  )[0];
}

/* ───────────────────────────── the prompt ───────────────────────────── */

/**
 * Per-locale instructions. The register is the whole point: French *mots
 * fléchés* clues are short, capitalised, agreed with the answer and often
 * playful — a Wiktionary gloss ("se dit de…") reads wrong in a grid.
 *
 * The JSON keys stay ASCII so any model quotes them reliably; the example in
 * the prompt is what makes JSON mode produce a parseable object.
 */
export function systemPrompt({ locale = "fr-fr", maxClues = 2, maxLen = 40, style = "flat", profile = "" } = {}) {
  // A profile learned on the data replaces the hand-written register wholesale:
  // the hard rules and the JSON contract live in `corpusSystemPrompt`.
  if (profile) return corpusSystemPrompt({ profile, locale, maxLen, maxClues });
  const shared = `Réponds uniquement par un objet JSON de la forme :
{"definitions":[{"word":"MOT-REPONSE","clues":["DEFINITION 1","DEFINITION 2"]}]}
Chaque mot-réponse fourni doit apparaître une fois, recopié exactement (mêmes accents, mêmes majuscules).`;
  const playful = style === "playful";
  if (locale.startsWith("es")) {
    return `Escribes definiciones de crucigramas en español para un diccionario de juego.

Para cada palabra-respuesta, escribe hasta ${maxClues} definiciones cortas, al estilo de una definición de crucigrama español.

Reglas:
- ${maxLen} caracteres como máximo por definición, en mayúsculas, sin punto final, sin comillas.
- La definición nunca contiene la palabra-respuesta ni una palabra de su familia.
- La definición concuerda con la respuesta en género y número (nombre, adjetivo) y en modo y tiempo (verbo).
- Las definiciones de una misma palabra deben ser distintas: sentido propio, figurado, sinónimo, expresión.
- Si existe un sinónimo exacto de una sola palabra, escríbelo solo: es la definición preferida del diccionario.
- Nada de traducciones, números de acepción ni comentarios.
${playful ? "- Escribe 2 definiciones: la primera el sentido propio, la segunda un juego de palabras o una expresión con doble sentido (un retruécano justo, nunca forzado)." : ""}

${shared}`;
  }
  if (locale.startsWith("en")) {
    return `You write crossword clues for an English puzzle dictionary.

For each answer word, write up to ${maxClues} short clues in the style of a cryptic-free English crossword clue.

Rules:
- At most ${maxLen} characters per clue, uppercase, no full stop, no quotation marks.
- A clue never contains the answer or a word of its family.
- The clue must fit the answer's part of speech and number ("HOUSES" → "DWELLINGS", not "DWELLING").
- The clues for one word must differ: literal sense, figurative sense, synonym, common phrase.
- If an exact one-word synonym exists, write it alone: it is the dictionary's preferred clue.
- No translations, sense numbers or commentary.
${playful ? "- Write 2 clues: the first the literal sense, the second a pun, wordplay or double meaning that still points at the answer (never a forced one)." : ""}

${shared}`;
  }
  if (playful) {
    return `Tu rédiges des définitions de mots fléchés pour un dictionnaire de jeu en français. On attend le ton des bonnes grilles : juste, vif, et volontiers drôle.

On te donne une liste de mots-réponses. Pour CHACUN, écris exactement 2 définitions, dans cet ordre :
1. DÉFINITION — le sens du mot, court et précis (« APRÈS-MIDI » → « PARTIE DU JOUR »).
2. JEU DE MOTS — un calembour, un à-peu-près, un double sens ou une expression détournée, qui reste un indice juste sur le mot. Le registre attendu :
   - AVOCAT → « IL DÉFEND LE FRUIT » (double sens : le fruit / le juriste)
   - RADIS → « IL N'A PAS UN ROND » (l'expression « ne plus avoir un radis »)
   - OIGNON → « IL FAIT PLEURER » (le légume / les larmes)
   - SOURIS → « ELLE FAIT TOURNER L'ORDINATEUR »
   - LUNE → « ELLE A SES QUARTIERS »
   Un jeu de mots faux, forcé ou incompréhensible est pire que pas de jeu de mots : si vraiment aucun ne tient (mot très rare, aucun double sens, pas d'expression), écris à la place une seconde définition fine et différente de la première.

Règles, sans exception :
- ${maxLen} caractères au plus par définition, espaces comprises ; en majuscules ; sans point final ; sans guillemets.
- La définition ne contient JAMAIS le mot-réponse ni un mot de sa famille (on ne définit pas ABALOURDIR par « ABALOURDI », ni CHATTE par « CHATON »).
- La définition s'accorde avec le mot-réponse : un nom féminin pluriel se définit par un groupe nominal féminin pluriel ; un verbe par une phrase verbale au même mode et temps, ou un infinitif ; un adjectif par un adjectif de même genre et nombre.
- Une définition doit se comprendre seule, sans la grille autour : pas d'allusion à une autre case, pas de « comme ci-dessus ».
- Pas de traduction, pas de numéro de sens, pas d'explication, pas d'abréviation savante.

${shared}`;
  }
  return `Tu rédiges des définitions de mots fléchés pour un dictionnaire de jeu en français.

On te donne une liste de mots-réponses. Pour chacun, écris jusqu'à ${maxClues} définitions courtes, comme dans une grille de mots fléchés française.

Règles, sans exception :
- ${maxLen} caractères au plus par définition, espaces comprises ; en majuscules ; sans point final ; sans guillemets.
- La définition ne contient JAMAIS le mot-réponse ni un mot de sa famille (on ne définit pas ABALOURDIR par « ABALOURDI », ni CHATTE par « CHATON »).
- La définition s'accorde avec le mot-réponse : un nom féminin pluriel se définit par un groupe nominal féminin pluriel ; un verbe par une phrase verbale au même mode et temps, ou un infinitif ; un adjectif par un adjectif de même genre et nombre.
- Les définitions d'un même mot doivent être différentes : sens propre, sens figuré, synonyme exact, expression, ou jeu de mots (calembour, à-peu-près). Un bon synonyme est une bonne définition.
- Pas de traduction, pas de numéro de sens, pas d'explication, pas d'abréviation savante : seulement le texte de la définition.

${shared}`;
}

/** The user turn: the numbered answer words, nothing else. */
export function userPrompt({ locale = "fr-fr", words } = {}) {
  const head = locale.startsWith("es")
    ? "Palabras-respuesta"
    : locale.startsWith("en")
      ? "Answer words"
      : "Mots-réponses";
  const tail = locale.startsWith("es")
    ? "Escribe el JSON."
    : locale.startsWith("en")
      ? "Write the JSON."
      : "Écris le JSON.";
  const list = words.map((word, i) => `${i + 1}. ${word}`).join("\n");
  return `${head} (${words.length}) :\n${list}\n\n${tail}`;
}

/** The extra line a retry pass carries, per locale. */
export function retryHint(locale, maxLen) {
  if (locale.startsWith("es")) {
    return `Estas palabras siguen sin definición válida: escribe UNA sola, muy corta (${maxLen} caracteres como máximo, cuéntalos), sin la palabra-respuesta.`;
  }
  if (locale.startsWith("en")) {
    return `These words still have no valid clue: write ONE, very short (at most ${maxLen} characters, count them), without the answer word.`;
  }
  return `Ces mots n'ont toujours pas de définition utilisable : donne UNE seule définition, très courte (${maxLen} caractères au plus, compte-les), sans le mot-réponse.`;
}

/** Both turns, ready for `client.chatJson`. `retry` asks for one shorter clue. */
export function buildMessages({ locale = "fr-fr", words, maxClues = 2, maxLen = 40, style = "flat", profile = "", retry = false }) {
  const user = userPrompt({ locale, words });
  return [
    { role: "system", content: systemPrompt({ locale, maxClues, maxLen, style, profile }) },
    {
      role: "user",
      content: retry ? `${user}\n\n${retryHint(locale, maxLen)}` : user,
    },
  ];
}

/* ──────────────────────────── validation ──────────────────────────── */

/** The letter class of a clue word; accented and ligature letters included. */
const LETTER_WORD = /[A-Za-zÀ-ÖØ-öø-ÿŒœÆæ]+/g;

/**
 * Tidy what a model tends to add, then hand the text to the validators: strip
 * the wrapping guillemets, a trailing full stop, runs of space. Nothing else is
 * rewritten — the clue stays the model's text.
 */
export function normalizeClue(clue) {
  let text = String(clue ?? "")
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .trim();
  text = text.replace(/^[«"“”']+/, "").replace(/[»"“”']+$/, "").trim();
  text = text.replace(/[.\u2026]+$/, "").trim();
  return text;
}

/**
 * Reject a clue the file format or the puzzle tradition cannot take.
 *
 * @param {string} clue raw model text
 * @param {{key: string, maxLen?: number, minLen?: number}} entry the answer
 * @returns {string|null} the reason, or null when the clue is usable
 */
export function validateClue(clue, { key, maxLen = 40, minLen = 5 } = {}) {
  if (typeof clue !== "string") return "not a string";
  const text = normalizeClue(clue);
  if (!text) return "empty";
  if (/["\u201c\u201d]/.test(text)) return "quotes";
  if (/[\n\r\t]/.test(text)) return "multiline";
  if (text.length > maxLen) return "too long";
  if (text.length < minLen) return "too short";
  if ((text.match(LETTER_WORD) ?? []).join("").length < 3) return "no letters";
  const folded = fold(text);
  if (folded === key) return "is the answer";
  const clueWords = text.match(LETTER_WORD) ?? [];
  for (const word of clueWords) {
    const foldedWord = fold(word);
    if (!foldedWord) continue;
    if (foldedWord === key) return "contains the answer";
    if (key.length < 5) continue; // "EAU" inside "BEAUCOUP", "OR" inside "ORAGE"
    // The answer spelled inside a longer clue word ("CHAT" in "CHATON",
    // "PETIT" in "PETITE"): the whole answer is visible, so it is a leak.
    if (foldedWord.startsWith(key)) return "contains the answer";
    // A clue word that is the *base* of the answer is not a leak — it is how
    // French defines a derived word: "CHRISTOLOGIQUE" → "RELATIF AU CHRIST",
    // "GRAINETTE" → "PETITE GRAINE", "CASTILLONNAIS" → "HABITANT DE CASTILLON".
    // It only leaks when the base already covers most of the answer, i.e. when
    // it is the answer carrying an inflectional ending: "ABALOURDI" for
    // ABALOURDIR, "COTE" for CÔTÉE.
    if (
      foldedWord.length >= 5 &&
      key.startsWith(foldedWord) &&
      foldedWord.length * 5 >= key.length * 4
    ) {
      return "contains a form of the answer";
    }
  }
  return null;
}

/**
 * The key a model's echo of the answer word folds to. Models punctuate it
 * (`« BÊCHEVETER »`, `- BECHEVETER:`), so the echo is cleaned before the fold;
 * the answer we actually store is still the dictionary's spelling.
 */
export function answerKey(value) {
  return fold(String(value ?? "").replace(/[^\p{L}\s'-]/gu, ""));
}

/** The `definitions` array of an answer, tolerating its common aliases. */
export function parsePayload(value) {
  const raw = Array.isArray(value)
    ? value
    : value?.definitions ?? value?.words ?? value?.items ?? value?.results;
  if (!Array.isArray(raw)) return [];
  const items = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const word = item.word ?? item.mot ?? item.answer;
    const clues = item.clues ?? item.definitions ?? item.clue ?? item.defs;
    if (typeof word !== "string") continue;
    const list = Array.isArray(clues) ? clues : typeof clues === "string" ? [clues] : [];
    items.push({ word, clues: list });
  }
  return items;
}

/**
 * Match a batch answer to the words that were asked for, keep the usable clues
 * and say exactly why the others were dropped.
 *
 * @returns {{accepted: Map<string, string[]>, rejected: object[], missing: string[], unknown: string[]}}
 */
export function applyPayload({ value, batch, maxClues = 2, maxLen = 40, minLen = 5 }) {
  const byKey = new Map(batch.map((entry) => [entry.key, entry]));
  const accepted = new Map();
  const rejected = [];
  const unknown = [];
  const missing = new Set(batch.map((entry) => entry.key));
  for (const item of parsePayload(value)) {
    const key = answerKey(item.word);
    if (!byKey.has(key)) {
      if (key) unknown.push(key);
      continue;
    }
    const clues = [];
    const seen = new Set();
    for (const raw of item.clues) {
      const reason = validateClue(raw, { key, maxLen, minLen });
      if (reason) {
        rejected.push({ key, clue: String(raw).slice(0, 80), reason });
        continue;
      }
      const text = normalizeClue(raw);
      const folded = fold(text);
      if (seen.has(folded)) continue;
      seen.add(folded);
      clues.push(text);
    }
    if (!clues.length) continue;
    accepted.set(key, clues.slice(0, maxClues));
    missing.delete(key);
  }
  return { accepted, rejected, missing: [...missing], unknown };
}

/**
 * Re-admit the clues a previous run *rejected*, for the words still in scope.
 *
 * The validation rules are the only judge of a clue, and they move: the first
 * full run rejected 3 500 clues as "contains a form of the answer" that were
 * in fact the standard way to define a derived word (`GRAINETTE` → « PETITE
 * GRAINE »). That text is already written and paid for, so a report is a cache
 * of rejects: whatever passes *now* is admitted without a request.
 *
 * @param {object} options
 * @param {{key: string, clue: string, reason: string}[]} options.rejected the
 *   previous `report.json`'s `rejected` list
 * @param {{key: string}[]} options.entries the words still in scope
 * @returns {Map<string, string[]>} folded key → the clues to keep
 */
export function recoverRejected({ rejected, entries, maxClues = 2, maxLen = 40, minLen = 5 }) {
  const byKey = new Map();
  for (const item of rejected ?? []) {
    if (!item || typeof item.key !== "string" || typeof item.clue !== "string") continue;
    const key = fold(item.key);
    if (!key) continue;
    const list = byKey.get(key);
    if (list) list.push(item.clue);
    else byKey.set(key, [item.clue]);
  }
  const recovered = new Map();
  for (const entry of entries) {
    const candidates = byKey.get(entry.key);
    if (!candidates) continue;
    const clues = [];
    const seen = new Set();
    for (const clue of candidates) {
      if (validateClue(clue, { key: entry.key, maxLen, minLen }) !== null) continue;
      const text = normalizeClue(clue);
      const folded = fold(text);
      if (seen.has(folded)) continue;
      seen.add(folded);
      clues.push(text);
      if (clues.length >= maxClues) break;
    }
    if (clues.length) recovered.set(entry.key, clues);
  }
  return recovered;
}

/* ──────────────────────── cache and file output ──────────────────────── */

/**
 * The cache file of a provider + style combination.
 *
 * `deepseek/flat` keeps the historical name (`.cache/llm-clues/{locale}.jsonl`,
 * where the first full run lives) and `deepseek` keeps `{locale}.{style}.jsonl`,
 * so switching style or provider never orphans a paid run. Any other provider
 * appends its id: `{locale}.corpus.gpt-4o-mini.jsonl` — which is what makes a
 * provider comparison two files instead of one overwritten one.
 */
export function cachePathFor({ cacheDir, locale, style = "flat", provider = DEFAULT_PROVIDER }) {
  const parts = [locale];
  if (style !== "flat") parts.push(style);
  if (provider !== DEFAULT_PROVIDER) parts.push(provider);
  return path.join(cacheDir, `${parts.join(".")}.jsonl`);
}

/** The artifact directory of a provider + style combination (same rule). */
export function outDirFor({ cacheDir, locale, style = "flat", provider = DEFAULT_PROVIDER }) {
  const parts = [locale];
  if (style !== "flat") parts.push(style);
  if (provider !== DEFAULT_PROVIDER) parts.push(provider);
  return path.join(cacheDir, parts.join("."));
}

/** One cache line. `v` invalidates on purpose (see {@link PROMPT_VERSION}). */
export function cacheLine({ key, word, clues, style = "flat", version = STYLES[style]?.version ?? PROMPT_VERSION }) {
  return JSON.stringify({ key, word, clues, style, v: version, at: new Date().toISOString() });
}

/**
 * Read the cache, keeping the last record per word and dropping clues that no
 * longer pass validation (the options may have tightened since they were
 * generated). A record with nothing left is dropped, so the word is re-asked.
 */
export function parseCache(text, { maxLen = 40, minLen = 5, version = PROMPT_VERSION } = {}) {
  const records = new Map();
  for (const line of String(text ?? "").split("\n")) {
    if (!line.trim()) continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (!record || typeof record.key !== "string") continue;
    if (version !== null && record.v !== version) continue;
    const key = fold(record.key);
    if (!key) continue;
    const clues = (Array.isArray(record.clues) ? record.clues : [])
      .filter((clue) => validateClue(clue, { key, maxLen, minLen }) === null)
      .map(normalizeClue);
    if (!clues.length) continue;
    records.set(key, { key, word: String(record.word ?? record.key), clues });
  }
  return records;
}

/** Sort cache entries by folded key, so two runs write identical bytes. */
export function sortedEntries(entries) {
  return [...entries].sort((a, b) => a.key.localeCompare(b.key));
}

/** The generated lines, in the `definitions.txt` format. */
export function formatGenerated(entries) {
  return sortedEntries(entries)
    .map((entry) => formatDefinitionLine(entry.word, dedupeClues(entry.clues)))
    .join("\n");
}

/**
 * Append the generated lines to a `definitions.txt`, skipping any key the file
 * already defines (two lines that fold alike would be merged by the runtime, and
 * a second run must be a no-op).
 *
 * @returns {{text: string, added: number, skipped: number, keys: string[]}}
 */
export function mergeGenerated({ definitionsText, entries, replace = null }) {
  const replaceKeys = replace instanceof Set ? replace : new Set(replace ?? []);
  // A re-asked word replaces its own earlier line, fold by fold: the lines we
  // wrote are the only ones a replace key can match (residue keys had no line in
  // the source), so no source clue is ever dropped here.
  let body = String(definitionsText);
  let replaced = 0;
  if (replaceKeys.size) {
    const kept = [];
    for (const line of body.split("\n")) {
      const comma = line.indexOf(",");
      if (comma >= 0 && replaceKeys.has(fold(line.slice(0, comma)))) {
        replaced++;
        continue;
      }
      kept.push(line);
    }
    body = kept.join("\n");
  }
  const defined = parseDefinedKeys(body);
  const seen = new Set();
  const lines = [];
  const keys = [];
  let skipped = 0;
  for (const entry of sortedEntries(entries)) {
    if (defined.has(entry.key) || seen.has(entry.key)) {
      skipped++;
      continue;
    }
    seen.add(entry.key);
    keys.push(entry.key);
    lines.push(formatDefinitionLine(entry.word, dedupeClues(entry.clues)));
  }
  body = body.replace(/\s*$/, "");
  const text = lines.length ? `${body}\n${lines.join("\n")}\n` : `${body}\n`;
  return { text, added: lines.length, skipped, replaced, keys };
}

/** Split a list in fixed-size chunks (`[]` for an empty list). */
export function chunk(list, size) {
  const chunks = [];
  for (let i = 0; i < list.length; i += size) chunks.push(list.slice(i, i + size));
  return chunks;
}

/** The rows a `definitions.generated.txt` holds: `{key, word, clues}`. */
export function parseGeneratedRows(text) {
  const rows = [];
  for (const line of String(text ?? "").split("\n")) {
    const comma = line.indexOf(",");
    if (comma < 0) continue;
    const word = line.slice(0, comma).trim().normalize("NFC");
    const key = fold(word);
    if (!key) continue;
    const clues = parseClues(line.slice(comma + 1)).map((clue) => clue.trim()).filter(Boolean);
    if (clues.length) rows.push({ key, word, clues });
  }
  return rows;
}

/** Folded keys a `definitions.generated.txt` holds. */
export function parseGeneratedKeys(text) {
  const keys = new Set();
  for (const line of String(text ?? "").split("\n")) {
    const comma = line.indexOf(",");
    if (comma < 0) continue;
    const key = fold(line.slice(0, comma));
    if (key) keys.add(key);
  }
  return keys;
}

/**
 * The words a `--redo` run re-asks: dictionary forms this generator already
 * wrote a line for (`generatedKeys`), joined back to their faithful spelling.
 */
export function selectRedo({ words, generatedKeys, only = null, excluded = new Set() }) {
  const spellings = buildSpellings(words);
  const onlySet = only?.length ? new Set(only.map(fold).filter(Boolean)) : null;
  const entries = [];
  for (const [key, list] of spellings) {
    if (key.length < 2 || !isWordKey(key) || excluded.has(key) || !generatedKeys.has(key)) continue;
    if (onlySet && !onlySet.has(key)) continue;
    entries.push({ key, word: pickSpelling(list), spellings: list });
  }
  return entries;
}

/**
 * Rough token estimate, for the `--dry-run` budget line only. `profileChars` is
 * the learned-style profile, which rides in every request (≈3.6 chars/token).
 */
export function estimateTokens(wordCount, { maxClues = 2, maxLen = 40, batch = 20, profileChars = 0 } = {}) {
  const requests = Math.ceil(wordCount / batch);
  const system = 320 + Math.round(profileChars / 3.6); // one system prompt per request
  const perWordIn = 9; // the numbered word, ~2.5 letters/token
  const perWordOut = maxClues * (maxLen / 3.2) + 12; // JSON overhead per word
  return {
    requests,
    promptTokens: Math.round(requests * system + wordCount * perWordIn),
    completionTokens: Math.round(wordCount * perWordOut),
  };
}

/* ─────────────────────────── the run ─────────────────────────── */

/** Minimal `--flag value` / `--flag` argument reader. */
export function parseArgs(argv) {
  const flags = new Map();
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) {
      rest.push(arg);
      continue;
    }
    const name = arg.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) flags.set(name, true);
    else {
      flags.set(name, next);
      i++;
    }
  }
  return { flags, rest };
}

/** Run `worker` over `items` with at most `concurrency` in flight. */
export async function runPool(items, worker, concurrency) {
  let cursor = 0;
  let failure = null;
  const runners = Array.from(
    { length: Math.max(1, Math.min(concurrency, items.length)) },
    async () => {
      while (!failure) {
        const index = cursor++;
        if (index >= items.length) return;
        try {
          await worker(items[index], index);
        } catch (error) {
          // Stop starting new work as soon as one task fails; the caller
          // re-throws and decides what to keep (the cache is already written).
          failure = error;
        }
      }
    }
  );
  await Promise.all(runners);
  if (failure) throw failure;
}

/** Human-readable bytes. */
function mb(bytes) {
  return `${(bytes / 1048576).toFixed(2)} MB`;
}

/** Locale-independent line: `- 12 345 mots — 28.3 %`. */
function pct(part, total) {
  return total ? `${((100 * part) / total).toFixed(1)} %` : "—";
}

async function main() {
  const started = Date.now();
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const { flags } = parseArgs(process.argv.slice(2));
  const get = (name, fallback) => (flags.has(name) ? flags.get(name) : fallback);
  const number = (name, fallback) => Number(get(name, fallback));

  const locale = String(get("locale", "fr-fr"));
  const provider = String(get("provider", DEFAULT_PROVIDER));
  const providerInfo = PROVIDERS[provider];
  if (!providerInfo) {
    console.error(
      `--provider must be one of ${Object.keys(PROVIDERS).join(", ")} (got "${provider}")`
    );
    process.exit(1);
  }
  const model = String(get("model", providerInfo.defaultModel));
  const baseUrl = String(get("base-url", DEFAULT_BASE_URL));
  const style = String(get("style", "flat"));
  if (!STYLES[style]) {
    console.error(`--style must be one of ${Object.keys(STYLES).join(", ")} (got "${style}")`);
    process.exit(1);
  }
  const preset = STYLES[style];
  const batchSize = Math.max(1, number("batch", 20));
  const maxClues = Math.max(1, number("max-clues", 2));
  const maxLen = Math.max(8, number("max-len", preset.maxLen));
  const minLen = Math.max(1, number("min-len", 5));
  const concurrency = Math.max(1, number("concurrency", 6));
  const temperature = number("temperature", preset.temperature);
  const maxTokens = Math.max(256, number("max-tokens", batchSize * 160));
  const attempts = Math.max(1, number("attempts", 3));
  const limit = flags.has("limit") ? Math.max(0, number("limit", 0)) : null;
  const freqLimit = Math.max(1, number("freq-limit", 200000));
  const timeoutMs = Math.max(1000, number("timeout", 180000));
  const dryRun = flags.has("dry-run");
  const writeZip = flags.has("write-zip");
  const force = flags.has("force");
  const redo = flags.has("redo");
  const quiet = flags.has("quiet");
  const placeholder = typeof get("placeholder", "") === "string" ? get("placeholder", "").trim() : "";
  const cacheDir = path.resolve(root, String(get("cache-dir", ".cache/llm-clues")));
  // One artifact directory per register, so a playful run does not overwrite the
  // flat run's report (which is also the reject cache for `--reuse-rejects`).
  const outDir = path.resolve(
    root,
    String(get("out-dir", outDirFor({ cacheDir, locale, style, provider })))
  );
  const cachePath = cachePathFor({ cacheDir, locale, style, provider });
  let profile = "";
  let profilePath = "";
  if (style === "corpus") {
    profilePath = path.resolve(
      root,
      String(get("style-profile", path.join("scripts/assets", `clue-style.${locale}.md`)))
    );
    if (!existsSync(profilePath)) {
      console.error(
        `no style profile at ${path.relative(root, profilePath)}\n` +
          `build it first (one deterministic pass, then an optional model reading):\n` +
          `  node scripts/learn-clue-style.mjs\n` +
          `  DEEPSEEK_API_KEY=… node scripts/learn-clue-style.mjs --refine`
      );
      process.exit(1);
    }
    profile = readFileSync(profilePath, "utf8");
  }
  const wordsFile = typeof get("words-file", "") === "string" ? get("words-file", "") : "";
  const only = [
    ...(typeof get("words", "") === "string" ? String(get("words", "")).split(",") : []),
    ...(wordsFile && existsSync(path.resolve(root, wordsFile))
      ? readFileSync(path.resolve(root, wordsFile), "utf8").split(/[\n,]/)
      : []),
  ]
    .map((word) => word.trim())
    .filter(Boolean);

  const zipPath = path.resolve(root, String(get("zip", path.join("client/public", `${locale}.zip`))));
  if (!existsSync(zipPath)) {
    console.error(`no ${zipPath} — pass --locale of a locale that ships a zip`);
    process.exit(1);
  }
  if (placeholder && /["\n]/.test(placeholder)) {
    console.error(`--placeholder must not contain a quote or a newline`);
    process.exit(1);
  }

  const zip = new AdmZip(zipPath);
  const dicoEntry = zip.getEntry("dico.txt");
  const defsEntry = zip.getEntry("definitions.txt");
  if (!dicoEntry || !defsEntry) {
    console.error(`no dico.txt/definitions.txt in ${zipPath}`);
    process.exit(1);
  }
  const morphoEntry = zip.getEntry("morpho-map.txt") ?? zip.getEntry("morphalou-map.txt");
  const words = splitDico(zip.readAsText(dicoEntry));
  const definitionsText = zip.readAsText(defsEntry);
  const morphoMapText = morphoEntry ? zip.readAsText(morphoEntry) : "";

  mkdirSync(outDir, { recursive: true });
  // The cache is appended to as words are accepted, so its directory has to
  // exist before the first request, not after the run.
  mkdirSync(cacheDir, { recursive: true });

  const cache = new Map();
  if (existsSync(cachePath)) {
    const cached = parseCache(readFileSync(cachePath, "utf8"), {
      maxLen,
      minLen,
      version: preset.version,
    });
    for (const [key, entry] of cached) {
      if (!force) cache.set(key, entry);
    }
  }
  const cacheFromEarlier = cache.size;

  // The words the app never places are not worth a request (the machine will
  // not put them in a grid); `--include-offensive` restores the old scope.
  const excluded = flags.has("include-offensive") ? new Set() : offensiveKeys(locale);
  let { residue, stats } = selectResidue({
    words,
    definitionsText,
    morphoMapText,
    skip: new Set(cache.keys()),
    excluded,
    only,
  });

  // `--redo` re-asks what *we* wrote, not what is missing: the words whose line
  // this generator is responsible for (this style's cache, the flat cache of the
  // first run, and the last definitions.generated.txt).
  let redoEntries = [];
  if (redo) {
    const generatedKeys = new Set(cache.keys());
    for (const candidate of [
      path.join(cacheDir, `${locale}.jsonl`),
      cachePath,
      path.join(outDir, "definitions.generated.txt"),
    ]) {
      if (!existsSync(candidate)) continue;
      const text = readFileSync(candidate, "utf8");
      const keys = candidate.endsWith(".jsonl")
        ? parseCache(text, { maxLen: 1000, minLen: 1, version: null }).keys()
        : parseGeneratedKeys(text);
      for (const key of keys) generatedKeys.add(key);
    }
    // A word already written in this style is left alone, so repeating
    // `--limit N` walks the frequency-ordered head in chunks instead of
    // re-buying the same N words. `--force` re-asks them (a new temperature).
    const alreadyInStyle = force ? new Set() : new Set(cache.keys());
    redoEntries = selectRedo({ words, generatedKeys, only, excluded }).filter(
      (entry) => !alreadyInStyle.has(entry.key)
    );
    if (!redoEntries.length) {
      const known = generatedKeys.size;
      // Say how many of the words *this run asked for* are already covered: the
      // global count is not what the operator is looking at.
      const asked = only.length ? `the ${only.length} word(s) --words asked for` : "every generated word";
      console.error(
        known
          ? `--redo: ${asked} already has a "${style}" clue here; ` +
            `pass --force to re-ask ${only.length ? "them" : "all " + known + " of them"}`
          : `--redo found nothing to re-ask: no generated line for this locale in ${cacheDir} or ${outDir}`
      );
      process.exit(1);
    }
  }

  const residueBeforeRecovery = residue.length;
  // Re-admit what an earlier report rejected but the current rules accept: the
  // model already wrote it, so the words cost nothing this time.
  let recovered = new Map();
  const previousReportPath = path.join(outDir, "report.json");
  if (!force && !redo && !flags.has("no-reuse-rejects") && existsSync(previousReportPath)) {
    try {
      const previous = JSON.parse(readFileSync(previousReportPath, "utf8"));
      if (previous.promptVersion === PROMPT_VERSION && Array.isArray(previous.rejected)) {
        recovered = recoverRejected({
          rejected: previous.rejected,
          entries: residue,
          maxClues,
          maxLen,
          minLen,
        });
        const byKey = new Map(residue.map((entry) => [entry.key, entry]));
        for (const [key, clues] of recovered) {
          const entry = byKey.get(key);
          if (!entry) continue;
          const record = { key, word: entry.word, clues };
          cache.set(key, record);
          appendFileSync(
            cachePath,
            `${cacheLine({ ...record, style, version: preset.version })}\n`
          );
        }
        if (recovered.size) {
          residue = residue.filter((entry) => !recovered.has(entry.key));
          if (!quiet) {
            process.stderr.write(
              `re-admis ${recovered.size} mots rejetés par un rapport précédent (aucune requête)\n`
            );
          }
        }
      }
    } catch {
      // a truncated report is not worth failing a paid run over
    }
  }

  // Order by frequency: the ~500 frequent residue words matter in real grids,
  // the tail does not — `--limit` is meant to sample the useful part.
  let freqPath = String(get("freq", "auto"));
  const rank = new Map();
  // The order only picks which words run first (and what --limit samples), so a
  // plain --dry-run does not pay for the corpus read.
  const needOrder = !dryRun || limit !== null;
  const zipHasFreq = Boolean(zip.getEntry("freq.bin"));
  if (freqPath === "auto") {
    // The French corpus only orders French; every other locale falls back to the
    // zip's own knowability grades (`freq.bin`), which is what the app grades
    // words by — an alphabetical order would sample `AA…` words and nothing else.
    const frCorpus = path.join(root, "cc.fr.300.vec.gz");
    freqPath = locale.startsWith("fr") && existsSync(frCorpus) ? frCorpus : zipHasFreq ? "zip" : "off";
  }
  if (needOrder && freqPath !== "off") {
    const wanted = redo ? redoEntries : residue;
    if (freqPath === "zip" || freqPath === "auto") {
      const grades = decodeFreq(zip.getEntry("freq.bin")?.getData());
      if (!grades) {
        console.error(`--freq zip: ${zipPath} has no usable freq.bin (use --freq off)`);
        process.exit(1);
      }
      for (const [key, value] of rankByKnowability(words, grades)) rank.set(key, value);
      if (!quiet) process.stderr.write(`${rank.size} of ${wanted.length} words ranked by the zip's freq.bin\n`);
    } else {
      if (!existsSync(freqPath)) {
        console.error(`--freq ${freqPath} does not exist (use --freq off for the dictionary order)`);
        process.exit(1);
      }
      if (!quiet) process.stderr.write(`reading the corpus order from ${path.basename(freqPath)}… `);
      const corpus = await readCorpusSpellings(
        freqPath,
        new Set(wanted.map((entry) => entry.key)),
        freqLimit * (redo ? 4 : 1) // the generated words are the frequent ones
      );
      for (const [key, list] of corpus) {
        rank.set(key, Math.min(...list.map((entry) => entry.rank)));
      }
      if (!quiet) process.stderr.write(`${rank.size} of ${wanted.length} ranked\n`);
    }
  }
  const order = (entry) => rank.get(entry.key) ?? Number.POSITIVE_INFINITY;
  const queue = redo ? redoEntries : residue;
  queue.sort((a, b) => order(a) - order(b) || a.key.localeCompare(b.key));
  const targets = limit === null ? queue : queue.slice(0, limit);

  const estimate = estimateTokens(targets.length, {
    maxClues,
    maxLen,
    batch: batchSize,
    profileChars: profile.length,
  });
  const rates = pricesFor(model, { peak: isPeak(new Date(), provider) });
  const estimatedCost = rates
    ? (estimate.promptTokens * rates.input + estimate.completionTokens * rates.output) / 1_000_000
    : null;

  const header = [
    `locale:            ${locale}`,
    `provider:          ${providerInfo.label} · ${model}`,
    `style:             ${style} (${preset.label}), temperature ${temperature}` +
      (redo ? `, --redo ${targets.length} words this generator wrote` : ""),
    `dico.txt:          ${stats.dicoEntries} entries → ${stats.forms} folded forms`,
    `own clues:         ${stats.own} (${pct(stats.own, stats.forms)})`,
    `defined lemma:     ${stats.viaLemma} (${pct(stats.viaLemma, stats.forms)})`,
    `already generated: ${stats.cached}${cacheFromEarlier ? ` (cache: ${cacheFromEarlier} words)` : ""}` +
      (recovered.size ? ` + ${recovered.size} re-admitted from the last report` : ""),
    ...(stats.notWords
      ? [`not words:         ${stats.notWords} dico entries (digits, symbols, fragments) — never generated`]
      : []),
    ...(stats.offensive
      ? [`not placed:        ${stats.offensive} words the app never places (--include-offensive to include)`]
      : []),
    `residue:           ${redo ? `${residueBeforeRecovery} (not touched: --redo)` : `${residueBeforeRecovery} (${pct(residueBeforeRecovery, stats.forms)})`}` +
      (only.length ? ` — restricted to --words (${targets.length} in scope)` : ""),
    `this run:          ${targets.length} words, ${estimate.requests} requests, ` +
      `~${(estimate.promptTokens / 1e6).toFixed(2)}M in / ${(estimate.completionTokens / 1e6).toFixed(2)}M out tokens, ` +
      `${formatUsd(estimatedCost)}` +
        (rates ? (providerInfo.peakPricing ? (isPeak(new Date(), provider) ? " (peak rates)" : " (off-peak rates)") : " (list rates)") : " (price unknown)"),
    ...(profilePath
      ? [`profile:           ${path.relative(root, profilePath)} (${profile.length} chars)`]
      : []),
    `files:             ${cachePath}, ${outDir}/{definitions.generated.txt,report.md}` +
      (writeZip ? `, ${zipPath}` : " (zip untouched: pass --write-zip to merge)"),
  ].join("\n");
  console.log(header);

  if (dryRun) {
    if (limit !== null && !quiet) {
      console.log(`\nfirst words: ${targets.slice(0, 25).map((entry) => entry.word).join(", ")}`);
    }
    return;
  }
  if (!targets.length && !writeZip) {
    console.log("nothing to generate: every word already resolves (or is cached).");
    return;
  }
  if (!targets.length) {
    // `--write-zip` with a warm cache: the missing words are already generated,
    // they just are not in *this* zip yet. Merge them without a single request.
    console.log("nothing to generate: merging the cached lines into the zip.");
  }

  const client = targets.length
    ? makeClient({
        apiKey: resolveApiKey({ provider, explicit: String(get("api-key", "") || "") }),
        provider,
        model,
        baseUrl: typeof get("base-url", "") === "string" && get("base-url", "") ? get("base-url", "") : providerInfo.baseUrl,
        temperature,
        maxTokens,
        timeoutMs,
      })
    : null;
  const usage = { promptTokens: 0, completionTokens: 0, cachedTokens: 0 };
  const rejected = [];
  const unknown = [];
  const failedBatches = [];
  let acceptedThisRun = 0;
  let cluesThisRun = 0;
  let requests = 0;
  const done = new Set();
  let pending = targets.slice();

  const progress = () => {
    const line =
      `[${done.size}/${targets.length} mots] ${acceptedThisRun} mots clés (${cluesThisRun} définitions), ` +
      `${(usage.promptTokens / 1e6).toFixed(2)}M in / ${(usage.completionTokens / 1e6).toFixed(2)}M out, ` +
      `${formatUsd(estimateUsd(model, usage))}, ${rejected.length} rejets`;
    process.stderr.write(`${line}\n`);
  };

  let aborted = null;
  try {
    for (let attempt = 1; attempt <= attempts && pending.length; attempt++) {
      const size = attempt === 1 ? batchSize : Math.min(batchSize, 8);
      if (!quiet) {
        process.stderr.write(`pass ${attempt}/${attempts}: ${pending.length} mots, lots de ${size}\n`);
      }
      const batches = chunk(pending, size);
      let index = 0;
      await runPool(
        batches,
        async (batch) => {
          const messages = buildMessages({
            locale,
            words: batch.map((entry) => entry.word),
            maxClues,
            maxLen,
            style,
            profile,
            retry: attempt > 1,
          });
          let result;
          try {
            result = await client.chatJson({ messages });
          } catch (error) {
            if (error?.fatal) throw error;
            failedBatches.push({
              words: batch.map((entry) => entry.word),
              error: String(error?.message ?? error).slice(0, 300),
            });
            index++;
            return;
          }
          requests++;
          usage.promptTokens += result.usage.promptTokens;
          usage.completionTokens += result.usage.completionTokens;
          usage.cachedTokens += result.usage.cachedTokens;
          const applied = applyPayload({
            value: result.value,
            batch,
            maxClues,
            maxLen,
            minLen,
          });
          for (const [key, clues] of applied.accepted) {
            const entry = batch.find((candidate) => candidate.key === key);
            if (!entry) continue;
            const record = { key, word: entry.word, clues };
            cache.set(key, record);
            // Append as we go: a crash or a spent budget keeps every word
            // already paid for.
            appendFileSync(
              cachePath,
              `${cacheLine({ ...record, style, version: preset.version })}\n`
            );
            done.add(key);
            acceptedThisRun++;
            cluesThisRun += clues.length;
          }
          rejected.push(...applied.rejected);
          unknown.push(...applied.unknown);
          index++;
          if (!quiet && (index % 20 === 0 || index === batches.length)) progress();
        },
        concurrency
      );
      pending = pending.filter((entry) => !cache.has(entry.key));
    }
  } catch (error) {
    // A fatal provider error (bad key, no balance) still leaves the cache and a
    // report behind; only the zip is left alone.
    aborted = error;
  }

  const leftovers = pending.filter((entry) => !cache.has(entry.key));
  const placeholders = [];
  if (placeholder) {
    for (const entry of leftovers) {
      const reason = validateClue(placeholder, { key: entry.key, maxLen, minLen });
      if (reason) {
        console.error(`--placeholder "${placeholder}" is not a usable clue (${reason})`);
        break;
      }
      placeholders.push({ key: entry.key, word: entry.word, clues: [placeholder] });
    }
  }

  const entries = [...cache.values(), ...placeholders];
  const generatedText = formatGenerated(entries);
  writeFileSync(path.join(outDir, "definitions.generated.txt"), `${generatedText}\n`);

  const merged = mergeGenerated({ definitionsText, entries, replace: redo ? done : null });
  const after = stats.own + stats.viaLemma + merged.added;
  const coverageBefore = pct(stats.own + stats.viaLemma, stats.forms);
  const coverageAfter = pct(after, stats.forms);

  const reasonCounts = new Map();
  for (const item of rejected) reasonCounts.set(item.reason, (reasonCounts.get(item.reason) ?? 0) + 1);
  const cost = estimateUsd(model, usage);
  const lines = [
    `# Clues generated — ${locale} (${new Date().toISOString().slice(0, 10)})`,
    "",
    `Provider \`${provider}\` · model \`${model}\`, style \`${style}\` (${preset.label}), prompt v${preset.version}, ` +
      `temperature ${temperature}, up to ${maxClues} clues ≤ ${maxLen} chars per word.` +
      (redo ? ` Re-asked ${targets.length} generated words (\`--redo\`).` : ""),
    "",
    "| | |",
    "|---|---|",
    `| dictionary forms | ${stats.forms} |`,
    `| … not words (never generated) | ${stats.notWords} |`,
    `| … not placed by the app (skipped) | ${stats.offensive} |`,
    `| own clues | ${stats.own} (${pct(stats.own, stats.forms)}) |`,
    `| resolved by a lemma | ${stats.viaLemma} (${pct(stats.viaLemma, stats.forms)}) |`,
    `| **residue** | **${residue.length}** (${pct(residue.length, stats.forms)}) |`,
    `| generated in this run | ${acceptedThisRun} words (${requests} requests) |` +
      (redo ? `\n| words re-asked (--redo) | ${targets.length} |\n| lines replaced in the zip | ${merged.replaced} |` : ""),
    `| from the cache, earlier runs | ${stats.cached} |`,
    `| re-admitted from an earlier report | ${recovered.size} |`,
    `| placeholders (--placeholder) | ${placeholders.length} |`,
    `| **coverage before** | ${coverageBefore} |`,
    `| **coverage after** (lines to merge: ${merged.added}) | **${coverageAfter}** |`,
    `| tokens | ${(usage.promptTokens / 1e6).toFixed(2)}M in (${(usage.cachedTokens / 1e6).toFixed(2)}M cached) / ${(usage.completionTokens / 1e6).toFixed(2)}M out |`,
    `| estimated cost | ${formatUsd(cost)} (${providerInfo.label}, informational) |`,
    `| wall clock | ${((Date.now() - started) / 1000).toFixed(0)} s |`,
    "",
  ];
  if (reasonCounts.size) {
    lines.push("## Rejected clues", "", ...[...reasonCounts].map(([reason, count]) => `- ${reason}: ${count}`), "");
  }
  if (unknown.length) {
    lines.push(
      `## ${unknown.length} words the model added on its own (ignored)`,
      "",
      `- ${[...new Set(unknown)].slice(0, 40).join(", ")}`,
      ""
    );
  }
  if (failedBatches.length) {
    lines.push(
      `## Failed requests (${failedBatches.length})`,
      "",
      ...failedBatches.slice(0, 20).map((item) => `- ${item.error} — ${item.words.slice(0, 8).join(", ")}…`),
      ""
    );
  }
  if (leftovers.length) {
    lines.push(
      `## Still without a clue (${leftovers.length})${placeholder ? " — placeholders written" : ""}`,
      "",
      leftovers.slice(0, 120).map((entry) => entry.word).join(", "),
      "",
      placeholder
        ? "Writing placeholders is a deliberate filler; the next run (without --force) retries them."
        : "Re-run without --force (cached words cost nothing) to retry only these; `--attempts` raises the retry count.",
      ""
    );
  }
  if (merged.skipped) {
    lines.push(
      `> ${merged.skipped} generated keys were already defined in the zip and were not written.`,
      ""
    );
  }
  const reportText = `${lines.join("\n")}\n`;
  writeFileSync(path.join(outDir, "report.md"), reportText);
  writeFileSync(
    path.join(outDir, "report.json"),
    `${JSON.stringify(
      {
        locale,
        provider,
        model,
        style,
        temperature,
        redo,
        promptVersion: preset.version,
        stats,
        residue: residue.length,
        targets: targets.length,
        acceptedThisRun,
        requests,
        rejected,
        unknown: [...new Set(unknown)],
        failedBatches,
        leftovers: leftovers.map((entry) => entry.word),
        placeholders: placeholders.map((entry) => entry.word),
        merged: { added: merged.added, skipped: merged.skipped, replaced: merged.replaced },
        coverage: { before: coverageBefore, after: coverageAfter },
        usage,
        estimatedUsd: cost,
        wallClockSeconds: Math.round((Date.now() - started) / 1000),
      },
      null,
      2
    )}\n`
  );

  if (!quiet) {
    console.log(
      `\n${targets.length - leftovers.length} mots générés, ${merged.added} lignes à ajouter, ` +
        `couverture ${coverageBefore} → ${coverageAfter}, ${formatUsd(cost)} en ${((Date.now() - started) / 1000).toFixed(0)} s\n` +
        `rapport: ${path.join(outDir, "report.md")}`
    );
  }

  if (aborted) throw aborted;

  if (writeZip) {
    if (!merged.added) {
      console.log(`zip untouched: nothing new to merge (${merged.skipped} keys already defined)`);
      return;
    }
    copyFileSync(zipPath, `${zipPath}.bak`);
    const updated = new AdmZip(zipPath);
    updated.updateFile("definitions.txt", Buffer.from(merged.text));
    updated.writeZip(zipPath);
    console.log(
      `updated ${zipPath}: +${merged.added} lines (${mb(Buffer.byteLength(merged.text))} definitions.txt, backup at ${zipPath}.bak)`
    );
  }
}

// Only build when run directly; the helpers are exported for `scripts/*.test.mjs`.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`\n${error?.fatal ? "aborted: " : "failed: "}${error?.message ?? error}`);
    if (error?.body) console.error(String(error.body).slice(0, 800));
    process.exit(1);
  });
}
