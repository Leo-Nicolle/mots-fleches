#!/usr/bin/env node
/**
 * Per-locale morphology map (B2 of `.agents/plans/definitions-improvements.md`):
 * `form → lemma + morphology` for every dictionary word a source knows.
 *
 * French gets this map from **Morphalou** (`build-definitions.mjs --morphalou`,
 * 695 k inflected forms). Spanish and English have no such lexicon shipped, so
 * the map is assembled from up to three sources, best-evidence-first:
 *
 * | source | flag | what it knows | coverage |
 * |---|---|---|---|
 * | **FreeLing** dictionary | `--freeling <dir>` | the whole paradigm, with EAGLES/Penn features | es: 69 % of forms |
 * | UD treebank | `--treebank <dir>` | lemma + features, only for attested tokens | 3.6 % |
 * | Wikcionario `form_of` | `--kaikki-forms <jsonl>` | lemma only, no features | +28 % |
 *
 * FreeLing's Spanish files are `form lemma TAG` per line (`aba abar VMIP3S0`) —
 * a pre-expanded lexicon, the closest thing to Morphalou for that language. A
 * Wiktionary `form_of` link carries no features, so it only fills in forms
 * FreeLing does not know; the richest morphology always wins.
 *
 * The vocabulary is the one the resolver in
 * `client/src/worker/utils/definition-search.ts` speaks (documented in
 * `locale-profile.ts`): `VERB/AUX → Verbe`, `NOUN → Nom commun`, `ADJ →
 * Adjectif qualificatif`, `PROPN → Nom propre`, and `Gender=Fem` → `feminine`,
 * `Number=Plur` → `plural`, `Mood=Ind` → `indicative`, `VerbForm=Part` →
 * `participle`… Every other tag is dropped: the resolver only ever agrees
 * nouns, adjectives, participles and verbs; determiners and pronouns come from
 * the per-locale closed-class table instead.
 *
 * Coverage is reported, not assumed:
 *
 *     node scripts/build-morphology.mjs --locale es-es \
 *       --freeling sources/dictionaries/freelings-es --tagset eagles \
 *       --kaikki-forms sources/kaikki/kaikki.org-eswiktionary-Espanol.jsonl \
 *       --write-zip
 *
 * Usage:
 *   node scripts/build-morphology.mjs --locale <key>
 *                                     (--freeling <dir> [--tagset eagles|penn]
 *                                      | --treebank <dir|file>[,<file>…]
 *                                      | --kaikki-forms <jsonl>)…
 *                                     [--out-dir <dir>] [--write-zip] [--min-length <n>]
 *
 * Flags:
 *   --locale <key>       locale matching client/public/{locale}.zip (default es-es)
 *   --freeling <dir>     a FreeLing `dictionary/entries` directory
 *   --tagset <name>      `eagles` (Spanish, default) or `penn` (English)
 *   --treebank <paths>   a directory of `*.conllu` files, or a comma-separated list
 *   --kaikki-forms <f>   a Wiktextract `.jsonl`; only its `form_of` links are used
 *   --out-dir <dir>      also write `morpho-map.txt` here (inspect before the zip)
 *   --all-lemmas         keep forms whose lemma has no clue: for the frequency build
 *                        (`build-frequency.mjs --morphology`), not for the zip
 *   --write-zip          replace the `morpho-map.txt` entry inside the locale zip
 *                        (backup at `<zip>.bak`); added when the entry is absent
 *   --min-length <n>     shortest form kept (default 2 — one-letter words are
 *                        playable but never worth a lemma note)
 */
import {
  existsSync,
  mkdirSync,
  copyFileSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
  createReadStream,
} from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import AdmZip from "adm-zip";
import { buildSpellings, fold } from "./build-definitions.mjs";
import { decodeFreq } from "./build-frequency.mjs";

/** The canonical category a UPOS tag maps to; anything else is not agreed. */
export const UPOS_CATEGORIE = {
  VERB: "Verbe",
  AUX: "Verbe",
  NOUN: "Nom commun",
  PROPN: "Nom propre",
  ADJ: "Adjectif qualificatif",
};

