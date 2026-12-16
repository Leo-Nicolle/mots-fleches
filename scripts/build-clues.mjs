#!/usr/bin/env node
/**
 * Build `definitions.txt` clue lines from a **licensed** source, per locale.
 *
 * Why not scrape a crossword-solution site (FSolver and friends)? Their terms
 * forbid it, and it would be pointless: FSolver's own CGU says its definitions
 * "proviennent de l'excellent site wiktionary.org", and the whole compiled
 * database is claimed under the sui generis database right. Scraping it would
 * copy a database the site forbids copying, to reproduce text that is CC BY-SA
 * upstream. So this reads the upstream directly — see
 * `.agents/notes/clue-sources.md` — and produces the same thing the site does:
 * a clue list per dictionary word.
 *
 * Two input shapes, because the two locales have different luck:
 *
 *   --kaikki <extract.jsonl>   Wikcionario / Wiktionary (CC BY-SA). Gives
 *                              *definitions*, so es-es needs a shortening pass
 *                              (C3). Takes the **first** non-`form_of` sense:
 *                              the shortest-sense heuristic loses the dominant
 *                              meaning (`gato → "Tres en línea"`).
 *   --xd <clues.csv>           Published crossword clues (xd corpus). Gives
 *                              clue-style text straight away, so en-en needs no
 *                              rewriting — but see the licence caveat in the
 *                              note before shipping it.
 *
 * Output is the file the runtime already reads: `FORM,"clue1","clue2",…`, keys
 * in the dictionary's own faithful spelling, clues in capitals, deduped on the
 * fold. Nothing is invented: a clue is a source gloss, trimmed.
 *
 * Usage:
 *   node scripts/build-clues.mjs --locale es-es --kaikki sources/kaikki/kaikki.org-eswiktionary-Espanol.jsonl --out-dir /tmp/es
 *   node scripts/build-clues.mjs --locale en-en --xd sources/clues-en/more_crosswords-clues.csv --out-dir /tmp/en --write-zip
 *
 * Flags:
 *   --locale <key>     locale matching client/public/{locale}.zip (required)
 *   --kaikki <file>    a Wiktextract `.jsonl` for the locale's own language
 *   --xd <file>        an `answer,clue` CSV (the xd crossword corpus)
 *   --out-dir <dir>    write `definitions.txt` here (inspect before the zip)
 *   --write-zip        replace `definitions.txt` inside the locale zip (backup at `<zip>.bak`)
 *   --max-len <n>      longest clue kept, in characters (default 32 for kaikki,
 *                      45 for xd); longer ones are dropped and counted
 *   --senses <n>       kaikki only: how many senses of a word to use (default 3)
 *   --max-per-word <n> most clues kept for one word (default 8)
 *   --min-len <n>      shortest clue kept (default 6: "Río." is not a clue)
 */
import { existsSync, mkdirSync, copyFileSync, writeFileSync, createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import AdmZip from "adm-zip";
import { buildSpellings, dedupeClues, fold, formatDefinitionLine } from "./build-definitions.mjs";

/** POS whose glosses can serve as a clue. A `form_of` page never can. */
const CLUE_POS = new Set(["noun", "verb", "adj", "adv", "name"]);

/**
 * A gloss that only describes inflection is not a definition of the word
 * ("Gerundio de hablar.", "Primera persona del singular (yo) del pretérito…",
 * "plural of house").
 *
 * Deliberately narrow: `forma`, `primera`, `pasado` are *not* labels on their
 * own, because they open many real definitions — "Forma enfática de afirmar.",
 * "Primera letra de un texto", "Pasado de moda." A broad `/^(forma|primera)\b/`
 * silently deletes ~400 usable clues to save nothing.
 */
const DESCRIPTIVE = [
  // "Gerundio de volar.", "Participio de ordenar o de ordenarse."
  /^(gerundio|participio|infinitivo|imperativo|plural|femenino|masculino)\s+(?:\S+\s+){0,3}de\s+\S+[\s\S]{0,40}\.?$/i,
  // "Primera persona del singular (yo) del pretérito imperfecto de cantar."
  /^(primera|segunda|tercera)\s+persona\s+del\b/i,
  // English form-of glosses: "plural of house", "past participle of walk"
  /^(plural of|past participle of|present participle of|simple past of|first-person|second-person|third-person)\b/i,
];

/** Is this gloss only a statement about the word's morphology? */
export function isDescriptiveGloss(gloss) {
  return DESCRIPTIVE.some((re) => re.test(String(gloss ?? "")));
}

/**
 * Turn a wiki gloss into something a crossword grid can print: drop the
 * parenthetical taxon/context, stop at the first example or clause separator,
 * lose the full stop, capitals, single spaces.
 *
 * It does not *shorten* a long definition — that is the C3 rewriting pass. It
 * only removes what a clue never carries.
 */
export function trimGloss(gloss) {
  let text = String(gloss ?? "")
    // "(Felis catus) Animal carnívoro…" → "Animal carnívoro…"
    .replace(/^\([^)]*\)\s*/, "")
    // a leading context tag, "(coloquial) Tonto." → "Tonto."
    .replace(/^\[[^\]]*\]\s*/, "")
    // examples live after a colon or a semicolon: keep the definition only
    .split(/[;:]|\s—\s/)[0]
    .trim()
    .replace(/\.$/, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.toUpperCase();
}

