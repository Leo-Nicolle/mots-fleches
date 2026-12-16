#!/usr/bin/env node
/**
 * Merge the clue lists two providers generated for the **same words**, dedupe
 * them, and replace the lines an earlier pass wrote.
 *
 * Why a separate pass: `generate-clues.mjs` writes into its own namespace, so two
 * providers produce two candidate lists for one answer and neither can be
 * "the" file. This script turns them into one line per word — provider order
 * preserved (the winner's clues first), exact duplicates folded away, near
 * duplicates optional — and swaps out the earlier lines (`flat` style) so the
 * dictionary keeps the better text, not both.
 *
 * The replacement is fold-exact and key-scoped: only the keys this run merges
 * lose their old line, and a word that got no usable clue from either provider
 * keeps whatever it had. Source lines are never touched (they share no key with
 * a generated word).
 *
 * Usage:
 *   node scripts/merge-clue-providers.mjs --dry-run
 *   node scripts/merge-clue-providers.mjs --write-zip
 *
 * Flags:
 *   --locale <key>      locale zip (default fr-fr)
 *   --zip <path>        write into this zip instead
 *   --style <name>      the style both runs used (default corpus)
 *   --from <a,b>        providers, in priority order (default deepseek,openai)
 *   --files <a,b>       read these generated files instead of the namespaces
 *   --max-clues <n>     clues kept per word after dedupe (default 3)
 *   --near-dup <ratio>  drop a clue whose content-word Jaccard with a kept one is
 *                       ≥ ratio (default 0.8; `off` disables)
 *   --cache-dir <dir>   default `.cache/llm-clues`
 *   --out-dir <dir>     where the merged file and its report go (default
 *                       `<cache-dir>/{locale}.{style}.merged`)
 *   --write-zip         replace the merged keys' lines in the zip (backup first)
 *   --dry-run           read, merge and report; write nothing
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import AdmZip from "adm-zip";
import { dedupeClues, fold } from "./build-definitions.mjs";
import {
  STYLES,
  formatGenerated,
  mergeGenerated,
  outDirFor,
  parseGeneratedRows,
} from "./generate-clues.mjs";
import { PROVIDERS, providerFor } from "./lib/llm.mjs";

/** Words that carry no meaning of their own when comparing two clues. */
const STOPWORDS = new Set(
  "DE LA LE LES UN UNE DES DU AU AUX EN À A ET OU D L S QUE QUI QUI NE PAS SE SA SON SES CE CET CETTE CES IL ELLE ON NOUS VOUS ILS ELLES EST SONT POUR PAR AVEC SUR".split(
    /\s+/
  )
);

/** The content words of a clue, folded and sorted, for a near-duplicate test. */
export function contentWords(clue) {
  return new Set(
    clue
      .split(/[^A-Za-zÀ-ÖØ-öø-ÿŒœÆæ]+/)
      .map((word) => fold(word))
      .filter((word) => word && word.length > 1 && !STOPWORDS.has(word))
  );
}

/** Jaccard similarity of two token sets (0 when either is empty). */
export function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection++;
  return intersection / (a.size + b.size - intersection);
}

/**
 * Merge the per-provider clue lists of one word.
 *
 * @param {{provider: string, clues: string[]}[]} sources in priority order
 * @param {{maxClues?: number, nearDup?: number|null}} options
 * @returns {{clues: string[], kept: {provider: string}[], dropped: {exact: number, near: number, capped: number}}}
 */
export function mergeClues(sources, { maxClues = 3, nearDup = 0.8 } = {}) {
  const clues = [];
  const seen = new Set(); // folded clue, exact duplicates
  const sets = []; // content-word set of each kept clue
  const dropped = { exact: 0, near: 0, capped: 0 };
  for (const source of sources) {
    for (const clue of source.clues) {
      if (clues.length >= maxClues) {
        dropped.capped++;
        continue;
      }
      const folded = fold(clue);
      if (seen.has(folded)) {
        dropped.exact++;
        continue;
      }
      const contents = contentWords(clue);
      if (nearDup !== null && sets.some((other) => jaccard(contents, other) >= nearDup)) {
        dropped.near++;
        continue;
      }
      seen.add(folded);
      sets.push(contents);
      clues.push(clue);
    }
  }
  return { clues, dropped };
}

