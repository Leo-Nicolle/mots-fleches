#!/usr/bin/env node
/**
 * Compare two clue providers on **the same words**, and write the verdict as a
 * side-by-side table rather than a memory of the output.
 *
 * The two runs share every choice except the provider: the word list (written
 * once to a file), the style and its learned profile, the temperature, the
 * length window, the batch size. Each provider writes into its own namespace
 * (`{locale}.{style}.{provider}.jsonl` in the cache, `{locale}.{style}.{provider}/`
 * for its artifacts — see `cachePathFor`), so nothing is overwritten and the
 * comparison can be re-read later.
 *
 * Usage:
 *   DEEPSEEK_API_KEY=… OPENAI_API_KEY=… node scripts/compare-clue-providers.mjs
 *   node scripts/compare-clue-providers.mjs --limit 200 --style corpus
 *   node scripts/compare-clue-providers.mjs --providers deepseek,openai --words "CHAT,CHATTE"
 *
 * Flags:
 *   --locale <key>      locale zip (default fr-fr)
 *   --zip <path>        read this zip instead
 *   --providers <a,b>   the two providers (default `deepseek,openai`)
 *   --style <name>      register both runs use (default `corpus` — the learned one)
 *   --limit <n>         how many words to compare (default 200)
 *   --words <a,b,…>     compare exactly these words (skips the selection)
 *   --seed <text>       selection seed when the words come from the generator's
 *                       own output (default `compare`)
 *   --freq <path|auto|off>  frequency order of the selection (default auto: the
 *                       most frequent words first, which is what a grid meets)
 *   --reuse             keep what a side already generated for these words and
 *                       ask only what is missing (frugal; the default re-asks so
 *                       both sides answer the same words in the same register)
 *   --out <path>        comparison report (default
 *                       `<cache-dir>/compare/{locale}-{style}-{a}-vs-{b}.md`)
 *   --cache-dir <dir>   default `.cache/llm-clues`
 *   --dry-run           select the words and print the plan; run nothing
 *   --a-key / --b-key, --a-base-url / --b-base-url, --a-model / --b-model
 *                       rehearsal against two mocks, or a per-side override
 */
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import AdmZip from "adm-zip";
import { fold, readCorpusSpellings } from "./build-definitions.mjs";
import {
  STYLES,
  cachePathFor,
  estimateTokens,
  outDirFor,
  parseCache,
  parseGeneratedKeys,
  parseGeneratedRows,
  selectRedo,
  splitDico,
} from "./generate-clues.mjs";
import { estimateUsd, formatUsd, pricesFor, providerFor } from "./lib/llm.mjs";

/** The words both runs will be asked about. */
export function pickWords({ words, generatedKeys, only = null, limit = null, rank = new Map() }) {
  const entries = selectRedo({ words, generatedKeys, only });
  const order = (entry) => rank.get(entry.key) ?? Number.POSITIVE_INFINITY;
  entries.sort((a, b) => order(a) - order(b) || a.key.localeCompare(b.key));
  return limit === null ? entries : entries.slice(0, limit);
}

/** Mean of an array, 0 when empty. */
const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);

/**
 * The numbers a side is judged on: coverage, clue shape (the thing that made the
 * flat run feel boring), rejection counts, tokens and cost.
 */
export function sideStats({ rows, report }) {
  const clues = rows.flatMap((row) => row.clues);
  const words = (clue) => clue.split(/\s+/).filter(Boolean).length;
  const share = (predicate) =>
    clues.length ? Math.round((1000 * clues.filter(predicate).length) / clues.length) / 10 : 0;
  const rejected = report?.rejected ?? [];
  const byReason = new Map();
  for (const item of rejected) byReason.set(item.reason, (byReason.get(item.reason) ?? 0) + 1);
  return {
    words: rows.length,
    clues: clues.length,
    cluesPerWord: rows.length ? Math.round((10 * clues.length) / rows.length) / 10 : 0,
    meanLength: Math.round(mean(clues.map((clue) => clue.length))),
    upTo20: share((clue) => clue.length <= 20),
    oneWord: share((clue) => words(clue) === 1),
    fourPlus: share((clue) => words(clue) >= 4),
    rejected: rejected.length,
    byReason: Object.fromEntries([...byReason].sort((a, b) => b[1] - a[1])),
    promptTokens: report?.usage?.promptTokens ?? 0,
    completionTokens: report?.usage?.completionTokens ?? 0,
    cost: estimateUsd(report?.model ?? "", report?.usage ?? {}) ?? null,
    wallClock: report?.wallClockSeconds ?? null,
    leftovers: report?.leftovers?.length ?? 0,
  };
}

/**
 * Render the comparison. The per-word table is the point: two clue lists for one
 * answer is what a human (or a model) can actually judge.
 */