/** Clue texts deduped on the fold and bounded in length; `stats` counts drops. */
export function keepClue(clue, seen, stats, maxLen, minLen) {
  if (!clue) return false;
  if (clue.length < minLen) { stats.short++; return false; }
  if (clue.length > maxLen) { stats.long++; return false; }
  const key = fold(clue);
  if (!key || seen.has(key)) { stats.duplicate++; return false; }
  seen.add(key);
  return true;
}

/**
 * Glosses of one Wiktextract entry, as clue candidates: the first
 * `senses` non-`form_of` senses with a gloss, each trimmed.
 */
export function glossesOf(entry, senses = 3) {
  const out = [];
  for (const sense of entry.senses ?? []) {
    if (sense.form_of) continue;
    for (const gloss of sense.glosses ?? []) {
      if (!gloss || isDescriptiveGloss(gloss)) continue;
      out.push(trimGloss(gloss));
      break;
    }
    if (out.length >= senses) break;
  }
  return out;
}

/**
 * Collect clues per folded form from a Wiktextract JSONL stream.
 *
 * A glossed word is kept **even when it is not a dictionary word**: it is a
 * *lemma*, and the lemma is what the runtime's fallback looks up
 * (`definitions.get(lemma)`) for every inflected form of it. Filtering to
 * `dico.txt` here would throw away the very entries the fallback needs — in
 * es-es only 12.5 k of the 98 k glossed lemmas are dictionary forms themselves.
 * `direct` counts the ones that are, so the report can separate "a clue for the
 * grid word" from "a clue its forms can borrow".
 *
 * @param lines async iterable of JSONL lines
 * @param options `{ dictionary, maxLen, minLen, senses, maxPerWord }`
 * @returns `{ byKey: Map<foldedKey, string[]>, stats }`
 */
export async function collectFromKaikki(lines, options) {
  const { dictionary, maxLen, minLen, senses, maxPerWord } = options;
  const byKey = new Map();
  const seenByKey = new Map();
  // A lemma that is not a dictionary word has no faithful spelling from `dico.txt`;
  // the extract's own spelling is the next best thing, so the pane can show
  // `FÍSICA` rather than the fold `FISICA`.
  const spellings = new Map();
  const stats = {
    entries: 0, used: new Set(), direct: new Set(), short: 0, long: 0, duplicate: 0, overCap: 0,
  };
  for await (const line of lines) {
    if (!line) continue;
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    stats.entries++;
    if (!CLUE_POS.has(entry.pos)) continue;
    const key = fold(entry.word ?? "");
    if (key.length < 2) continue;
    const glosses = glossesOf(entry, senses);
    if (!glosses.length) continue;
    if (dictionary.has(key)) stats.direct.add(key);
    if (!spellings.has(key)) spellings.set(key, String(entry.word).toUpperCase());
    let seen = seenByKey.get(key);
    if (!seen) { seen = new Set(); seenByKey.set(key, seen); }
    const list = byKey.get(key) ?? [];
    for (const clue of glosses) {
      if (list.length >= maxPerWord) { stats.overCap++; continue; }
      if (keepClue(clue, seen, stats, maxLen, minLen)) list.push(clue);
    }
    if (list.length) {
      byKey.set(key, list);
      stats.used.add(key);
    }
  }
  stats.used = stats.used.size;
  stats.direct = stats.direct.size;
  return { byKey, stats, spellings };
}

