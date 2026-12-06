#!/usr/bin/env node
/**
 * Learn a locale's clue register from its own `definitions.txt`, and write the
 * profile the generator injects into its prompt.
 *
 * Why learn it instead of writing it: the shipped file is 851 990 clues by real
 * lexicographers, and their register is *measured*, not a matter of taste —
 * 55 % of clues are ≤ 20 characters, 15 % are a single synonym (`HAI`, `SAPIN`),
 * and there is not one exclamation mark in 851 990 clues. A hand-written prompt
 * drifts from that (it wrote « MOMENT ENTRE MIDI ET LE SOIR » where the data
 * says « PARTIE DU JOUR »).
 *
 * The script is two passes over the *same* sample:
 *
 *   1. **deterministic** — sample words that carry several clues (variation over
 *      one meaning), measure the register on the whole file, render the numbers
 *      and real exemplars. No API, same file in → same profile out.
 *   2. **`--refine`** — one DeepSeek call: the model reads the measured numbers
 *      and the sample, and writes the qualitative half ("what it feels like"),
 *      under the numbers, never instead of them.
 *
 * Usage:
 *   node scripts/learn-clue-style.mjs                 # deterministic profile only
 *   node scripts/learn-clue-style.mjs --dry-run       # print the sample, write nothing
 *   DEEPSEEK_API_KEY=… node scripts/learn-clue-style.mjs --refine
 *
 * Flags:
 *   --locale <key>    zip to read, `client/public/{key}.zip` (default fr-fr)
 *   --zip <path>      read this zip instead
 *   --words <n>       words in the sample (default 120)
 *   --seed <text>     sampling seed, so the sample is reproducible (default `clue-style`)
 *   --min-clues <n>   a sampled word carries at least this many clues (default 4)
 *   --max-clues <n>   … and at most this many (default 12)
 *   --per-word <n>    clues shown per sampled word (default 8)
 *   --out <path>      profile file (default `scripts/assets/clue-style.{locale}.md`)
 *   --no-sample-file  do not write the sampled words next to the profile
 *   --refine          ask the model for the qualitative reading (one request)
 *   --provider <id>   `deepseek` (default) or `openai` — the reading's provenance
 *                     is recorded in the profile, the profile file itself stays
 *                     per locale so two providers are compared on the same prompt
 *   --model <id>      default per provider
 *   --temperature <x> for the refinement call (default 0.2)
 *   --dry-run         print the measurements and the sample; write nothing
 *   --force           rewrite a profile that already exists without --refine
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import AdmZip from "adm-zip";
import {
  parseClueLines,
  renderProfile,
  renderSampleBlock,
  sampleRows,
  selectMultiClueRows,
  styleStats,
} from "./lib/clue-style.mjs";
import {
  PROVIDERS,
  estimateUsd,
  formatUsd,
  isPeak,
  makeClient,
  pricesFor,
  resolveApiKey,
} from "./lib/llm.mjs";

/** The system turn of the refinement call. */
export const REFINE_SYSTEM = `Tu es lexicographe, spécialiste des définitions de mots fléchés françaises.
On te donne les mesures d'un corpus de définitions réelles et un échantillon de mots-réponses avec toutes leurs définitions.
Tu en tires une consigne de style, en français, que suivra un générateur automatique de définitions : ce qu'il doit imiter, et ce qu'il ne doit jamais faire.

Contraintes de forme :
- du markdown, 35 à 60 lignes, aucun préambule, aucune conclusion polie ;
- commence par la longueur et la forme (« la maison préfère le synonyme sec au groupe nominal ») ;
- décris les types de définitions réellement présents, avec leur part approximative et un exemple du corpus entre guillemets ;
- dis comment l'humour apparaît quand il apparaît (double sens, expression détournée) et comment il n'apparaît jamais (pas d'exclamation, pas de devinette) ;
- termine par les fautes de goût à éviter, notamment celles d'un texte généré (définition d'encyclopédie, paraphrase, mots parasites) ;
- reste factuel : ce que tu affirmes doit se voir dans les mesures ou dans l'échantillon.`;

/** The user turn: the numbers, then the sample, then the ask. */
export function refinePrompt({ stats, sample, morphoText = "" }) {
  const s = stats.shares;
  return `## Mesures sur ${stats.clues} définitions (${stats.words} mots-réponses)
- longueur : médiane ${stats.length.median}, p90 ${stats.length.p90}, p99 ${stats.length.p99}, max ${stats.length.max} caractères
- ≤ 20 caractères : ${s.upTo20} % · ≤ 32 : ${s.upTo32} % · > 40 : ${s.over40} %
- un seul mot : ${s.oneWord} % · 2-3 mots : ${s.twoOrThreeWords} % · 4 mots et plus : ${s.fourWordsOrMore} %
- « ! » : ${s.exclamation} % · « ? » : ${s.question} % · virgule : ${s.comma} % · « OU » : ${s.ou} % · « ET » : ${s.et} %
- commence par un déterminant : ${s.determinerStart} % · par QUI/QUE/DONT : ${s.relativeStart} % · par un infinitif : ${s.infinitiveStart} % · par ACTION/ART/FAIT : ${s.actionStart} %
- définitions par mot : médiane ${stats.clueCount.median}, p90 ${stats.clueCount.p90}
- premiers mots : ${stats.firstWords.map((entry) => `${entry.word} ${entry.share} %`).join(" · ")}

## Échantillon (mots et toutes leurs définitions)
${renderSampleBlock(sample, morphoText)}

Écris maintenant la consigne de style.`;
}

