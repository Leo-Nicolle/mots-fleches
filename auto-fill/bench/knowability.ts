/**
 * Knowability benchmark: what words does the constructor place, with and without
 * the `knowability` term?
 *
 * The dictionary is the shipped `client/public/{locale}.zip` (via
 * `loadZipWords`), and the scores are its `freq.bin` — build that once with
 * `scripts/build-frequency.mjs` (see `.agents/notes/word-knowability.md`).
 *
 * Run (from the repo root):
 *   npx vite-node auto-fill/bench/knowability.ts
 *   LOCALE=fr-fr ROWS=7,9 WEIGHTS=0,0.5,1 BUDGET=20000 npx vite-node auto-fill/bench/knowability.ts
 *   JSON=1 npx vite-node auto-fill/bench/knowability.ts > knowability.json
 *
 * Headline per (size, weight): whether a complete grid was found, its node count,
 * the mean zipf of the placed words, and the share of words below zipf 2.5 —
 * the number that says "how much of this grid a person can be expected to know".
 */
import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { DictionaryIndex } from "../src/dictionary-index";
import { Constructor } from "../src/constructor";
import { loadZipWords } from "./dictionary";

/** Fold matching `loadZipWords`, so the two lists line up. */
function fold(w: string): string {
  return w
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[ '-]/g, "")
    .toUpperCase();
}

/**
 * Read `freq.bin` from a locale zip as `fold -> zipf`.
 *
 * Format (see `scripts/build-frequency.mjs`): "MFFQ" + version u8 + count u32le
 * + one grade byte per `dico.txt` spelling, in `dico.txt` order.
 */
export function loadZipKnowability(locale = "fr-fr"): Map<string, number> {
  const zipPath = new URL(`../../client/public/${locale}.zip`, import.meta.url);
  const zip = unzipSync(new Uint8Array(readFileSync(zipPath)));
  const freq = zip["freq.bin"];
  if (!freq) {
    throw new Error(
      `no freq.bin in ${locale}.zip — run: node scripts/build-frequency.mjs --locale ${locale} --lexicon <file> --write-zip`
    );
  }
  const view = new DataView(freq.buffer, freq.byteOffset, freq.byteLength);
  if (new TextDecoder().decode(freq.subarray(0, 4)) !== "MFFQ") {
    throw new Error("freq.bin: bad magic");
  }
  const version = view.getUint8(4);
  if (version !== 1) throw new Error(`freq.bin: unsupported version ${version}`);
  const count = view.getUint32(5, true);

  const spellings = new TextDecoder()
    .decode(zip["dico.txt"])
    .trim()
    .split(",");
  if (spellings.length !== count) {
    throw new Error(`freq.bin: ${count} grades for ${spellings.length} spellings`);
  }

  const zipf = new Map<string, number>();
  for (let i = 0; i < count; i++) {
    const key = fold(spellings[i]);
    if (!key || zipf.has(key)) continue;
    const grade = view.getUint8(9 + i);
    zipf.set(key, grade > 0 ? grade / 32 : 0);
  }
  return zipf;
}

function envNum(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function envList(name: string, fallback: number[]): number[] {
  const raw = process.env[name];
  if (!raw) return fallback;
  return raw
    .split(",")
    .map(Number)
    .filter((n) => Number.isFinite(n));
}

function main() {
  const locale = process.env.LOCALE ?? "fr-fr";
  const sizes = envList("ROWS", [7, 9]);
  const weights = envList("WEIGHTS", [0, 0.5, 1]);
  const budgetMs = envNum("BUDGET", 20000);
  const maxCandidates = envNum("CANDIDATES", 60);
  const json = process.env.JSON === "1";

  const words = loadZipWords(locale);
  const dict = new DictionaryIndex(words);
  const knowability = loadZipKnowability(locale);
  /** zipf of a word the asset does not know: 0 (unattested). */
  const zipfOf = (word: string) => knowability.get(word) ?? 0;

  const rows: {
    locale: string;
    size: number;
    weight: number;
    status: string;
    ms: number;
    nodes: number;
    words: string[];
    meanZipf: number;
    minZipf: number;
    shareBelow2: number;
    shareBelow25: number;
  }[] = [];

  for (const size of sizes) {
    for (const weight of weights) {
      const t0 = Date.now();
      const res = new Constructor(dict).construct({
        rows: size,
        cols: size,
        maxCandidates,
        timeBudgetMs: budgetMs,
        knowability,
        knowabilityWeight: weight,
      });
      const ms = Date.now() - t0;
      const placed = res.status === "solved" ? res.placements.map((p) => p.word) : [];
      const zs = placed.map(zipfOf).sort((a, b) => a - b);
      const mean = zs.length ? zs.reduce((a, b) => a + b, 0) / zs.length : 0;
      const share = (limit: number) => (zs.length ? zs.filter((z) => z < limit).length / zs.length : 0);
      rows.push({
        locale,
        size,
        weight,
        status: res.status,
        ms,
        nodes: res.nodes,
        words: placed,
        meanZipf: mean,
        minZipf: zs[0] ?? 0,
        shareBelow2: share(2),
        shareBelow25: share(2.5),
      });
      if (!json) {
        const summary =
          res.status === "solved"
            ? `solved ${ms}ms nodes=${res.nodes} words=${placed.length} ` +
              `meanZipf=${mean.toFixed(2)} min=${(zs[0] ?? 0).toFixed(2)} ` +
              `<2:${(100 * share(2)).toFixed(0)}% <2.5:${(100 * share(2.5)).toFixed(0)}%`
            : `UNSOLVED (${res.reason}) nodes=${res.nodes} ${ms}ms`;
        console.log(`weight=${weight} ${size}x${size}: ${summary}`);
        if (process.env.VERBOSE === "1" && placed.length) {
          console.log("      " + placed.map((w) => `${w}(${zipfOf(w).toFixed(1)})`).join(" "));
        }
      }
    }
  }

  if (json) console.log(JSON.stringify(rows, null, 2));
}

try {
  main();
} catch (err) {
  console.error(String(err instanceof Error ? err.message : err));
  process.exit(1);
}