const GENDER = { Fem: "feminine", Masc: "masculine", Neut: "neuter" };
const NUMBER = { Sing: "singular", Plur: "plural" };
const MOOD = {
  Ind: "indicative",
  Sub: "subjunctive",
  Imp: "imperative",
  Cnd: "conditional",
  // Spanish treebanks use `Mood=Cnd`; a few English ones write `Pot`.
  Pot: "conditional",
};
const TENSE = {
  Pres: "present",
  // `Tense=Imp` is the imperfect, `Mood=Imp` the imperative: different keys.
  Imp: "imperfect",
  Fut: "future",
  Past: "past",
  // The pluperfect is a past participle plus an auxiliary; the participle
  // itself is what the map should carry.
  Pqp: "past",
  Cnd: "conditional",
};
const PERSON = { 1: "firstPerson", 2: "secondPerson", 3: "thirdPerson" };

/** The `Key=Value|Key=Value` FEATS column, as an object. */
export function parseFeats(feats) {
  const out = {};
  for (const part of (feats ?? "").split("|")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    out[part.slice(0, eq)] = part.slice(eq + 1);
  }
  return out;
}

/**
 * A token's canonical morphology, or null when its UPOS is not something the
 * resolver agrees.
 *
 * `VerbForm=Ger` becomes its own `gerund` mode rather than `participle` with a
 * present tense: a gerund never agrees (`cantando`, `*cantanda`), so the
 * resolver must not try to match it against a gender/number.
 */
export function morphoOf(upos, feats) {
  const categorie = UPOS_CATEGORIE[upos];
  if (!categorie) return null;
  const f = parseFeats(feats);
  const verbForm = f.VerbForm ?? "";
  let mode = "";
  if (verbForm === "Inf") mode = "infinitive";
  else if (verbForm === "Part") mode = "participle";
  else if (verbForm === "Ger") mode = "gerund";
  else if (verbForm === "Fin") mode = MOOD[f.Mood] ?? "";
  return {
    categorie,
    genre: GENDER[f.Gender] ?? "",
    nombre: NUMBER[f.Number] ?? "",
    mode,
    temps: TENSE[f.Tense] ?? "",
    personne: PERSON[f.Person] ?? "",
  };
}

/**
 * The content tokens of a CoNLL-U file. Multi-word tokens (`2-3`) and empty
 * nodes (`5.1`) have no single form to map, so they are skipped.
 */
export function parseConllu(text) {
  const tokens = [];
  for (const line of text.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const cols = line.split("\t");
    if (cols.length < 6) continue;
    const [id, form, lemma, upos] = cols;
    if (id.includes("-") || id.includes(".")) continue;
    if (!form || !lemma || !upos) continue;
    tokens.push({ form, lemma, upos, feats: cols[5] });
  }
  return tokens;
}

/** The TSV line the resolver reads: FORM, LEMMA, CATEGORIE, GENRE, NOMBRE, MODE, TEMPS, PERSONNE. */
export function formatMapLine(row) {
  return [
    row.form,
    row.lemma,
    row.categorie,
    row.genre,
    row.nombre,
    row.mode,
    row.temps,
    row.personne,
  ].join("\t");
}

// ── FreeLing dictionaries ───────────────────────────────────────────────────
// A FreeLing `entries` file is already `form lemma TAG` per line, with the whole
// paradigm spelled out (500 k forms / 69 678 lemmas for Spanish) — the closest
// thing to Morphalou this project can get for a locale without a lexicon. Two
// tag sets are in play: Spanish EAGLES-style (`NCFS000`, `VMIP3S0`) and English
// Penn (`NN`, `VBD`).