/**
 * Collect clues per folded answer from an xd `answer,clue` CSV.
 *
 * The clues are already crossword text, so nothing is rewritten: they are
 * trimmed, capped per answer, and deduped. A published clue is shown once even
 * if six publications ran it.
 */
export async function collectFromXdV(lines, options) {
  const { dictionary, maxLen, minLen, maxPerWord } = options;
  const byKey = new Map();
  const seenByKey = new Map();
  const stats = { entries: 0, used: 0, short: 0, long: 0, duplicate: 0, overCap: 0, offDictionary: 0 };
  for await (const line of lines) {
    if (!line) continue;
    // `pubid,year,answer,clue` — the header row is not an entry
    if (line.startsWith("pubid,")) continue;
    stats.entries++;
    const cols = line.split(",");
    if (cols.length < 4) continue;
    const answer = cols[2].trim();
    const clue = cols.slice(3).join(",").trim();
    const key = fold(answer);
    if (key.length < 2) continue;
    if (!dictionary.has(key)) { stats.offDictionary++; continue; }
    const text = clue.toUpperCase().replace(/\s+/g, " ").replace(/^"|"$/g, "").trim();
    let seen = seenByKey.get(key);
    if (!seen) { seen = new Set(); seenByKey.set(key, seen); }
    const list = byKey.get(key) ?? [];
    if (list.length >= maxPerWord) { stats.overCap++; continue; }
    if (!keepClue(text, seen, stats, maxLen, minLen)) continue;
    list.push(text);
    byKey.set(key, list);
    stats.used++;
  }
  return { byKey, stats };
}

/**
 * Render `byKey` as `definitions.txt` lines, keyed by the dictionary's own
 * faithful spelling (so Spanish keeps its accents on the key, as it does for
 * the forms).
 */
export function renderDefinitions(byKey, spellings, sourceSpellings) {
  const lines = [];
  for (const [key, clues] of byKey) {
    const display = spellings.get(key)?.[0] ?? sourceSpellings?.get(key) ?? key;
    lines.push(formatDefinitionLine(display, dedupeClues(clues)));
  }
  lines.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return lines.join("\n") + (lines.length ? "\n" : "");
}

/** Folded dictionary keys and their faithful spellings, from a locale zip. */
export function readDictionary(zipPath) {
  const zip = new AdmZip(zipPath);
  const dicoEntry = zip.getEntry("dico.txt");
  if (!dicoEntry) throw new Error(`no dico.txt in ${zipPath}`);
  // `dico.txt` is comma-separated, with a few entries glued by a newline.
  const rawWords = zip
    .readAsText(dicoEntry)
    .split(/[\n,]/)
    .map((w) => w.trim())
    .filter(Boolean);
  const dictionary = new Set();
  for (const raw of rawWords) {
    const key = fold(raw);
    if (key.length >= 2) dictionary.add(key);
  }
  return { rawWords, dictionary, spellings: buildSpellings(rawWords), zip };
}

/**
 * After a Wiktextract run, the words that still have no clue: those are the
 * ones an LLM pass (C3) would have to write from scratch.
 */
export function missingWords(dictionary, byKey) {
  const missing = [];
  for (const key of dictionary) if (!byKey.has(key)) missing.push(key);
  return missing;
}

/** An async line iterator over a file. */
export function fileLines(file) {
  return createInterface({ input: createReadStream(file), crlfDelay: Infinity });
}