export function renderComparison({
  rowsA,
  rowsB,
  statsA,
  statsB,
  sideA,
  sideB,
  style,
  words,
  profile,
  generatedAt = new Date().toISOString().slice(0, 10),
}) {
  const byKey = (rows) => new Map(rows.map((row) => [row.key, row]));
  const mapA = byKey(rowsA);
  const mapB = byKey(rowsB);
  const bothMissing = words.filter((entry) => !mapA.has(entry.key) && !mapB.has(entry.key));
  const onlyA = words.filter((entry) => mapA.has(entry.key) && !mapB.has(entry.key));
  const onlyB = words.filter((entry) => !mapA.has(entry.key) && mapB.has(entry.key));

  const cell = (map, key) => {
    const row = map.get(key);
    if (!row) return "—";
    return row.clues.map((clue) => `« ${clue} »`).join("<br>").replace(/\|/g, "\\|");
  };
  const quote = (map, key) => map.get(key)?.clues.join(" ") ?? "";

  const table = (label, stats) =>
    `| ${label} | ${stats.words} | ${stats.clues} | ${stats.cluesPerWord} | ${stats.meanLength} | ` +
    `${stats.upTo20} % | ${stats.oneWord} % | ${stats.fourPlus} % | ${stats.rejected} | ` +
    `${(stats.promptTokens / 1000).toFixed(1)}k / ${(stats.completionTokens / 1000).toFixed(1)}k | ` +
    `${formatUsd(stats.cost)} | ${stats.wallClock ?? "?"} s |`;

  const lines = [
    `# ${sideA.label} vs ${sideB.label} — ${words.length} mots, style \`${style}\` (${generatedAt})`,
    "",
    `Même liste de mots, même style, même profil : ${profile ? `\`${profile}\`` : "prompt intégré"}. ` +
      `Chaque exécution écrit dans son propre fichier (${sideA.namespace}, ${sideB.namespace}).`,
    "",
    "| | mots | déf. | déf./mot | longueur moy. | ≤ 20 car. | 1 mot | 4 mots+ | rejets | in/out | coût | durée |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|",
    table(sideA.label, statsA),
    table(sideB.label, statsB),
    "",
    ...(onlyA.length
      ? [`**${onlyA.length} mot(s) que ${sideB.label} n'a pas couverts** : ${onlyA.map((entry) => entry.word).slice(0, 20).join(", ")}`, ""]
      : []),
    ...(onlyB.length
      ? [`**${onlyB.length} mot(s) que ${sideA.label} n'a pas couverts** : ${onlyB.map((entry) => entry.word).slice(0, 20).join(", ")}`, ""]
      : []),
    ...(bothMissing.length
      ? [`**${bothMissing.length} mot(s) sans définition des deux côtés** : ${bothMissing.map((entry) => entry.word).slice(0, 20).join(", ")}`, ""]
      : []),
    "## Mot à mot",
    "",
    `| mot | ${sideA.label} | ${sideB.label} |`,
    "|---|---|---|",
    ...words.map(
      (entry) => `| **${entry.word}** | ${cell(mapA, entry.key)} | ${cell(mapB, entry.key)} |`
    ),
    "",
    "## Rejets (ce que les règles ont écarté)",
    "",
    `- ${sideA.label} : ${JSON.stringify(statsA.byReason)}`,
    `- ${sideB.label} : ${JSON.stringify(statsB.byReason)}`,
    "",
    "## Lecture",
    "",
    "Les chiffres disent la forme (longueur, part de synonymes secs, rejets), le tableau dit le",
    "registre. Juger demande de lire une vingtaine de lignes, pas les totaux.",
    "",
    ...words
      .slice(0, 12)
      .map((entry) => `- **${entry.word}** — ${sideA.label} : ${quote(mapA, entry.key) || "—"} · ${sideB.label} : ${quote(mapB, entry.key) || "—"}`),
    "",
  ];
  return lines.join("\n");
}

/**
 * The argv of one side. Exported because the rule it encodes is the whole point
 * of the tool: both sides are asked **the same words**, which means re-asking
 * words a side already has (`--force`) unless the operator chose `--reuse`.
 */
export function buildSideArgs({
  locale,
  provider,
  style,
  listPath,
  cacheDir,
  outDir,
  flags = new Map(),
  force = true,
  id = provider,
}) {
  const args = [
    "--locale", locale,
    "--provider", provider,
    "--style", style,
    "--redo",
    "--words-file", listPath,
    "--cache-dir", cacheDir,
    "--out-dir", outDir,
    "--freq", "off",
  ];
  for (const flag of ["batch", "max-clues", "max-len", "min-len", "temperature", "attempts", "concurrency"]) {
    if (flags.has(flag)) args.push(`--${flag}`, String(flags.get(flag)));
  }
  if (flags.has(`${id}-model`)) args.push("--model", String(flags.get(`${id}-model`)));
  if (flags.has(`${id}-base-url`)) args.push("--base-url", String(flags.get(`${id}-base-url`)));
  if (flags.has(`${id}-key`)) args.push("--api-key", String(flags.get(`${id}-key`)));
  if (force) args.push("--force");
  return args;
}

