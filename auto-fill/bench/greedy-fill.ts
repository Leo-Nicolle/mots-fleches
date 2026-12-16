/**
 * Greedy-fill benchmark: how often does following the top-K suggestions paint
 * into a dead end?
 *
 * For each generated grid, run a greedy fill that never backtracks:
 *   - choose the most-constrained empty slot (MRV + degree),
 *   - rank its words (the AC-3 "freedom" heuristic — `suggest` — versus a
 *     shuffled baseline),
 *   - cap the list to the top K,
 *   - commit the highest-ranked word that does not immediately dead-end a slot,
 *   - repeat until complete, or until no word in the top K can be placed.
 *
 * "Dead end" here means: the greedy fill got stuck — no word among the top K
 * keeps the grid locally alive. A lower dead-end rate = a ranking that keeps
 * more doors open. This is the benchmark for the "prioritise suggestions that
 * keep more doors open" question.
 *
 * Run (from the repo root):
 *   npx vite-node auto-fill/bench/greedy-fill.ts
 *   LOCALE=fr-fr ROWS=13 COLS=13 GRIDS=100 JSON=1 npx vite-node auto-fill/bench/greedy-fill.ts
 */

import { makeGrid } from "./profile";
import { loadZipWords } from "./dictionary";
import { DictionaryIndex } from "../src/dictionary-index";
import { AC3Solver } from "../src/ac3-solver";
import type { GridCell } from "../src/ac3-solver";
import type { RawSlot } from "../src/filler";

/** Deterministic PRNG (mulberry32), same family as `profile.ts`. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Outcome = "complete" | "dead-end" | "invalid";
type Ranking = "freedom" | "random";

const ALL = 1e9;

/**
 * Greedily fill one grid without backtracking, restricted to the top `cap`
 * words of `ranking`. Returns "invalid" when the grid is already dead at the
 * root (a too-long slot, etc.), which is a generator artifact, not a verdict.
 */
function greedyFill(
  dict: DictionaryIndex,
  cells: GridCell[][],
  slots: RawSlot[],
  cap: number,
  ranking: Ranking,
  rng: () => number
): Outcome {
  const text = cells.map((row) => row.map((c) => c.text));
  const solver = new AC3Solver(dict);
  solver.buildGraph(cells, slots);
  const res = solver.solve();
  if (res.hasDeadEnd) return "invalid";

  for (;;) {
    const incomplete = solver.slots.filter(
      (s) =>
        s.cells.some(({ x, y }) => text[y][x] === "") &&
        solver.getDomainSize(s.id) > 0
    );
    if (incomplete.length === 0) return "complete";

    // MRV, tie-broken by degree.
    const target = incomplete.reduce((a, b) => {
      const da = solver.getDomainSize(a.id);
      const db = solver.getDomainSize(b.id);
      if (da !== db) return da <= db ? a : b;
      return solver.getCrossingCount(a.id) >= solver.getCrossingCount(b.id) ? a : b;
    });

    let candidates: string[];
    if (ranking === "freedom") {
      candidates = solver.suggest(target.id, cap).map((s) => s.word);
    } else {
      candidates = solver.getWords(target.id);
      for (let i = candidates.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
      }
      if (cap < candidates.length) candidates.length = cap;
    }

    let placed = false;
    for (const word of candidates) {
      const r = solver.setWord(target.id, word);
      if (!r.hasDeadEnd) {
        target.cells.forEach(({ x, y }, i) => {
          text[y][x] = word[i];
        });
        placed = true;
        break;
      }
      solver.revert();
    }
    if (!placed) return "dead-end";
  }
}

function envNum(name: string, fallback: number): number {
  const v = process.env[name];
  if (v === undefined || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

const locale = process.env.LOCALE ?? "fr-fr";
const rows = envNum("ROWS", 13);
const cols = envNum("COLS", 13);
const defRatio = envNum("DEF_RATIO", 0.15);
const gridCount = envNum("GRIDS", 100);

const t0 = performance.now();
const words = loadZipWords(locale);
const dict = new DictionaryIndex(words);
const dictBuildMs = performance.now() - t0;

interface Row {
  ranking: Ranking;
  cap: number | "∞";
  complete: number;
  deadEnd: number;
  invalid: number;
  /** complete / (complete + deadEnd), ignoring invalid grids. */
  successRate: number;
}

const caps: (number | "∞")[] = [1, 5, 10];
const rankings: Ranking[] = ["freedom", "random"];
const rows_out: Row[] = [];

for (const ranking of rankings) {
  for (const cap of caps) {
    let complete = 0;
    let deadEnd = 0;
    let invalid = 0;
    const tStart = performance.now();
    for (let g = 0; g < gridCount; g++) {
      const rng = mulberry32(12345 + g);
      const { cells, slots } = makeGrid(rows, cols, rng, defRatio, 0);
      const outcome = greedyFill(
        dict,
        cells,
        slots,
        cap === "∞" ? ALL : cap,
        ranking,
        mulberry32(999 + g)
      );
      if (outcome === "complete") complete++;
      else if (outcome === "dead-end") deadEnd++;
      else invalid++;
      if ((g + 1) % 10 === 0 || g === gridCount - 1) {
        process.stderr.write(
          `\r  ${ranking}/${cap}: ${g + 1}/${gridCount} grids (${((performance.now() - tStart) / 1000).toFixed(1)}s)`
        );
      }
    }
    process.stderr.write("\n");
    const attempted = complete + deadEnd;
    rows_out.push({
      ranking,
      cap,
      complete,
      deadEnd,
      invalid,
      successRate: attempted ? complete / attempted : 0,
    });
  }
}

if (process.env.JSON) {
  console.log(
    JSON.stringify(
      {
        locale,
        grid: `${rows}x${cols}`,
        defRatio,
        grids: gridCount,
        dictBuildMs: Math.round(dictBuildMs),
        results: rows_out.map((r) => ({
          ...r,
          successRate: Number(r.successRate.toFixed(3)),
        })),
      },
      null,
      2
    )
  );
} else {
  console.log(
    `greedy-fill  locale=${locale} grid=${rows}x${cols} defRatio=${defRatio} grids=${gridCount} (dict ${Math.round(dictBuildMs)}ms)`
  );
  console.log("");
  console.log(
    `${"ranking".padEnd(9)} ${"cap".padStart(4)}  ${"complete".padStart(9)} ${"dead-end".padStart(9)} ${"invalid".padStart(8)}  ${"success"}`
  );
  for (const r of rows_out) {
    const cap = String(r.cap).padStart(4);
    const ok = r.complete.toString().padStart(9);
    const dead = r.deadEnd.toString().padStart(9);
    const inv = r.invalid.toString().padStart(8);
    const rate = `${(r.successRate * 100).toFixed(1)}%`;
    console.log(
      `${r.ranking.padEnd(9)} ${cap}  ${ok} ${dead} ${inv}  ${rate}`
    );
  }
}
