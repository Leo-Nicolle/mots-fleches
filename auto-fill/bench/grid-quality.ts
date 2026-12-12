/**
 * Grid quality benchmark: structural metrics (`src/grid-quality.ts`) of the
 * grids `themeConstruct` builds, against a no-theme baseline (same shaper and
 * filler, no theme words packed first).
 *
 * Run (repo root):
 *   npx vite-node auto-fill/bench/grid-quality.ts
 *   SIZES=13x20 SEEDS=3 VERBOSE=1 npx vite-node auto-fill/bench/grid-quality.ts
 */
import { DictionaryIndex } from "../src/dictionary-index";
import { themeConstruct } from "../src/theme-pack";
import type { ConstructOptions } from "../src/theme-pack";
import { gridQuality, wordsOf } from "../src/grid-quality";
import type { GridQuality } from "../src/grid-quality";
import { mulberry32, loadWords, loadVectors, themeWords, relatedBy } from "./bench-data";

const env = (k: string, d: string) => process.env[k] || d;
const sizes = env("SIZES", "10x10,13x13,13x20").split(",").map((s) => s.split("x").map(Number) as [number, number]);
const seeds = Number(env("SEEDS", "3"));
const budget = Number(env("BUDGET", "3000"));
const themes = env("THEMES", "animaux,cuisine,mer,musique,sport,jardin").split(",");
const modes = env("MODES", "theme,blank").split(",");
const verbose = !!process.env.VERBOSE;
/** Extra engine options as JSON, e.g. SHAPE='{"minLen":3}'. */
const shapeOpt = process.env.SHAPE ? JSON.parse(process.env.SHAPE, (_, v) => (v === "Infinity" ? Infinity : v)) : undefined;
const packOpt = process.env.PACK ? JSON.parse(process.env.PACK) : undefined;
const anchors = process.env.ANCHORS ? JSON.parse(process.env.ANCHORS) : undefined;

const words = loadWords("fr-fr");
const dict = new DictionaryIndex(words);
const dictSet = new Set(words);
const vectors = loadVectors("fr-fr");
// The client lets a theme word go in as another form only above this similarity.
const related = relatedBy(vectors);

const poolSize = (rows: number, cols: number) => Math.min(32, Math.max(12, Math.round((rows * cols) / 8)));

const keys: [keyof GridQuality, string, number][] = [
  ["clueDensity", "clues%", 100],
  ["checkedRate", "checked%", 100],
  ["avgLength", "avgLen", 1],
  ["twoShare", "2-let%", 100],
  ["shortShare", "≤3%", 100],
  ["totalLengthPerCell", "Σlen/cell", 1],
  ["connectivity", "λ2", 1],
  ["flow", "flow", 1],
  ["wordsPerClue", "w/clue", 1],
  ["cornerShortShare", "BR≤3%", 100],
  ["cornerAcross", "BR→", 1],
  ["cornerDown", "BR↓", 1],
  ["touchingShare", "touch%", 100],
  ["diagonalShare", "diag%", 100],
  ["score" as keyof GridQuality, "score", 1],
  ["longWords" as keyof GridQuality, "long", 1],
];

console.log(
  `${"grid".padEnd(6)} ${"mode".padEnd(6)} ${"ok".padStart(4)} ${"ms".padStart(5)} ${"theme".padStart(5)} ` +
    keys.map(([, h]) => h.padStart(9)).join(" ")
);
for (const [rows, cols] of sizes) {
  for (const mode of modes) {
    const sum = new Map<string, number>();
    let ok = 0;
    let runs = 0;
    let ms = 0;
    let placed = 0;
    for (const theme of themes) {
      const raw = mode === "blank" ? [] : themeWords(vectors, theme, dictSet, Math.max(rows, cols) - 1, poolSize(rows, cols));
      // LONG_FIRST=n: the n longest words first (the client packs long picks first).
      const long = [...raw].sort((a, b) => b.length - a.length).slice(0, Number(env("LONG_FIRST", "0")));
      const pool = [...long, ...raw.filter((w) => !long.includes(w))];
      for (let s = 0; s < seeds; s++) {
        runs++;
        const options: ConstructOptions = { rng: mulberry32(7919 * s + 17), related, budgetMs: budget, shape: shapeOpt, pack: packOpt, anchors, qualityMs: Number(env("QUALITY_MS", "0")) };
        const res = themeConstruct(dict, rows, cols, pool, options);
        ms += res.stats.ms;
        if (res.status !== "solved" || !res.cells) continue;
        ok++;
        placed += res.placed.length;
        // Long words: the client's long band (8+, lower on small grids).
        const longMin = Math.max(6, Math.min(8, Math.max(rows, cols) - 3));
        const longWords = wordsOf(res.cells).filter((w) => w.cells.length >= longMin).length;
        const q = { ...gridQuality(res.cells), score: res.stats.score ?? 0, longWords };
        for (const [k] of keys) sum.set(k, (sum.get(k) ?? 0) + (q[k] as number));
        if (verbose && s === 0 && theme === themes[0]) {
          console.log(res.cells.map((r) => r.map((c) => (c.definition ? "■" : c.text)).join(" ")).join("\n"));
          console.log(JSON.stringify(q, (_, v) => (typeof v === "number" ? Number(v.toFixed(3)) : v)));
        }
        if (mode === "blank" && theme === themes[0]) break; // theme does not matter
      }
      if (mode === "blank") break;
    }
    if (mode === "blank") runs = Math.min(runs, seeds);
    const avg = (k: string) => (ok ? (sum.get(k) ?? 0) / ok : 0);
    console.log(
      `${`${cols}×${rows}`.padEnd(6)} ${mode.padEnd(6)} ${`${Math.round((100 * ok) / runs)}%`.padStart(4)} ${String(Math.round(ms / runs)).padStart(5)} ${(ok ? placed / ok : 0).toFixed(1).padStart(5)} ` +
        keys.map(([k, , scale]) => (avg(k) * scale).toFixed(scale === 100 ? 0 : 2).padStart(9)).join(" ")
    );
  }
}