/** Run one side as a child process, so each run is a normal, killable batch. */
function runSide({ scriptPath, args, cwd }) {
  return new Promise((resolve, reject) => {
    execFile(process.execPath, [scriptPath, ...args], { cwd, maxBuffer: 32 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(`${path.basename(scriptPath)} ${args.slice(0, 4).join(" ")} failed:\n${stderr || error.message}`));
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

async function main() {
  const started = Date.now();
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
  const [idA, idB] = String(get("providers", "deepseek,openai")).split(",").map((id) => id.trim());
  const infoA = providerFor(idA);
  const infoB = providerFor(idB);
  const limit = Math.max(1, number("limit", 200));
  const seed = String(get("seed", "compare"));
  const dryRun = flags.has("dry-run");
  // A comparison asks both sides the same words; keeping a side's older answers
  // is opt-in, because it makes the sample asymmetric.
  const force = !flags.has("reuse");
  const cacheDir = path.resolve(root, String(get("cache-dir", ".cache/llm-clues")));
  const zipPath = path.resolve(root, String(get("zip", path.join("client/public", `${locale}.zip`))));
  const explicitWords = typeof get("words", "") === "string" ? String(get("words", "")).split(",").map((w) => w.trim()).filter(Boolean) : [];
  const profilePath = path.resolve(
    root,
    String(get("style-profile", path.join("scripts/assets", `clue-style.${locale}.md`)))
  );

  if (!existsSync(zipPath)) {
    console.error(`no ${zipPath}`);
    process.exit(1);
  }

  // ── the words: one list, written once, handed to both runs ────────────────
  const zip = new AdmZip(zipPath);
  const words = splitDico(zip.readAsText(zip.getEntry("dico.txt")));
  let candidates;
  if (explicitWords.length) {
    candidates = selectRedo({
      words,
      generatedKeys: new Set(explicitWords.map((word) => fold(word))),
      only: explicitWords,
    });
  } else {
    const generatedKeys = new Set();
    for (const candidate of [
      path.join(cacheDir, `${locale}.jsonl`),
      cachePathFor({ cacheDir, locale, style, provider: "deepseek" }),
      path.join(cacheDir, locale, "definitions.generated.txt"),
    ]) {
      if (!existsSync(candidate)) continue;
      const text = readFileSync(candidate, "utf8");
      const keys = candidate.endsWith(".jsonl")
        ? parseCache(text, { maxLen: 1000, minLen: 1, version: null }).keys()
        : parseGeneratedKeys(text);
      for (const key of keys) generatedKeys.add(key);
    }
    if (!generatedKeys.size) {
      console.error(
        `nothing to compare: ${path.relative(root, cacheDir)} has no generated lines for ${locale}.\n` +
          `Generate some first (node scripts/generate-clues.mjs --write-zip), or pass --words.`
      );
      process.exit(1);
    }
    let rank = new Map();
    const freqPath = String(get("freq", "auto"));
    if (freqPath !== "off") {
      const resolved = freqPath === "auto" ? path.join(root, "cc.fr.300.vec.gz") : path.resolve(root, freqPath);
      if (existsSync(resolved)) {
        const needed = new Set(generatedKeys);
        const corpus = await readCorpusSpellings(resolved, needed, 400000);
        rank = new Map([...corpus].map(([key, list]) => [key, Math.min(...list.map((entry) => entry.rank))]));
      } else if (freqPath !== "auto") {
        console.error(`--freq ${resolved} does not exist (use --freq off)`);
        process.exit(1);
      }
    }
    candidates = pickWords({ words, generatedKeys, limit, rank });
  }

  if (!candidates.length) {
    console.error("no word to compare");
    process.exit(1);
  }
  const wordsToAsk = candidates.slice(0, limit);
  const runDir = path.join(cacheDir, "compare", `${new Date().toISOString().replace(/[:.]/g, "-")}`);
  const listPath = path.join(runDir, "words.txt");
  mkdirSync(runDir, { recursive: true });
  writeFileSync(listPath, `${wordsToAsk.map((entry) => entry.word).join("\n")}\n`);

  const outPath = path.resolve(
    root,
    String(
      get(
        "out",
        path.join(cacheDir, "compare", `${locale}-${style}-${infoA.id}-vs-${infoB.id}.md`)
      )
    )
  );

  const sides = [infoA, infoB].map((info) => ({
    info,
    label: info.label,
    namespace: path.relative(root, cachePathFor({ cacheDir, locale, style, provider: info.id })),
    outDir: outDirFor({ cacheDir, locale, style, provider: info.id }),
  }));

  console.log(
    `comparison:        ${sides[0].label} vs ${sides[1].label}, ${wordsToAsk.length} mots, style ${style}\n` +
      `words:             ${path.relative(root, listPath)}\n` +
      `profiles:          ${profilePath ? path.relative(root, profilePath) : "—"}\n` +
      `namespaces:        ${sides[0].namespace} · ${sides[1].namespace}\n` +
      `re-ask:            ${force ? "yes (both sides answer these very words)" : "no (--reuse: cached answers are kept)"}\n` +
      `report:            ${path.relative(root, outPath)}`
  );
  if (dryRun) {
    const profileChars = existsSync(profilePath) ? readFileSync(profilePath, "utf8").length : 0;
    console.log(`\nfirst words: ${wordsToAsk.slice(0, 25).map((entry) => entry.word).join(", ")}`);
    for (const side of sides) {
      const model = String(get(`${side.info.id}-model`, side.info.defaultModel));
      const tokens = estimateTokens(wordsToAsk.length, {
        maxClues: number("max-clues", 2),
        maxLen: number("max-len", STYLES[style].maxLen),
        batch: number("batch", 20),
        profileChars,
      });
      const rates = pricesFor(model);
      const cost = rates
        ? (tokens.promptTokens * rates.input + tokens.completionTokens * rates.output) / 1_000_000
        : null;
      console.log(
        `${side.label.padEnd(10)} ${model.padEnd(16)} ${tokens.requests} requêtes · ` +
          `~${(tokens.promptTokens / 1e6).toFixed(2)}M in / ${(tokens.completionTokens / 1e6).toFixed(2)}M out · ${formatUsd(cost)}`
      );
    }
    return;
  }

  // ── the two runs, same everything except the provider ────────────────────
  const scriptPath = path.join(root, "scripts/generate-clues.mjs");
  const rowsBySide = [];
  const statsBySide = [];
  for (const side of sides) {
    const sideArgs = buildSideArgs({
      locale,
      provider: side.info.id,
      style,
      listPath,
      cacheDir,
      outDir: side.outDir,
      flags,
      force,
      id: side.info.id,
    });
    process.stderr.write(
      `\n── ${side.label}${force ? " (re-asking the same words)" : " (reusing what it has)"} ──────\n`
    );
    await runSide({ scriptPath, args: sideArgs, cwd: root });
    const generatedPath = path.join(side.outDir, "definitions.generated.txt");
    const reportPath = path.join(side.outDir, "report.json");
    rowsBySide.push(existsSync(generatedPath) ? parseGeneratedRows(readFileSync(generatedPath, "utf8")) : []);
    statsBySide.push(existsSync(reportPath) ? JSON.parse(readFileSync(reportPath, "utf8")) : null);
  }

  const [rowsA, rowsB] = rowsBySide;
  const [reportA, reportB] = statsBySide;
  const statsA = sideStats({ rows: rowsA, report: reportA });
  const statsB = sideStats({ rows: rowsB, report: reportB });
  const report = renderComparison({
    rowsA,
    rowsB,
    statsA,
    statsB,
    sideA: { label: sides[0].label, namespace: sides[0].namespace },
    sideB: { label: sides[1].label, namespace: sides[1].namespace },
    style,
    words: wordsToAsk,
    profile: existsSync(profilePath) ? path.relative(root, profilePath) : "",
  });
  mkdirSync(path.dirname(outPath), { recursive: true });
  writeFileSync(outPath, report);
  writeFileSync(
    `${outPath.replace(/\.md$/, "")}.json`,
    `${JSON.stringify(
      {
        locale,
        style,
        providers: [sides[0].info.id, sides[1].info.id],
        words: wordsToAsk.length,
        perWord: wordsToAsk.map((entry) => ({
          word: entry.word,
          keys: rowsBySide.map((rows) => rows.find((row) => row.key === entry.key)?.clues ?? []),
        })),
        stats: [statsA, statsB],
        wallClockSeconds: Math.round((Date.now() - started) / 1000),
      },
      null,
      2
    )}\n`
  );

  const table = (label, stats) =>
    `${label.padEnd(10)} ${String(stats.words).padStart(4)} mots · ${String(stats.clues).padStart(5)} déf. · ` +
    `long. moy. ${String(stats.meanLength).padStart(2)} · ≤20 car. ${String(stats.upTo20).padStart(4)} % · ` +
    `1 mot ${String(stats.oneWord).padStart(4)} % · rejets ${String(stats.rejected).padStart(3)} · ${formatUsd(stats.cost)}`;
  console.log(`\n${table(sides[0].label, statsA)}\n${table(sides[1].label, statsB)}`);
  console.log(`\nrapport mot à mot: ${path.relative(root, outPath)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`\n${error?.message ?? error}`);
    process.exit(1);
  });
}
