#!/usr/bin/env node
/**
 * Lemma-level definitions + a morphology map, from a locale zip.
 *
 * Instead of shipping one clue-list per inflected form (repetitive), this emits:
 *
 *   1. `definitions.txt` — ONE line per LEMMA: `LEMMA,"clue1","clue2"…`. All the
 *      clues found on the lemma's inflected forms are merged into the lemma's
 *      line (deduped, order kept), so the client resolves any form by walking
 *      form → lemma → clues.
 *
 *   2. `morphalou-map.txt` — TSV, one line per dictionary word:
 *      `FORM\tLEMMA\tCATEGORIE\tGENRE\tNOMBRE\tMODE\tTEMPS\tPERSONNE`
 *      (identity `FORM→FORM` and empty morpho for words Morphalou doesn't know).
 *      This is the enabler for runtime resolution AND for the "definition
 *      follows the word's inflection" checker (définition accordée).
 *
 * Usage:
 *   node scripts/build-definitions.mjs --morphalou /path/to/Morphalou3.1_formatCSV
 *     [--locale fr-fr] [--out-dir path] [--write-zip]
 *
 * Flags:
 *   --morphalou  directory of the Morphalou per-category CSVs (required)
 *   --locale     locale key matching client/public/{locale}.zip (default fr-fr)
 *   --out-dir    directory to write definitions.txt + morphalou-map.txt into
 *   --write-zip  replace/append both files inside the locale zip (backup first)
 */
import { readFileSync, writeFileSync, readdirSync, copyFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import AdmZip from "adm-zip";

/** Dictionary word normalization — mirrors client/src/worker/utils/dico.ts. */
function normalizeDictWord(w) {
  return w
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ ?'?-?/g, "")
    .toUpperCase();
}

/** Split the quoted `"clue1","clue2"` tail of a definitions line. */
function parseClues(rest) {
  const clues = [];
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] !== '"') continue;
    const start = ++i;
    while (i < rest.length && rest[i] !== '"') i++;
    clues.push(rest.slice(start, i));
  }
  return clues;
}

/** Read definitions.txt -> Map<normalizedForm, { word, clues[] }>. */
function parseDefinitions(text) {
  const byWord = new Map();
  for (const line of text.split("\n")) {
    const idx = line.indexOf(",");
    if (idx < 0) continue;
    const word = line.slice(0, idx);
    const key = normalizeDictWord(word);
    if (!key || byWord.has(key)) continue;
    byWord.set(key, { word, clues: parseClues(line.slice(idx + 1)) });
  }
  return byWord;
}

/**
 * Parse Morphalou CSVs -> `form -> meta[]`. A form can map to several lemmas
 * once accents are stripped (`CHATTE` = feminine of `CHAT` *and* participle of
 * `CHATTER`); callers pick among the candidates.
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
        lemma = normalizeDictWord(c[0]);
        categorie = c[2] || "";
      }
      const form = normalizeDictWord(c[9] || "");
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

/** Pick the best candidate meta for a form, preferring a lemma that has clues. */
function bestMeta(metas, definedLemmas, definedForms) {
  if (!metas || metas.length === 0) return null;
  for (const m of metas) if (definedLemmas.has(m.lemma)) return m;
  for (const m of metas) if (definedForms.has(m.lemma)) return m;
  return metas[0];
}

function main() {
  const args = process.argv.slice(2);
  const get = (name, def) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : def;
  };
  const morphalouDir = get("morphalou");
  if (!morphalouDir) {
    console.error("Missing --morphalou <dir of Morphalou3.1_formatCSV>");
    process.exit(1);
  }
  const locale = get("locale", "fr-fr");
  const outDir = get("out-dir");
  const writeZip = args.includes("--write-zip");

  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const zipPath = path.join(root, "client/public", `${locale}.zip`);

  const zip = new AdmZip(zipPath);
  const dicoEntry = zip.getEntry("dico.txt");
  const defsEntry = zip.getEntry("definitions.txt");
  if (!dicoEntry || !defsEntry) {
    console.error(`no dico.txt/definitions.txt in ${zipPath}`);
    process.exit(1);
  }

  const words = new Set();
  for (const w of zip.readAsText(dicoEntry).split(",")) {
    const n = normalizeDictWord(w);
    if (n.length >= 2) words.add(n);
  }
  const byWord = parseDefinitions(zip.readAsText(defsEntry));
  const form2metas = parseMorphalou(morphalouDir);

  // 1) Lemma-level definitions: merge clues of all defined forms onto the lemma.
  //    A defined form goes to the candidate lemma that is itself a defined form.
  const definedForms = new Set(byWord.keys());
  const noLemmas = new Set();
  const lemmaClues = new Map(); // lemma -> { clues: string[], seen: Set }
  for (const form of byWord.keys()) {
    const meta = bestMeta(form2metas.get(form), noLemmas, definedForms);
    const lemma = meta?.lemma ?? form;
    if (!lemmaClues.has(lemma)) lemmaClues.set(lemma, { clues: [], seen: new Set() });
    const entry = lemmaClues.get(lemma);
    for (const c of byWord.get(form).clues) {
      if (!entry.seen.has(c)) {
        entry.seen.add(c);
        entry.clues.push(c);
      }
    }
  }

  const definitionLines = [...lemmaClues.keys()].sort().map(
    (lemma) => `${lemma},${lemmaClues.get(lemma).clues.map((c) => `"${c}"`).join(",")}`
  );
  const definitionsText = definitionLines.join("\n") + "\n";

  // 2) Morphology map for every dictionary word, preferring a defined lemma.
  const definedLemmas = new Set(lemmaClues.keys());
  const mapLines = [...words].sort().map((form) => {
    const meta = bestMeta(form2metas.get(form), definedLemmas, definedForms);
    if (!meta) return `${form}\t${form}\t\t\t\t\t\t`;
    return [
      form, meta.lemma, meta.categorie, meta.genre, meta.nombre, meta.mode, meta.temps, meta.personne,
    ].join("\t");
  });
  const mapText = mapLines.join("\n") + "\n";

  if (outDir) {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(path.join(outDir, "definitions.txt"), definitionsText);
    writeFileSync(path.join(outDir, "morphalou-map.txt"), mapText);
  }
  if (writeZip) {
    copyFileSync(zipPath, `${zipPath}.bak`);
    zip.updateFile("definitions.txt", Buffer.from(definitionsText));
    zip.addFile("morphalou-map.txt", Buffer.from(mapText));
    zip.writeZip(zipPath);
  }

  const coveredLemmas = [...words].filter((w) => {
    const meta = bestMeta(form2metas.get(w), definedLemmas, definedForms);
    return lemmaClues.has(meta?.lemma ?? w);
  }).length;

  console.log(
    `dictionary words:       ${words.size}\n` +
      `defined forms before:   ${byWord.size}\n` +
      `distinct lemmas after:  ${lemmaClues.size}\n` +
      `forms covered via lemma:${coveredLemmas} (${(100 * coveredLemmas / words.size).toFixed(1)}%)\n` +
      `definitions.txt size:   ${(Buffer.byteLength(definitionsText) / 1048576).toFixed(2)} MB\n` +
      `morphalou-map.txt size: ${(Buffer.byteLength(mapText) / 1048576).toFixed(2)} MB`
  );
  if (outDir) console.log(`wrote ${outDir}/definitions.txt and ${outDir}/morphalou-map.txt`);
  if (writeZip) console.log(`updated ${zipPath} (backup at ${zipPath}.bak)`);
}

main();