const EAGLES_GENDER = { F: "feminine", M: "masculine", C: "", N: "neuter" };
const EAGLES_NUMBER = { S: "singular", P: "plural", N: "" };
/** FreeLing's mode letter; `I` + `C` (tense) is the conditional. */
const EAGLES_MODE = { I: "indicative", S: "subjunctive", M: "imperative" };
const EAGLES_TENSE = { P: "present", I: "imperfect", F: "future", S: "past" };
const EAGLES_NONFINITE = { N: "infinitive", P: "participle", G: "gerund" };
const PENN = {
  VBD: { mode: "indicative", temps: "past" },
  VBP: { mode: "indicative", temps: "present" },
  VBZ: { mode: "indicative", temps: "present", personne: "thirdPerson", nombre: "singular" },
  VB: { mode: "infinitive" },
  VBG: { mode: "participle", temps: "present" },
  VBN: { mode: "participle", temps: "past" },
  NN: { categorie: "Nom commun", nombre: "singular" },
  NNS: { categorie: "Nom commun", nombre: "plural" },
  NNP: { categorie: "Nom propre", nombre: "singular" },
  NNPS: { categorie: "Nom propre", nombre: "plural" },
  JJ: { categorie: "Adjectif qualificatif" },
  JJR: { categorie: "Adjectif qualificatif" },
  JJS: { categorie: "Adjectif qualificatif" },
};

/**
 * A FreeLing Spanish tag → the resolver's vocabulary, or null.
 *
 * `NCFS000` = noun, common, feminine, singular; `VMIP3S0` = verb, main,
 * indicative, present, 3rd person, singular; `VMM02S0` = imperative; `VMG0000`
 * = gerund; `AQ0FS00` = qualificative adjective, feminine singular. Determiners,
 * pronouns and adverbs are dropped (the locale profile owns those).
 */
export function morphoOfEagles(tag) {
  const t = String(tag ?? "").toUpperCase();
  if (t.length < 5) return null;
  if (t[0] === "N") {
    // NC (common) / NP (proper); the rest of the class is closed (dates, units)
    if (t[1] !== "C" && t[1] !== "P") return null;
    return {
      categorie: t[1] === "C" ? "Nom commun" : "Nom propre",
      genre: EAGLES_GENDER[t[2]] ?? "",
      nombre: EAGLES_NUMBER[t[3]] ?? "",
      mode: "",
      temps: "",
      personne: "",
    };
  }
  if (t[0] === "A") {
    // AQ qualificative; AO ordinals and AP possessives are closed-class
    if (t[1] !== "Q") return null;
    return {
      categorie: "Adjectif qualificatif",
      genre: EAGLES_GENDER[t[3]] ?? "",
      nombre: EAGLES_NUMBER[t[4]] ?? "",
      mode: "",
      temps: "",
      personne: "",
    };
  }
  if (t[0] !== "V") return null;
  const nonFinite = EAGLES_NONFINITE[t[2]];
  if (nonFinite) {
    return {
      categorie: "Verbe",
      // `VMP00SF`: a participle states number then gender, after two empty slots.
      genre: EAGLES_GENDER[t[2] === "P" ? t[6] : ""] ?? "",
      nombre: EAGLES_NUMBER[t[2] === "P" ? t[5] : ""] ?? "",
      mode: nonFinite,
      temps: nonFinite === "participle" ? "past" : "",
      personne: "",
    };
  }
  // A conditional is `I` (indicative) + `C` (tense); it is a mood for us, so a
  // note reads "condicional" rather than an empty tense.
  if (t[2] === "I" && t[3] === "C") {
    return {
      categorie: "Verbe", genre: "", nombre: EAGLES_NUMBER[t[5]] ?? "",
      mode: "conditional", temps: "", personne: EAGLES_PERSON(t[4]),
    };
  }
  const mode = EAGLES_MODE[t[2]];
  if (!mode) return null;
  return {
    categorie: "Verbe",
    genre: "",
    nombre: EAGLES_NUMBER[t[5]] ?? "",
    mode,
    temps: EAGLES_TENSE[t[3]] ?? "",
    personne: EAGLES_PERSON(t[4]),
  };
}

function EAGLES_PERSON(char) {
  return { 1: "firstPerson", 2: "secondPerson", 3: "thirdPerson" }[char] ?? "";
}

