#!/usr/bin/env node
/**
 * Locale definitions build: the morphology map (form → lemma candidates) and a
 * faithful, deduped `definitions.txt`.
 *
 * Principle (phase A of `.agents/plans/definitions-improvements.md`): **store
 * the source as-is, fold (accent-/separator-strip) only for the grid-answer
 * match key.** `dico.txt` is the only already-faithful file (it carries accents
 * and the spaces of composed answers, `À CONTRE-LUMIÈRE`); `definitions.txt`
 * and `morphalou-map.txt` were generated from a folded dictionary, so this
 * script rewrites them:
 *
 *   - `definitions.txt` — `FORM,"clue1","clue2",…`, still **per form** (a
 *     form's clues are already in its own inflection). The form key becomes the
 *     faithful spelling (`AALÉNIEN`, `À CONTRE-LUMIÈRE`), each clue is
 *     re-accented, and a form's clue list is deduped on the folded clue.
 *   - `morphalou-map.txt` — TSV
 *     `FORM\tLEMMA\tCATEGORIE\tGENRE\tNOMBRE\tMODE\tTEMPS\tPERSONNE`, one line
 *     per (dictionary word, candidate lemma) whose lemma has clues. FORM and
 *     LEMMA are written with their faithful accents, so a re-inflected clue can
 *     render `déchiffré`, `été`, `féminin` instead of `dechiffre`, `ete`,
 *     `feminin`.
 *
 * Where a spelling comes from, in order of authority:
 *
 *   1. the source itself — a definitions key or a clue word that already
 *      carries an accent is kept verbatim ("preserve what the source has, not
 *      re-add them"); `dico.txt` is itself inconsistent (`DÉCHIFFRABLE` next to
 *      `DECHIFFRE`), so this is not a complete source;
 *   2. the FastText vocabulary (`--freq`), which is ordered by frequency and
 *      properly accented — the best signal for a clue word whose morphology we
 *      don't know. Its most frequent spelling wins **only when it dominates**
 *      the runner-up (see `--accent-ratio`), because a folded key is often two
 *      real words (`cote` / `côté` / `côte`) and a wrong accent is worse than
 *      the status quo;
 *   3. `dico.txt`'s own spellings, then the accented one.
 *
 * A participle line of the map gets a special rule: its FORM is the participle,
 * so prefer the spelling that ends with an accented vowel (`ABAISSÉ`, `NÉ`,
 * `DÉCHIFFRÉ`) rather than the most frequent `ABAISSE`/`DECHIFFRE`.
 *
 * Usage:
 *   # rewrite the shipped zip in place (no Morphalou needed):
 *   node scripts/build-definitions.mjs --rewrite --write-zip
 *
 *   # rebuild the morphology map from source, then rewrite everything:
 *   node scripts/build-definitions.mjs --morphalou /path/to/Morphalou3.1_formatCSV --write-zip
 *
 * Flags:
 *   --morphalou <dir>   directory of the Morphalou per-category CSVs; rebuilds
 *                       `morphalou-map.txt` (otherwise the zip's map is reused)
 *   --rewrite           re-accent + dedupe the files already in the zip
 *   --locale <key>      locale matching client/public/{locale}.zip (default fr-fr)
 *   --out-dir <dir>     also write the files here (inspect before touching the zip)
 *   --write-zip         replace the entries inside the locale zip (backup first)
 *   --freq <path>       FastText `.vec`/`.vec.gz` used as the accent source and
 *                       frequency tie-break (default: ./cc.fr.300.vec.gz when
 *                       present, "off" to use dico.txt/definitions.txt only)
 *   --freq-limit <n>    stop reading the corpus after n words (default 800000)
 *   --accent-ratio <n>  how much more frequent the winner must be than the
 *                       runner-up to re-accent an ambiguous word (default 4;
 *                       1 accepts any ranking, Infinity never re-accents)
 */
import {
  readFileSync,
  writeFileSync,
  readdirSync,
  copyFileSync,
  mkdirSync,
  createReadStream,
  existsSync,
} from "node:fs";
import { createGunzip } from "node:zlib";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import AdmZip from "adm-zip";

/**
 * The fold: the grid-answer match key. Mirrors `normalizeWord` in
 * `client/src/worker/utils/normalize.ts` — uppercase, accent-stripped,
 * apostrophes, hyphens **and spaces** dropped.
 */