/**
 * Merge every word the provider files share. `rows` are
 * `{provider, rows: {key, word, clues}[]}`, in priority order.
 *
 * @returns {{entries: {key: string, word: string, clues: string[]}[],
 *   stats: {words: number, multiProvider: number, singleProvider: number,
 *   clues: number, dropped: {exact: number, near: number, capped: number}}}}
 */
export function mergeProviderRows({ sources, maxClues = 3, nearDup = 0.8 }) {
  const byKey = new Map();
  for (const source of sources) {
    for (const row of source.rows) {
      const entry = byKey.get(row.key);
      if (entry) {
        entry.perProvider.push({ provider: source.provider, clues: row.clues });
        if (entry.word !== row.word) entry.spellings.add(row.word);
      } else {
        byKey.set(row.key, {
          key: row.key,
          word: row.word,
          spellings: new Set([row.word]),
          perProvider: [{ provider: source.provider, clues: row.clues }],
        });
      }
    }
  }
  const entries = [];
  const stats = {
    words: 0,
    multiProvider: 0,
    singleProvider: 0,
    clues: 0,
    dropped: { exact: 0, near: 0, capped: 0 },
  };
  for (const entry of byKey.values()) {
    const merged = mergeClues(entry.perProvider, { maxClues, nearDup });
    if (!merged.clues.length) continue;
    entries.push({ key: entry.key, word: entry.word, clues: merged.clues });
    stats.words++;
    stats.clues += merged.clues.length;
    if (entry.perProvider.length > 1) stats.multiProvider++;
    else stats.singleProvider++;
    for (const [reason, count] of Object.entries(merged.dropped)) stats.dropped[reason] += count;
  }
  entries.sort((a, b) => a.key.localeCompare(b.key));
  return { entries, stats };
}