/** A FreeLing English (Penn Treebank) tag → the resolver's vocabulary, or null. */
export function morphoOfPenn(tag) {
  const t = PENN[String(tag ?? "").toUpperCase()];
  if (!t) return null;
  return {
    categorie: t.categorie ?? "Verbe",
    genre: "",
    nombre: t.nombre ?? "",
    mode: t.mode ?? "",
    temps: t.temps ?? "",
    personne: t.personne ?? "",
  };
}

/** Verbs FreeLing's English dictionary leaves out, as `form TAG` pairs. */
const PENN_MISSING_VERBS = {
  be: "be VB am VBP are VBP is VBZ was VBD were VBD been VBN being VBG",
  do: "do VB do VBP does VBZ did VBD done VBN doing VBG",
  go: "go VB go VBP goes VBZ went VBD gone VBN going VBG",
  have: "have VB have VBP has VBZ had VBD had VBN having VBG",
  need: "need VB need VBP needs VBZ needed VBD needed VBN needing VBG",
};

/**
 * Regular verbs FreeLing gives an unchanged past it took from a homograph (*I
 * wound the clock* is WIND, not WOUND).
 */
const PENN_REGULAR_PAST = new Set(["found", "ground", "saw", "skid", "smelt", "weed", "wound"]);

/** FreeLing's English entries, completed and without its wrong pasts. */
export function fixPenn(entries) {
  const wrong = ({ form, lemma, morpho }) =>
    form === lemma && PENN_REGULAR_PAST.has(lemma) && morpho.categorie === "Verbe" && morpho.temps === "past";
  const missing = Object.entries(PENN_MISSING_VERBS).flatMap(([lemma, forms]) =>
    [...forms.matchAll(/(\S+) (\S+)/g)].map(([, form, tag]) => ({ form, lemma, morpho: morphoOfPenn(tag) }))
  );
  return [...entries.filter((entry) => !wrong(entry)), ...missing];
}

/**
 * Read a directory of FreeLing `entries` files into `{ form, lemma, morpho }`.
 *
 * @param dir a FreeLing `dictionary/entries` directory
 * @param tagset `"eagles"` (Spanish) or `"penn"` (English)
 */
export function readFreeLing(dir, tagset) {
  const decode = tagset === "penn" ? morphoOfPenn : morphoOfEagles;
  const entries = [];
  for (const name of readdirSync(dir).sort()) {
    const file = path.join(dir, name);
    if (!statSync(file).isFile()) continue;
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const cols = line.split(/\s+/);
      if (cols.length < 3) continue;
      const morpho = decode(cols[2]);
      if (!morpho) continue;
      entries.push({ form: cols[0], lemma: cols[1], morpho });
    }
  }
  return tagset === "penn" ? fixPenn(entries) : entries;
}

// ── the map ────────────────────────────────────────────────────────────────

/** CoNLL-U tokens → the common `{ form, lemma, morpho }` row shape. */
export function conlluRows(tokens) {
  const rows = [];
  for (const token of tokens) {
    const morpho = morphoOf(token.upos, token.feats);
    if (morpho) rows.push({ form: token.form, lemma: token.lemma, morpho });
  }
  return rows;
}

const MORPHO_FIELDS = ["categorie", "genre", "nombre", "mode", "temps", "personne"];

/** How much a morphology actually says (`genre`, `nombre`, `mode`… filled in). */
function weight(morpho) {
  return MORPHO_FIELDS.reduce((n, field) => n + (morpho[field] ? 1 : 0), 0);
}

/** Does `rich` say everything `poor` says (so `poor` adds nothing)? */
function covers(rich, poor) {
  return MORPHO_FIELDS.every((field) => !poor[field] || poor[field] === rich[field]);
}