export function fold(w) {
  return w
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ ?'?-?/g, "")
    .toUpperCase();
}

/** Number of combining marks in `s` — how "accented" a spelling is. */
export function diacritics(s) {
  return (s.normalize("NFD").match(/[\u0300-\u036f]/g) || []).length;
}

/** Whether the source already spells the word with an accent. */
export function hasDiacritic(word) {
  return diacritics(word) > 0;
}

/** Split the quoted `"clue1","clue2"` tail of a definitions line. */
export function parseClues(rest) {
  const clues = [];
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] !== '"') continue;
    const start = ++i;
    while (i < rest.length && rest[i] !== '"') i++;
    clues.push(rest.slice(start, i));
  }
  return clues;
}

/** `KEY,"clue1","clue2"` → one definitions file line. */
export function formatDefinitionLine(key, clues) {
  return `${key},${clues.map((c) => `"${c}"`).join(",")}`;
}

/**
 * Every faithful spelling of a folded key, in `dico.txt` order. This is the one
 * already-faithful accent source the locale ships.
 */
export function buildSpellings(rawWords) {
  const spellings = new Map();
  const seen = new Set();
  for (const raw of rawWords) {
    const word = raw.trim();
    const key = fold(word);
    if (!key) continue;
    const id = `${key}\u0000${word}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const list = spellings.get(key);
    if (list) list.push(word);
    else spellings.set(key, [word]);
  }
  return spellings;
}

/** Alphabetic runs of a clue; this is the unit of re-accenting. */
export const LETTER_RUN = /[A-Za-zÀ-ÖØ-öø-ÿŒœÆæ]+/g;

/** Every spelling of a folded key seen in the source material. */
export function collectNeededKeys(defLines, spellings) {
  const needed = new Set();
  for (const [key, list] of spellings) if (list.length > 1) needed.add(key);
  for (const line of defLines) {
    const idx = line.indexOf(",");
    if (idx < 0) continue;
    const key = fold(line.slice(0, idx));
    if (key) needed.add(key);
    for (const run of line.slice(idx + 1).match(LETTER_RUN) ?? []) {
      const tokenKey = fold(run);
      if (tokenKey) needed.add(tokenKey);
    }
  }
  return needed;
}

/**
 * A corpus spelling worth remembering: letters (accented allowed) with single
 * inner apostrophes/hyphens, no digit and no dangling separator. The fold
 * strips `-`, `'` and spaces, so the raw vocabulary also contains debris
 * (`-matière`, `matière-`, `n-e`) that folds onto a real key and would
 * otherwise compete with it.
 */
const CLEAN_SPELLING = /^[A-ZÀ-ÖØ-ÞŒÆ]+(?:['\u2019-][A-ZÀ-ÖØ-ÞŒÆ]+)*$/u;

/**
 * Read the FastText vocabulary (ordered by frequency) and collect, for the
 * folded keys we care about, the clean spellings it uses with their rank.
 *
 * @param vecPath path to a `.vec` or `.vec.gz`
 * @param needed folded keys to resolve (see {@link collectNeededKeys})
 * @param limit max vocabulary lines to read
 * @returns Map<folded key, { spelling: string, rank: number }[]>, most
 *   frequent first. `rank` is the absolute vocabulary position, so two
 *   spellings can be compared across keys (`même` at 89 vs `meme` at 2371).
 */
export function readCorpusSpellings(vecPath, needed, limit) {
  const corpus = new Map();
  return new Promise((resolve, reject) => {
    const stream = createReadStream(vecPath);
    const input = vecPath.endsWith(".gz") ? stream.pipe(createGunzip()) : stream;
    const lines = createInterface({ input, crlfDelay: Infinity });
    let index = -1;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      lines.close();
      stream.destroy();
      resolve(corpus);
    };
    stream.on("error", reject);
    input.on("error", reject);
    lines.on("line", (line) => {
      if (done) return;
      index++;
      if (index === 0 && /^\s*\d+\s+\d+\s*$/.test(line)) return; // "N dim" header
      if (index >= limit) return finish();
      const space = line.indexOf(" ");
      const word = space < 0 ? line : line.slice(0, space);
      const key = fold(word);
      if (!needed.has(key)) return;
      const spelling = word.toUpperCase();
      if (!CLEAN_SPELLING.test(spelling)) return;
      const list = corpus.get(key);
      if (!list) {
        corpus.set(key, [{ spelling, rank: index }]);
        return;
      }
      if (!list.some((entry) => entry.spelling === spelling)) {
        list.push({ spelling, rank: index });
      }
    });
    lines.on("close", finish);
  });
}

/**
 * Whether a spelling looks like a past participle / agreement form: its last
 * vowel carries the accent, ignoring a plural `-s` and a feminine `-e`
 * (`NÉ`, `NÉE`, `NÉS`, `NÉES`, `COTÉE`, `DÉCHIFFRÉS`). A finite verb form or an
 * infinitive never looks like that (`DECHIFFRE`, `DECHIFFREZ`, `DECHIFFRER`).
 */
export function participleLike(spelling) {
  return /[ÉÈÊÀÂÎÔÛÙÏÜ]E?S?$/.test(spelling);
}

/**
 * Build the spelling chooser.
 *
 * @param options.spellings output of {@link buildSpellings}
 * @param options.corpus output of {@link readCorpusSpellings}
 * @param options.ratio how much more frequent the winner must be (see the
 *   `--accent-ratio` flag); `Infinity` disables re-accenting of ambiguous keys
 * @returns `(key, role) => string | null`; null means "leave the source
 *   spelling alone" (inconclusive)
 */
export function makePicker({ spellings, corpus, ratio }) {
  const cache = new Map();
  /**
   * @param key folded key
   * @param role what the caller knows about the word: a map line's participle
   *   (`'participle'`), another verb form (`'verb'`) or anything else
   *   (`'other'`, and clue words)
   */
  return (key, role = "other") => {
    const cacheKey = `${key}\u0000${role}`;
    const hit = cache.get(cacheKey);
    if (hit !== undefined) return hit;
    const result = choose(key, role);
    cache.set(cacheKey, result);
    return result;
  };

  function choose(key, role) {
    const fromDico = spellings.get(key) ?? [];
    const fromCorpus = corpus.get(key) ?? [];
    const candidates = [];
    for (const spelling of [...fromDico, ...fromCorpus.map((e) => e.spelling)]) {
      if (!candidates.includes(spelling)) candidates.push(spelling);
    }
    if (!candidates.length) return null;
    if (candidates.length === 1) return candidates[0];

    // Absolute corpus rank (lower = more frequent); Infinity when the corpus
    // never used that spelling within the read window.
    const rank = (spelling) => {
      const entry = fromCorpus.find((e) => e.spelling === spelling);
      return entry ? entry.rank : Infinity;
    };
    const dicoOrder = (spelling) => {
      const dicoIndex = fromDico.indexOf(spelling);
      return dicoIndex < 0 ? Infinity : dicoIndex;
    };
    const byFrequency = (pool) =>
      pool.slice().sort((a, b) => {
        if (rank(a) !== rank(b)) return rank(a) - rank(b);
        const d = diacritics(b) - diacritics(a);
        return d !== 0 ? d : dicoOrder(a) - dicoOrder(b);
      });

    // 1-based ranks, so the very first vocabulary word still compares.
    const decisive = (best, runnerUp) =>
      rank(runnerUp) === Infinity || (rank(runnerUp) + 1) / (rank(best) + 1) >= ratio;

    if (role === "participle") {
      // The line *is* the participle: prefer a spelling that ends on an
      // accented vowel (`ABAISSÉ`, `NÉ`, `DÉCHIFFRÉ`), and among those the
      // least decorated one (`COTÉ` over `CÔTÉ`), then the most frequent.
      const accentedEnd = candidates.filter(participleLike);
      const pool = accentedEnd.length ? accentedEnd : candidates;
      return pool.slice().sort((a, b) => {
        const d = diacritics(a) - diacritics(b);
        if (d !== 0) return d;
        if (rank(a) !== rank(b)) return rank(a) - rank(b);
        return dicoOrder(a) - dicoOrder(b);
      })[0];
    }

    if (role === "verb") {
      // A finite verb form or an infinitive never ends on an accented vowel;
      // that is what separates `DECHIFFRE`/`ABAISSE` from their participles.
      const plain = candidates.filter((c) => !participleLike(c));
      if (plain.length) {
        const ranked = byFrequency(plain);
        return ranked.length === 1 || decisive(ranked[0], ranked[1]) ? ranked[0] : null;
      }
    }

    // Ordinary word: the most frequent spelling wins only when it clearly
    // dominates the runner-up, otherwise we cannot tell `ne` from `né`, and
    // keeping the source spelling is safer than a wrong accent.
    const ranked = byFrequency(candidates);
    if (ranked.length === 1) return ranked[0];
    if (rank(ranked[0]) === Infinity) return ranked[0]; // no corpus evidence
    return decisive(ranked[0], ranked[1]) ? ranked[0] : null;
  }
}

/**
 * Re-accent the alphabetic runs of a clue. A run that already carries an
 * accent is kept as-is; a run that folds to a resolved spelling takes it;
 * anything else (proper nouns, abbreviations, unknown words) is left alone.
 */
export function reaccentText(text, pick) {
  if (!text) return text;
  return text.replace(LETTER_RUN, (run) => {
    if (hasDiacritic(run)) return run;
    const spelling = pick(fold(run));
    if (!spelling) return run;
    return run === run.toUpperCase() ? spelling : spelling.toLowerCase();
  });
}

/** Dedupe clue texts on the folded form, keeping the accented survivor. */
export function dedupeClues(clues) {
  const seen = new Set();
  const out = [];
  for (const clue of clues) {
    const key = fold(clue);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clue);
  }
  return out;
}

/**
 * Parse Morphalou CSVs -> `form -> meta[]`. A form can map to several lemmas
 * once accents are folded (`CHATTE` = feminine of `CHAT` *and* participle of
 * `CHATTER`); all candidates are kept.
 */
function parseMorphalou(dir) {
  const form2metas = new Map();
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".csv")) continue;
    const text = readFileSync(path.join(dir, name), "utf8");
    let started = false;
    let lemma = null;
    let categorie = "";
    for (const line of text.split("\n")) {
      if (!started) {
        if (line.startsWith("GRAPHIE;") || line.includes("GRAPHIE;ID")) started = true;
        continue;
      }
      const c = line.split(";");
      if (c.length < 16) continue;
      if (c[0]) {
        lemma = fold(c[0]);
        categorie = c[2] || "";
      }
      const form = fold(c[9] || "");
      if (!form || !lemma) continue;
      const meta = {
        lemma,
        categorie,
        genre: c[13] || "",
        nombre: c[11] || "",
        mode: c[12] || "",
        temps: c[14] || "",
        personne: c[15] || "",
      };
      if (!form2metas.has(form)) form2metas.set(form, []);
      form2metas.get(form).push(meta);
    }
  }
  return form2metas;
}