function main() {
  const args = process.argv.slice(2);
  const get = (name, def) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : def;
  };
  const locale = get("locale");
  const kaikki = get("kaikki");
  const xd = get("xd");
  const outDir = get("out-dir");
  const writeZip = args.includes("--write-zip");

  if (!locale || (!kaikki && !xd)) {
    console.error(
      "usage: build-clues.mjs --locale <key> (--kaikki <extract.jsonl> | --xd <clues.csv>)\n" +
        "                      [--out-dir <dir>] [--write-zip] [--max-len <n>]\n" +
        "See .agents/notes/clue-sources.md for the sources and their licences."
    );
    process.exit(1);
  }

  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const zipPath = path.join(root, "client/public", `${locale}.zip`);
  if (!existsSync(zipPath)) {
    console.error(`no locale zip at ${zipPath}`);
    process.exit(1);
  }
  const { dictionary, spellings, zip } = readDictionary(zipPath);
  const maxLen = Number(get("max-len", kaikki ? "32" : "45"));
  const minLen = Number(get("min-len", "6"));
  const senses = Number(get("senses", "3"));
  const maxPerWord = Number(get("max-per-word", "8"));

  return (async () => {
    const started = Date.now();
    const source = kaikki ?? xd;
    const options = { dictionary, maxLen, minLen, senses, maxPerWord };
    const { byKey, stats } = kaikki
      ? await collectFromKaikki(fileLines(kaikki), options)
      : await collectFromXdV(fileLines(xd), options);

    const text = renderDefinitions(byKey, spellings, stats.spellings);
    const clues = [...byKey.values()].reduce((n, list) => n + list.length, 0);
    const missing = missingWords(dictionary, byKey);
    const pct = (n) => `${((100 * n) / dictionary.size).toFixed(1)}%`;
    // A Wiktextract run keeps glossed *lemmas*, most of which are not dictionary
    // words themselves: they are what the fallback borrows from. The xd corpus
    // is keyed by answer, so every line it keeps is a grid word.
    const direct = kaikki ? stats.direct : byKey.size;
    const borrowed = byKey.size - direct;

    console.log(
      `locale:            ${locale}\n` +
        `source:            ${path.basename(source)}\n` +
        `entries read:      ${stats.entries}\n` +
        `words with a clue: ${byKey.size}` +
        (kaikki
          ? ` (${direct} dictionary words, ${borrowed} lemmas for the fallback)\n`
          : ` (${pct(direct)} of ${dictionary.size} dictionary words)\n`) +
        `clues:             ${clues} (${(clues / Math.max(byKey.size, 1)).toFixed(1)} per word, cap ${maxPerWord})\n` +
        `dropped:           ${stats.long} over ${maxLen} chars, ${stats.short} under ${minLen}, ` +
        `${stats.duplicate} duplicates, ${stats.overCap} over the per-word cap\n` +
        `dictionary words with no clue of their own: ${missing.length}\n` +
        `definitions.txt:   ${(Buffer.byteLength(text) / 1048576).toFixed(2)} MB\n` +
        `took:              ${((Date.now() - started) / 1000).toFixed(0)} s`
    );

    if (missing.length && missing.length < 40) {
      console.log(`no clue:           ${missing.slice(0, 20).join(", ")}`);
    }

    if (outDir) {
      mkdirSync(outDir, { recursive: true });
      writeFileSync(path.join(outDir, "definitions.txt"), text);
      writeFileSync(path.join(outDir, "missing.txt"), missing.join("\n") + (missing.length ? "\n" : ""));
      console.log(`wrote ${outDir}/{definitions,missing}.txt`);
    }
    if (writeZip) {
      copyFileSync(zipPath, `${zipPath}.bak`);
      const updated = new AdmZip(zipPath);
      const entry = updated.getEntry("definitions.txt");
      // `updateFile` silently ignores a missing entry, so add it when absent.
      if (entry) updated.updateFile("definitions.txt", Buffer.from(text));
      else updated.addFile("definitions.txt", Buffer.from(text));
      updated.writeZip(zipPath);
      console.log(`updated ${zipPath} (backup at ${zipPath}.bak)`);
    }
    void zip;
  })();
}

// Only build when run directly; the helpers are exported for `scripts/*.test.mjs`.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