/**
 * Build the map rows: one line per `(form, lemma, reading)`.
 *
 * A pair has as many readings as the language gives it, and the check step needs
 * them all — it stays quiet as soon as one agrees, so a missing one is a false
 * alarm:
 *
 * - another category: `houses → house` is a noun plural and a verb form;
 * - another person or mood: `cantaba` is the 1st *and* the 3rd person;
 * - another spelling of the same fold: `canto` and `cantó` are both the grid
 *   answer `CANTO`.
 *
 * Categories sort alphabetically (`Nom commun` before `Verbe`) and the resolver
 * notes the first reading of a lemma, so an English plural reads "plural of
 * HOUSE". Within a category the richest reading comes first, then source order.
 *
 * Several sources can attest the same reading — FreeLing knows the features, a
 * Wiktionary `form_of` link knows only the lemma — so a reading that says
 * nothing more than a richer one is dropped.
 *
 * @param entries `{ form, lemma, morpho }` from {@link readFreeLing},
 *   {@link conlluRows} or {@link readKaikkiForms}
 * @param dictionary the folded dictionary keys (`dico.txt`)
 * @param spellings folded key → the dictionary's faithful spellings. They spell
 *   the lemma and the lemma-only links; a structured form keeps its source's
 *   accents, which are what tells its readings apart (`CANTO` / `CANTÓ`)
 * @param minLength shortest folded form to keep
 */
export function buildMorphoMap(entries, dictionary, spellings, minLength = 2) {
  /** pair → category → its readings, none covered by another. */
  const pairs = new Map();
  for (const entry of entries) {
    const formKey = fold(entry.form);
    if (formKey.length < minLength || !dictionary.has(formKey)) continue;
    const lemmaKey = fold(entry.lemma);
    if (!lemmaKey) continue;
    const id = `${formKey}\u0000${lemmaKey}`;
    let readings = pairs.get(id);
    if (!readings) {
      readings = new Map();
      pairs.set(id, readings);
    }
    const categorie = entry.morpho.categorie;
    const known = readings.get(categorie) ?? [];
    const dictionarySpelling = spellings.get(formKey)?.[0];
    const form = (categorie ? entry.form.toUpperCase() : dictionarySpelling) ?? entry.form.toUpperCase();
    if (known.some((row) => row.form === form && covers(row, entry.morpho))) continue;
    const lemma = spellings.get(lemmaKey)?.[0] ?? entry.lemma.toUpperCase();
    readings.set(categorie, [
      ...known.filter((row) => row.form !== form || !covers(entry.morpho, row)),
      { formKey, lemmaKey, form, lemma, ...entry.morpho },
    ]);
  }

  const rows = [];
  for (const readings of pairs.values()) {
    for (const list of readings.values()) list.sort((a, b) => weight(b) - weight(a));
    // A morphology-less link is a fallback for the pair, not a reading of its
    // own: keep it only when nothing structured was found.
    const all = [...readings.values()].flat();
    const structured = all.filter((row) => row.categorie);
    rows.push(...(structured.length ? structured : all));
  }
  return rows.sort((a, b) =>
    a.formKey === b.formKey
      ? a.lemmaKey === b.lemmaKey
        ? a.categorie.localeCompare(b.categorie)
        : a.lemmaKey.localeCompare(b.lemmaKey)
      : a.formKey.localeCompare(b.formKey)
  );
}

/** The rows by descending knowability grade of their form; ties keep their order. */
export function commonestFirst(rows, words, grades) {
  const grade = new Map();
  words.forEach((word, i) => {
    const key = fold(word);
    grade.set(key, Math.max(grade.get(key) ?? 0, grades[i] ?? 0));
  });
  return [...rows].sort((a, b) => (grade.get(b.formKey) ?? 0) - (grade.get(a.formKey) ?? 0));
}

/**
 * Folded dictionary keys of `dico.txt`.
 *
 * Not restricted to `A`-`Z`: a ligature survives the fold (`CLINDŒIL`), and it
 * is still a word whose morphology matters. (Only the *grid* placement needs
 * plain letters; see `buildSpacedForms`.)
 */
export function dictionaryKeys(rawWords, minLength = 2) {
  const keys = new Set();
  for (const raw of rawWords) {
    const key = fold(raw);
    if (key.length >= minLength) keys.add(key);
  }
  return keys;
}

/** Every `*.conllu` file under a path, or the path itself when it is a file. */
export function treebankFiles(target) {
  const stat = statSync(target);
  if (!stat.isDirectory()) return [target];
  return readdirSync(target)
    .filter((name) => name.endsWith(".conllu"))
    .sort()
    .map((name) => path.join(target, name));
}