/** The markdown report: what merged, what was dropped, what stayed alone. */
export function renderMergeReport({ stats, sources, style, maxClues, nearDup, zipPath, wrote }) {
  const lines = [
    `# Merge des fournisseurs — ${style}`,
    "",
    `Sources, dans l'ordre de priorité : ${sources.map((s) => `\`${s.provider}\``).join(" → ")}. ` +
      `Au plus ${maxClues} définitions par mot après fusion` +
      (nearDup === null ? ", dédoublonnage exact seulement." : `, quasi-doublons (Jaccard ≥ ${nearDup}) écartés.`),
    "",
    "| | |",
    "|---|---|",
    `| mots fusionnés | ${stats.words} |`,
    `| … couverts par les deux fournisseurs | ${stats.multiProvider} |`,
    `| … couverts par un seul | ${stats.singleProvider} |`,
    `| définitions retenues | ${stats.clues} |`,
    `| doublons exacts écartés | ${stats.dropped.exact} |`,
    `| quasi-doublons écartés | ${stats.dropped.near} |`,
    `| au-delà du plafond | ${stats.dropped.capped} |`,
    `| zip | ${wrote ? `réécrit (${zipPath})` : "non touché (`--write-zip` pour appliquer)"} |`,
    "",
    ...(stats.dropped.exact
      ? [
          "Les doublons exacts sont des définitions identiques entre fournisseurs (même texte replié), " +
            "que la fusion aurait sinon affichées deux fois.",
          "",
        ]
      : []),
  ];
  return lines.join("\n");
}

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const args = process.argv.slice(2);
  const flags = new Map();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith("--")) continue;
    const name = arg.slice(2);
    const next = args[i + 1];
    if (next === undefined || next.startsWith("--")) flags.set(name, true);
    else {
      flags.set(name, next);
      i++;
    }
  }
  const get = (name, fallback) => (flags.has(name) ? flags.get(name) : fallback);
  const number = (name, fallback) => Number(get(name, fallback));

  const locale = String(get("locale", "fr-fr"));
  const style = String(get("style", "corpus"));
  if (!STYLES[style]) {
    console.error(`--style must be one of ${Object.keys(STYLES).join(", ")}`);
    process.exit(1);
  }
  const providers = String(get("from", "deepseek,openai")).split(",").map((id) => id.trim()).filter(Boolean);
  for (const id of providers) providerFor(id);
  const maxClues = Math.max(1, number("max-clues", 3));
  const nearDup = String(get("near-dup", "0.8")) === "off" ? null : Math.max(0, number("near-dup", 0.8));
  const cacheDir = path.resolve(root, String(get("cache-dir", ".cache/llm-clues")));
  const outDir = path.resolve(
    root,
    String(get("out-dir", path.join(cacheDir, `${locale}.${style}.merged`)))
  );
  const zipPath = path.resolve(root, String(get("zip", path.join("client/public", `${locale}.zip`))));
  const writeZip = flags.has("write-zip");
  const dryRun = flags.has("dry-run");

  const explicitFiles = typeof get("files", "") === "string" ? String(get("files", "")).split(",") : [];
  const sources = [];
  for (const [index, provider] of providers.entries()) {
    const file = explicitFiles[index]
      ? path.resolve(root, explicitFiles[index])
      : path.join(outDirFor({ cacheDir, locale, style, provider }), "definitions.generated.txt");
    if (!existsSync(file)) {
      console.error(
        `no generated file for ${provider}: ${path.relative(root, file)}\n` +
          `run it first:  node scripts/generate-clues.mjs --provider ${provider} --style ${style} --redo --write-zip`
      );
      process.exit(1);
    }
    sources.push({ provider, rows: parseGeneratedRows(readFileSync(file, "utf8")) });
  }

  const zip = new AdmZip(zipPath);
  const definitionsText = zip.readAsText(zip.getEntry("definitions.txt"));
  const { entries, stats } = mergeProviderRows({ sources, maxClues, nearDup });
  const mergedText = `${formatGenerated(entries)}\n`;
  const merged = mergeGenerated({
    definitionsText,
    entries,
    replace: new Set(entries.map((entry) => entry.key)),
  });

  const report = renderMergeReport({
    stats,
    sources,
    style,
    maxClues,
    nearDup,
    zipPath: path.relative(root, zipPath),
    wrote: writeZip && !dryRun,
  });
  console.log(
    `providers:         ${providers.join(" → ")}\n` +
      `mots fusionnés:     ${stats.words} (${stats.multiProvider} par les deux, ${stats.singleProvider} par un seul)\n` +
      `définitions:       ${stats.clues} retenues · ${stats.dropped.exact} doublons exacts · ${stats.dropped.near} quasi · ${stats.dropped.capped} au-delà du plafond\n` +
      `lignes:            ${merged.replaced} anciennes remplacées, ${merged.added} écrites, ${merged.skipped} inchangées\n` +
      `densité:           ${(stats.clues / Math.max(1, stats.words)).toFixed(2)} définitions par mot` +
      (nearDup !== null ? `, quasi-doublons ≤ ${nearDup}` : ""),
  );

  if (dryRun) {
    console.log(`\n(dry-run) rapport et fichier fusionné non écrits`);
    return;
  }

  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, "definitions.merged.txt"), mergedText);
  writeFileSync(path.join(outDir, "report.md"), `${report}\n`);
  writeFileSync(
    path.join(outDir, "report.json"),
    `${JSON.stringify({ locale, style, providers, maxClues, nearDup, stats, merged: { replaced: merged.replaced, added: merged.added } }, null, 2)}\n`
  );
  console.log(`écrit ${path.relative(root, path.join(outDir, "definitions.merged.txt"))} et report.md`);

  if (!writeZip) {
    console.log(`zip non touché — relancer avec --write-zip pour appliquer`);
    return;
  }
  if (!merged.added) {
    console.log(`zip non touché : rien à remplacer (${merged.skipped} clés déjà à jour)`);
    return;
  }
  copyFileSync(zipPath, `${zipPath}.bak`);
  const updated = new AdmZip(zipPath);
  updated.updateFile("definitions.txt", Buffer.from(merged.text));
  updated.writeZip(zipPath);
  console.log(
    `zip réécrit : ${path.relative(root, zipPath)} (${merged.replaced} lignes remplacées, sauvegarde .bak)`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`\n${error?.message ?? error}`);
    process.exit(1);
  });
}