function main() {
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
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const locale = String(get("locale", "fr-fr"));
  const wordCount = Math.max(10, number("words", 120));
  const seed = String(get("seed", "clue-style"));
  const minClues = Math.max(2, number("min-clues", 4));
  const maxClues = Math.max(minClues, number("max-clues", 12));
  const perWord = Math.max(1, number("per-word", 8));
  const dryRun = flags.has("dry-run");
  const refine = flags.has("refine");
  const force = flags.has("force") || refine;
  const outPath = path.resolve(
    root,
    String(get("out", path.join("scripts/assets", `clue-style.${locale}.md`)))
  );
  const provider = String(get("provider", "deepseek"));
  const providerInfo = PROVIDERS[provider];
  if (!providerInfo) {
    console.error(`--provider must be one of ${Object.keys(PROVIDERS).join(", ")} (got "${provider}")`);
    process.exit(1);
  }
  const zipPath = path.resolve(root, String(get("zip", path.join("client/public", `${locale}.zip`))));

  if (!existsSync(zipPath)) {
    console.error(`no ${zipPath} — pass --locale of a locale that ships a zip`);
    process.exit(1);
  }

  const zip = new AdmZip(zipPath);
  const defsEntry = zip.getEntry("definitions.txt");
  if (!defsEntry) {
    console.error(`no definitions.txt in ${zipPath}`);
    process.exit(1);
  }
  const morphoEntry = zip.getEntry("morpho-map.txt") ?? zip.getEntry("morphalou-map.txt");
  const rows = parseClueLines(zip.readAsText(defsEntry));
  const morphoText = morphoEntry ? zip.readAsText(morphoEntry) : "";

  const stats = styleStats(rows);
  const pool = selectMultiClueRows(rows, { min: minClues, max: maxClues });
  const sample = sampleRows(pool, { count: wordCount, seed, cluesPerWord: perWord });

  console.log(
    `definitions.txt:   ${rows.length} mots-réponses, ${stats.clues} définitions\n` +
      `mots à variantes:   ${pool.length} (${minClues}-${maxClues} définitions)\n` +
      `échantillon:       ${sample.length} mots, ${sample.reduce((n, row) => n + row.clues.length, 0)} définitions (graine "${seed}")\n` +
      `longueur:          médiane ${stats.length.median}, p90 ${stats.length.p90}, p99 ${stats.length.p99}, max ${stats.length.max}\n` +
      `un seul mot:       ${stats.shares.oneWord} % · ≤ 20 car. : ${stats.shares.upTo20} % · « ! » : ${stats.shares.exclamation} %`
  );

  if (dryRun) {
    console.log(`\n--- échantillon ---\n${renderSampleBlock(sample.slice(0, 12), morphoText)}`);
    return;
  }

  return (async () => {
    let reading = "";
    let model = "";
    if (refine) {
      const client = makeClient({
        apiKey: resolveApiKey({ provider, explicit: String(get("api-key", "") || "") }),
        provider,
        model: String(get("model", providerInfo.defaultModel)),
        temperature: number("temperature", 0.2),
        maxTokens: 2048,
        timeoutMs: 180000,
      });
      const messages = [
        { role: "system", content: REFINE_SYSTEM },
        { role: "user", content: refinePrompt({ stats, sample, morphoText }) },
      ];
      const rates = pricesFor(client.model);
      const estimate = {
        promptTokens: Math.round((REFINE_SYSTEM.length + messages[1].content.length) / 3.6),
        completionTokens: 900,
      };
      if (!flags.has("quiet")) {
        const cost = rates
          ? (estimate.promptTokens * rates.input + estimate.completionTokens * rates.output) / 1_000_000
          : null;
        process.stderr.write(`refining with ${client.model} (${formatUsd(cost)})… `);
      }
      const result = await client.chat({ messages });
      reading = result.text.trim();
      model = result.model;
      if (!flags.has("quiet")) {
        process.stderr.write(
          `${(result.usage.promptTokens / 1000).toFixed(1)}k in / ${(result.usage.completionTokens / 1000).toFixed(1)}k out, ${formatUsd(estimateUsd(model, result.usage))}\n`
        );
      }
    }

    if (existsSync(outPath) && !force) {
      console.log(`${path.relative(root, outPath)} exists — pass --force (or --refine) to rewrite it`);
      return;
    }

    const profile = renderProfile({
      stats,
      sample,
      reading: reading ? `> Lecture de \`${model}\` (${providerInfo.label}) :\n\n${reading}` : "",
      locale,
      seed,
      model,
    });
    mkdirSync(path.dirname(outPath), { recursive: true });
    writeFileSync(outPath, profile);
    if (!flags.has("no-sample-file")) {
      writeFileSync(`${outPath.replace(/\.md$/, "")}.sample.json`, `${JSON.stringify(sample, null, 2)}\n`);
    }
    console.log(
      `wrote ${path.relative(root, outPath)} (${(Buffer.byteLength(profile) / 1024).toFixed(1)} KB, ` +
        `${reading ? "with" : "without"} the model's reading)`
    );
    console.log(
      `the generator reads it with:  node scripts/generate-clues.mjs --style corpus --redo --limit 50`
    );
  })();
}

// Only build when run directly; the helpers are exported for the tests.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  Promise.resolve(main()).catch((error) => {
    console.error(`\n${error?.fatal ? "aborted: " : "failed: "}${error?.message ?? error}`);
    if (error?.body) console.error(String(error.body).slice(0, 800));
    process.exit(1);
  });
}