/**
 * Read a Wiktextract JSONL and keep its `form_of` links as `{ form, lemma }`.
 *
 * This is the *only* thing taken from the extract: a `form_of` link says the word
 * is an inflected form of the lemma, and carries no features (Wikcionario does
 * not structure them), so it can only add a lemma link for a form FreeLing does
 * not know — the richest row still wins.
 */
export async function readKaikkiForms(file) {
  const rows = [];
  const lines = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line) continue;
    let entry;
    try { entry = JSON.parse(line); } catch { continue; }
    const form = entry.word;
    if (!form) continue;
    for (const sense of entry.senses ?? []) {
      for (const link of sense.form_of ?? []) {
        if (!link?.word || link.word === form) continue;
        rows.push({
          form,
          lemma: link.word,
          morpho: { categorie: "", genre: "", nombre: "", mode: "", temps: "", personne: "" },
        });
      }
    }
  }
  return rows;
}

function main() {
  const args = process.argv.slice(2);
  const get = (name, def) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : def;
  };
  const locale = get("locale", "es-es");
  const treebank = get("treebank");
  const freeling = get("freeling");
  const tagset = get("tagset", "eagles");
  const kaikkiForms = get("kaikki-forms");
  const outDir = get("out-dir");
  const writeZip = args.includes("--write-zip");
  const minLength = Number(get("min-length", "2"));

  if (!treebank && !freeling && !kaikkiForms) {
    console.error(
      "Nothing to do: pass one of\n" +
        "  --freeling <FreeLing dictionary/entries dir> [--tagset eagles|penn]\n" +
        "  --treebank <dir of *.conllu files or a comma-separated list>\n" +
        "  --kaikki-forms <Wiktextract .jsonl>\n" +
        "See .agents/notes/locale-morphology.md for what each buys."
    );
    process.exit(1);
  }
  if (tagset !== "eagles" && tagset !== "penn") {
    console.error(`--tagset must be eagles or penn, not ${tagset}`);
    process.exit(1);
  }

  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const zipPath = path.join(root, "client/public", `${locale}.zip`);
  if (!existsSync(zipPath)) {
    console.error(`no locale zip at ${zipPath}`);
    process.exit(1);
  }

  const zip = new AdmZip(zipPath);
  const dicoEntry = zip.getEntry("dico.txt");
  const defsEntry = zip.getEntry("definitions.txt");
  if (!dicoEntry) {
    console.error(`no dico.txt in ${zipPath}`);
    process.exit(1);
  }
  // `dico.txt` is comma-separated, but a few entries are glued by a newline
  // where a comma is missing: both are separators (see build-definitions.mjs).
  const rawWords = zip
    .readAsText(dicoEntry)
    .split(/[\n,]/)
    .map((w) => w.trim())
    .filter(Boolean);
  const dictionary = dictionaryKeys(rawWords, minLength);
  const spellings = buildSpellings(rawWords);

  return (async () => {
    const started = Date.now();
    const entries = [];
    const sources = [];

    if (freeling) {
      const free = readFreeLing(path.resolve(freeling), tagset);
      sources.push(`freeling (${tagset}):        ${free.length} lines`);
      for (const row of free) entries.push(row);
    }
    if (treebank) {
      const files = treebank.split(",").flatMap((f) => treebankFiles(path.resolve(f)));
      if (!files.length) {
        console.error(`no *.conllu file under ${treebank}`);
        process.exit(1);
      }
      let tokens = 0;
      for (const file of files) {
        // One file at a time: a whole treebank is ~400 k tokens, past the
        // argument limit of a spread.
        const rows = conlluRows(parseConllu(readFileSync(file, "utf8")));
        tokens += rows.length;
        for (const row of rows) entries.push(row);
      }
      sources.push(`treebank:          ${files.length} files, ${tokens} tokens`);
    }
    if (kaikkiForms) {
      const forms = await readKaikkiForms(path.resolve(kaikkiForms));
      sources.push(`kaikki form_of:    ${forms.length} links`);
      for (const row of forms) entries.push(row);
    }

    let rows = buildMorphoMap(entries, dictionary, spellings, minLength);
    // English has rival spellings of one form (`LEARNED` / `LEARNT`, `DOVE` /
    // `DIVED`): the runtime writes the first it reads, so the commonest leads.
    const freqEntry = zip.getEntry("freq.bin");
    if (tagset === "penn" && freqEntry) rows = commonestFirst(rows, rawWords, decodeFreq(zip.readFile(freqEntry)));

    // Same rule as the French map: only keep a form whose lemma has clues, since
    // a lemma with no clue list has nothing to reuse — or is used in one. A locale whose
    // `definitions.txt` is empty keeps everything — the map is then the only
    // asset there is, and it is what the resolver will use once clues exist.
    const defined = new Set();
    /** Every word the clues are written with. */
    const clueWords = new Set();
    for (const line of (defsEntry ? zip.readAsText(defsEntry) : "").split("\n")) {
      const comma = line.indexOf(",");
      if (comma < 0) continue;
      const key = fold(line.slice(0, comma));
      if (key) defined.add(key);
      for (const word of line.slice(comma + 1).match(/\p{L}+/gu) ?? []) clueWords.add(fold(word));
    }
    // A clue is re-inflected through its own words, so their lemmas stay too,
    // clue or not (`RESARCIR UN DAÑO` needs the paradigm of RESARCIR).
    const kept = new Set(defined);
    for (const row of rows) if (row.categorie && clueWords.has(row.formKey)) kept.add(row.lemmaKey);
    const pruned = defined.size > 0 && !args.includes("--all-lemmas") ? rows.filter((r) => kept.has(r.lemmaKey)) : rows;
    const mapText = pruned.map(formatMapLine).join("\n") + "\n";

    const lemmas = new Set(pruned.map((r) => r.lemmaKey));
    const covered = new Set(pruned.map((r) => r.formKey));
    const reachable = new Set();
    for (const row of pruned) if (defined.has(row.lemmaKey)) reachable.add(row.formKey);
    let resolvable = 0;
    for (const key of dictionary) if (defined.has(key) || reachable.has(key)) resolvable++;
    const pct = (n) => `${((100 * n) / dictionary.size).toFixed(1)}%`;
    console.log(
      `locale:            ${locale}\n` +
        `sources:           ${sources.join("; ")}\n` +
        `dictionary forms:  ${dictionary.size}\n` +
        `defined forms:     ${defined.size}\n` +
        `map lines:         ${pruned.length} (${rows.length - pruned.length} dropped: lemma without clues, nor used in one)\n` +
        `lemmas:            ${lemmas.size}\n` +
        `forms covered:     ${covered.size} (${pct(covered.size)} of the dictionary)\n` +
        `forms resolvable:  ${resolvable} (${pct(resolvable)}: own clue or a defined lemma)\n` +
        `morpho-map.txt:    ${(Buffer.byteLength(mapText) / 1048576).toFixed(2)} MB\n` +
        `took:              ${((Date.now() - started) / 1000).toFixed(0)} s`
    );
    if (!defined.size) {
      console.warn(
        `\nwarning: ${locale}'s definitions.txt is empty, so no form can resolve yet.\n` +
          `         The map is complete but inert until the locale ships clues (phase C).`
      );
    }

    if (outDir) {
      mkdirSync(outDir, { recursive: true });
      writeFileSync(path.join(outDir, "morpho-map.txt"), mapText);
      console.log(`wrote ${outDir}/morpho-map.txt`);
    }
    if (writeZip) {
      copyFileSync(zipPath, `${zipPath}.bak`);
      const updated = new AdmZip(zipPath);
      const entry = updated.getEntry("morpho-map.txt");
      // `updateFile` silently ignores a missing entry, so add it the first time.
      if (entry) updated.updateFile("morpho-map.txt", Buffer.from(mapText));
      else updated.addFile("morpho-map.txt", Buffer.from(mapText));
      updated.writeZip(zipPath);
      console.log(`updated ${zipPath} (backup at ${zipPath}.bak)`);
    }
  })();
}

// Only build when run directly; the helpers are exported for `scripts/*.test.mjs`.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
