/**
 * Theme packing benchmark: how many theme words fit, how fast, how reliably.
 *
 * For each grid size × theme × requested word count K × seed:
 *   take the top-K theme words (embedding similarity, dictionary words that fit),
 *   run `themeConstruct` (pack → shape → fill, with retries) under a budget,
 *   record placed words, theme-letter coverage, success and time.
 *
 * Run (repo root):
 *   npx vite-node auto-fill/bench/theme-pack.ts
 *   SIZES=9x9,13x13 KS=4,8,12 SEEDS=5 BUDGET=3000 npx vite-node auto-fill/bench/theme-pack.ts
 */
import { DictionaryIndex } from "../src/dictionary-index";
import { themeConstruct, fillFail, shapeFail, cluesAssignable, wallClues, lettersConnected } from "../src/theme-pack";
import { buildRuns } from "../src/slots";
import type { GridCell } from "../src/ac3-solver";
import { mulberry32, loadWords, loadVectors, themeWords } from "./bench-data";

/** Independent check of a finished grid + quality numbers. */
function audit(cells: GridCell[][], dictSet: Set<string>) {
  const rows = cells.length;
  const cols = cells[0].length;
  const runs = buildRuns(cells);
  const errors: string[] = [];
  const cover = new Set<string>();
  let words = 0;
  let twos = 0;
  let lenSum = 0;
  for (const r of runs) {
    if (r.length < 2) continue;
    const w = r.cells.map(({ x, y }) => cells[y][x].text).join("");
    if (!dictSet.has(w)) errors.push(`non-word ${w}`);
    r.cells.forEach(({ x, y }) => cover.add(`${x},${y}`));
    words++;
    lenSum += r.length;
    if (r.length === 2) twos++;
  }
  let defs = 0;
  let touching = 0;
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      if (cells[y][x].definition) {
        defs++;
        if (x + 1 < cols && cells[y][x + 1].definition && y > 0) touching++;
        if (y + 1 < rows && cells[y + 1][x].definition && x > 0) touching++;
        if (y === 0 && x % 2 === 1) errors.push("staircase");
      } else if (!cover.has(`${x},${y}`)) errors.push(`uncovered ${x},${y}`);
      else if ((y === 0 && x % 2 === 0) || (x === 0 && y % 2 === 0)) errors.push("staircase");
    }
  const board = {
    rows,
    cols,
    def: Uint8Array.from(cells.flat().map((c) => (c.definition ? 1 : 0))),
    txt: cells.flat().map((c) => c.text),
    keep: new Uint8Array(rows * cols),
  };
  const rr = buildRuns(cells).map((r) => ({ dir: r.direction, cells: r.cells.map(({ x, y }) => y * cols + x), pattern: r.pattern }));
  if (!lettersConnected(board)) errors.push("islands");
  const walls = wallClues(board).length;
  if (walls > 0) errors.push(`walls ${walls}`);
  if (!cluesAssignable(board, rr)) errors.push("clues");
  return { errors, density: defs / (rows * cols), words, twos, avgLen: lenSum / words, ratio: words / defs, touching };
}

const env = (k: string, d: string) => process.env[k] || d;
const sizes = env("SIZES", "9x9,13x13,13x20").split(",").map((s) => s.split("x").map(Number) as [number, number]);
const ks = env("KS", "4,8,12,16,24").split(",").map(Number);
const seeds = Number(env("SEEDS", "4"));
const budget = Number(env("BUDGET", "3000"));
const themes = env("THEMES", "animaux,cuisine,mer,musique,sport,jardin").split(",");
const fillNodes = Number(env("FILL_NODES", "2000"));
const density = process.env.DENSITY ? Number(process.env.DENSITY) : undefined;

const t0 = performance.now();
const words = loadWords("fr-fr");
const dict = new DictionaryIndex(words);
const dictSet = new Set(words);
const vectors = loadVectors("fr-fr");
console.log(`loaded dict+vectors in ${Math.round(performance.now() - t0)} ms`);

const verbose = !!process.env.VERBOSE;
for (const [rows, cols] of sizes) {
  console.log(`\n== ${cols}×${rows} (cols×rows) budget=${budget}ms`);
  console.log("K   | packed | solved | placed (avg) | theme cov | median ms | p90 ms | shapes | fills");
  for (const k of ks) {
    let solved = 0;
    let placedSum = 0;
    let cov = 0;
    const times: number[] = [];
    let shapes = 0;
    let fills = 0;
    let runs = 0;
    let packedSum = 0;
    const q = { density: 0, twos: 0, avgLen: 0, ratio: 0, touching: 0 };
    for (const theme of themes) {
      const pool = themeWords(vectors, theme, dictSet, Math.max(rows, cols) - 1, k);
      for (let s = 0; s < seeds; s++) {
        runs++;
        const res = themeConstruct(dict, rows, cols, pool, {
          rng: mulberry32(1000 * s + k),
          budgetMs: budget,
          fillNodes,
          shape: density ? { density } : undefined,
          ...(process.env.SHAPE_TRIES ? { shapeTries: Number(process.env.SHAPE_TRIES) } : {}),
        });
        times.push(res.stats.ms);
        packedSum += res.stats.packed;
        shapes += res.stats.shapeAttempts;
        fills += res.stats.fillAttempts;
        if (res.status === "solved") {
          solved++;
          const a = audit(res.cells!, dictSet);
          if (a.errors.length) console.log("  AUDIT FAIL", theme, a.errors.slice(0, 5));
          q.density += a.density;
          q.twos += a.twos / a.words;
          q.avgLen += a.avgLen;
          q.ratio += a.ratio;
          q.touching += a.touching;
          placedSum += res.placed.length;
          const letters = new Set(
            res.placed.flatMap((p) =>
              Array.from(p.word, (_, i) =>
                p.direction === "horizontal" ? `${p.x + i},${p.y}` : `${p.x},${p.y + i}`
              )
            )
          );
          cov += letters.size / (rows * cols);
          if (verbose && s === 0) {
            console.log(`  [${theme}] placed: ${res.placed.map((p) => p.word).join(" ")}`);
            console.log(res.cells!.map((r) => r.map((c) => (c.definition ? "#" : c.text || ".")).join("")).join("\n"));
          }
        }
      }
    }
    times.sort((a, b) => a - b);
    if (process.env.FAILS) {
      console.log("   fill fails", JSON.stringify(fillFail), "shape fails", JSON.stringify(shapeFail));
      for (const o of [fillFail, shapeFail]) for (const key in o) delete o[key];
    }
    const med = times[Math.floor(times.length / 2)];
    const p90 = times[Math.floor(times.length * 0.9)];
    console.log(
      `${String(k).padEnd(3)} | ${(packedSum / runs).toFixed(1).padStart(6)} | ${((100 * solved) / runs).toFixed(0).padStart(5)}% | ${(solved ? placedSum / solved : 0).toFixed(1).padStart(12)} | ${((100 * cov) / Math.max(1, solved)).toFixed(0).padStart(8)}% | ${med.toFixed(0).padStart(9)} | ${p90.toFixed(0).padStart(6)} | ${(shapes / runs).toFixed(1).padStart(6)} | ${(fills / runs).toFixed(1)} | dens ${((100 * q.density) / solved).toFixed(0)}% 2-letter ${((100 * q.twos) / solved).toFixed(0)}% avgLen ${(q.avgLen / solved).toFixed(1)} words/clue ${(q.ratio / solved).toFixed(2)} touching ${(q.touching / solved).toFixed(1)}`
    );
  }
}