/** Parse the shipped map into rows, so a `--rewrite` can re-accent it. */
export function parseMap(text) {
  const rows = [];
  for (const line of text.split("\n")) {
    if (!line) continue;
    const cols = line.split("\t");
    if (cols.length < 8) continue;
    const [form, lemma, categorie, genre, nombre, mode, temps, personne] = cols;
    if (!form || !lemma) continue;
    rows.push({
      form: fold(form),
      lemma: fold(lemma),
      categorie,
      genre,
      nombre,
      mode,
      temps,
      personne,
    });
  }
  return rows;
}

function main() {
  const args = process.argv.slice(2);
  const get = (name, def) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : def;
  };
  const morphalouDir = get("morphalou");
  const locale = get("locale", "fr-fr");
  const outDir = get("out-dir");
  const writeZip = args.includes("--write-zip");
  const rewrite = args.includes("--rewrite");
  const freqLimit = Number(get("freq-limit", "800000"));
  const accentRatio = Number(get("accent-ratio", "4"));

  if (!morphalouDir && !rewrite) {
    console.error(
      "Nothing to do: pass --morphalou <dir of Morphalou3.1_formatCSV> to rebuild the map,\n" +
        "or --rewrite to re-accent/dedupe the files already in the zip."
    );
    process.exit(1);
  }

  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const zipPath = path.join(root, "client/public", `${locale}.zip`);

  const zip = new AdmZip(zipPath);
  const dicoEntry = zip.getEntry("dico.txt");
  const defsEntry = zip.getEntry("definitions.txt");
  const mapEntry = zip.getEntry("morphalou-map.txt");
  if (!dicoEntry || !defsEntry) {
    console.error(`no dico.txt/definitions.txt in ${zipPath}`);
    process.exit(1);
  }
  if (!morphalouDir && !mapEntry) {
    console.error(`no morphalou-map.txt in ${zipPath} to re-accent (pass --morphalou)`);
    process.exit(1);
  }

  return (async () => {
    // `dico.txt` is comma-separated, but ~1,100 entries are glued by a newline
    // where a comma is missing (`ABÂTARDI\nABÂTARDIR`): both are separators.
    const rawWords = zip
      .readAsText(dicoEntry)
      .split(/[\n,]/)
      .map((w) => w.trim())
      .filter(Boolean);
    const spellings = buildSpellings(rawWords);
    const defLines = zip.readAsText(defsEntry).split("\n");

    // ── accent source: the corpus (optional) ───────────────────────────────
    let freqPath = get("freq", "auto");
    if (freqPath === "auto") {
      const candidate = path.join(root, "cc.fr.300.vec.gz");
      freqPath = locale.startsWith("fr") && existsSync(candidate) ? candidate : "off";
    }
    let corpus = new Map();
    if (freqPath && freqPath !== "off") {
      if (!existsSync(freqPath)) {
        console.error(`--freq ${freqPath} does not exist (use --freq off to skip)`);
        process.exit(1);
      }
      const needed = collectNeededKeys(defLines, spellings);
      process.stderr.write(
        `reading ${needed.size} keys from ${path.basename(freqPath)}… `
      );
      const started = Date.now();
      corpus = await readCorpusSpellings(freqPath, needed, freqLimit);
      console.error(
        `${corpus.size} keys spelled (${((Date.now() - started) / 1000).toFixed(0)}s)`
      );
    }
    const pick = makePicker({ spellings, corpus, ratio: accentRatio });
    const ambiguous = [...spellings.values()].filter((l) => l.length > 1).length;

    // Folded keys that have clues, straight from the source.
    const definedForms = new Set();
    for (const line of defLines) {
      const idx = line.indexOf(",");
      if (idx < 0) continue;
      const key = fold(line.slice(0, idx));
      if (key) definedForms.add(key);
    }

    // ── morphalou-map.txt (rows first: they tell each form's morphology) ───
    let rows;
    if (morphalouDir) {
      const form2metas = parseMorphalou(morphalouDir);
      const words = new Set();
      for (const w of rawWords) {
        const key = fold(w);
        if (key.length >= 2) words.add(key);
      }
      rows = [];
      const seen = new Set();
      for (const form of words) {
        for (const m of form2metas.get(form) ?? []) {
          if (!definedForms.has(m.lemma)) continue;
          const id = [form, m.lemma, m.categorie, m.genre, m.nombre, m.mode, m.temps, m.personne].join("\t");
          if (seen.has(id)) continue;
          seen.add(id);
          rows.push({ form, ...m });
        }
      }
      rows.sort((a, b) =>
        a.form === b.form ? a.lemma.localeCompare(b.lemma) : a.form.localeCompare(b.form)
      );
    } else {
      rows = parseMap(zip.readAsText(mapEntry));
    }

    /** Forms the map knows as a finite verb or an infinitive (never accented last). */
    const verbForms = new Set(
      rows.filter((r) => r.categorie === "Verbe" && r.mode !== "participle").map((r) => r.form)
    );

    // ── definitions.txt ────────────────────────────────────────────────────
    // The source is per form and *partly* faithful (12k keys are already
    // accented, `CARRÉE` next to its folded twin `CARREE`). An accented key is
    // kept verbatim; otherwise the folded key takes its resolved spelling. Two
    // lines that end up with the *same* display key are one word (the folded
    // twin), so their clues merge; two keys that differ by an accent
    // (`ABAISSE` the present, `ABAISSÉ` the participle) stay apart.
    const byDisplayKey = new Map();
    let accentedKeys = 0;
    let accentedClues = 0;
    let dedupedClues = 0;
    let mergedLines = 0;
    const samples = [];
    for (const line of defLines) {
      const idx = line.indexOf(",");
      if (idx < 0) continue;
      const rawKey = line.slice(0, idx);
      const key = fold(rawKey);
      if (!key) continue;
      // A key the map lists as a finite verb/infinitive never ends on an
      // accented vowel (`DECHIFFRE`, not `DÉCHIFFRÉ`); anything else — a noun,
      // an adjective, a participle form — takes the ordinary frequency rule.
      const keyRole = verbForms.has(key) ? "verb" : "other";
      const displayKey = hasDiacritic(rawKey) ? rawKey : (pick(key, keyRole) ?? rawKey);
      if (displayKey !== rawKey) {
        accentedKeys++;
        if (samples.length < 12 && displayKey !== key) samples.push([rawKey, displayKey]);
      }
      const clues = parseClues(line.slice(idx + 1)).map((clue) => {
        const text = reaccentText(clue, pick);
        if (text !== clue) accentedClues++;
        return text;
      });
      const previous = byDisplayKey.get(displayKey);
      if (previous) {
        mergedLines++;
        previous.push(...clues);
      } else {
        byDisplayKey.set(displayKey, clues);
      }
    }
    const outDefs = [];
    for (const [displayKey, clues] of byDisplayKey) {
      const unique = dedupeClues(clues);
      dedupedClues += clues.length - unique.length;
      outDefs.push(formatDefinitionLine(displayKey, unique));
    }
    const definitionsText = outDefs.join("\n") + "\n";

    const outMap = rows.map((r) => {
      // What the line says the FORM is, which decides its accent: a participle
      // ends on an accented vowel, other verb forms never do.
      const role =
        r.mode === "participle" ? "participle" : r.categorie === "Verbe" ? "verb" : "other";
      const form = pick(r.form, role) ?? r.form;
      const lemma = pick(r.lemma, role) ?? r.lemma;
      return [form, lemma, r.categorie, r.genre, r.nombre, r.mode, r.temps, r.personne].join("\t");
    });
    const mapText = outMap.join("\n") + "\n";

    // ── report ─────────────────────────────────────────────────────────────
    const allWords = new Set(rawWords.map(fold).filter((w) => w.length >= 2));
    const lemmasByForm = new Map();
    for (const r of rows) {
      const list = lemmasByForm.get(r.form);
      if (list) list.push(r.lemma);
      else lemmasByForm.set(r.form, [r.lemma]);
    }
    let resolvable = 0;
    for (const key of allWords) {
      if (definedForms.has(key)) resolvable++;
      else if ((lemmasByForm.get(key) ?? []).some((l) => definedForms.has(l))) resolvable++;
    }

    console.log(
      `dictionary words:        ${allWords.size} (from ${rawWords.length} dico.txt entries)\n` +
        `distinct folded keys:    ${spellings.size} (${ambiguous} with several spellings)\n` +
        `defined forms:           ${definedForms.size}\n` +
        `definitions rewritten:   ${outDefs.length} lines (${mergedLines} folded twins merged), ` +
        `${accentedKeys} accented keys, ${accentedClues} accented clues, ${dedupedClues} duplicate clues dropped\n` +
        `map lines:               ${outMap.length}\n` +
        `forms resolvable:        ${resolvable} (${((100 * resolvable) / allWords.size).toFixed(1)}%)\n` +
        `definitions.txt size:    ${(Buffer.byteLength(definitionsText) / 1048576).toFixed(2)} MB\n` +
        `morphalou-map.txt size:  ${(Buffer.byteLength(mapText) / 1048576).toFixed(2)} MB`
    );
    if (samples.length) {
      console.log(`accented keys, sample:   ${samples.map(([a, b]) => `${a} → ${b}`).join(", ")}`);
    }

    if (outDir) {
      mkdirSync(outDir, { recursive: true });
      writeFileSync(path.join(outDir, "dico.txt"), `${[...new Set(rawWords)].join(",")}\n`);
      writeFileSync(path.join(outDir, "definitions.txt"), definitionsText);
      writeFileSync(path.join(outDir, "morphalou-map.txt"), mapText);
      console.log(`wrote ${outDir}/{dico,definitions,morphalou-map}.txt`);
    }
    if (writeZip) {
      copyFileSync(zipPath, `${zipPath}.bak`);
      const updated = new AdmZip(zipPath);
      // The word list keeps its faithful spelling; only the glued newline pairs
      // are separated, and exact duplicates dropped.
      updated.updateFile("dico.txt", Buffer.from(`${[...new Set(rawWords)].join(",")}\n`));
      updated.updateFile("definitions.txt", Buffer.from(definitionsText));
      updated.updateFile("morphalou-map.txt", Buffer.from(mapText));
      updated.writeZip(zipPath);
      console.log(`updated ${zipPath} (backup at ${zipPath}.bak)`);
    }
  })();
}

// Only build when run directly; the helpers are exported for `scripts/*.test.mjs`.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
