/**
 * Profile harness over real locale dictionaries and deterministic grids.
 *
 * Step 0 of the solver-performance plan: measure the things that actually run
 * in production — `Filler.fill`, and the per-candidate `placementScore` /
 * `canPlace` loops — not just the micro-benchmarks.
 *
 * Run (from the repo root, via vite-node for TS + bundler resolution):
 *   npx vite-node auto-fill/bench/profile.ts
 *   npx vite-node auto-fill/bench/profile.ts --locale=fr-fr --rows=13 --cols=13 --prefill=0.2 --json
 */

import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { DictionaryIndex } from "../src/dictionary-index";
import { AC3Solver } from "../src/ac3-solver";
import { Filler } from "../src/filler";
import { scorePlacements } from "../src/scoring";
import type { Direction, GridCell } from "../src/ac3-solver";
import type { RawSlot } from "../src/filler";
import type { PlacementCandidate } from "../src/scoring";

// ─── Deterministic PRNG (mulberry32) ─────────────────────────────────────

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

// ─── Real dictionary loading ─────────────────────────────────────────────

export function loadZipWords(locale: string): string[] {
  const path = new URL(`../../client/public/${locale}.zip`, import.meta.url);
  const zip = unzipSync(new Uint8Array(readFileSync(path)));
  return new TextDecoder()
    .decode(zip["dico.txt"])
    .trim()
    .split(",")
    .map((w) =>
      w
        .trim()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[ '-]/g, "")
        .toUpperCase()
    )
    .filter((w) => w.length >= 2);
}

// ─── Deterministic grid generation ───────────────────────────────────────

export interface GeneratedGrid {
  cells: GridCell[][];
  slots: RawSlot[];
}

export function makeGrid(
  rows: number,
  cols: number,
  rng: () => number,
  defRatio: number,
  prefillRatio: number
): GeneratedGrid {
  const cells: GridCell[][] = [];
  for (let y = 0; y < rows; y++) {
    const row: GridCell[] = [];
    for (let x = 0; x < cols; x++) {
      row.push({ x, y, definition: rng() < defRatio, text: "" });
    }
    cells.push(row);
  }

  // Prefill some letter cells to simulate a partially-filled grid.
  let prefilled = 0;
  const maxPrefill = Math.floor(rows * cols * prefillRatio);
  while (prefilled < maxPrefill) {
    const x = Math.floor(rng() * cols);
    const y = Math.floor(rng() * rows);
    if (!cells[y][x].definition && !cells[y][x].text) {
      cells[y][x].text = String.fromCharCode(65 + Math.floor(rng() * 26));
      prefilled++;
    }
  }

  const slots: RawSlot[] = [];
  for (let y = 0; y < rows; y++) {
    let run: { x: number; y: number }[] = [];
    for (let x = 0; x <= cols; x++) {
      if (x === cols || cells[y][x].definition) {
        if (run.length > 1) slots.push({ direction: "horizontal", cells: run });
        run = [];
      } else run.push({ x, y });
    }
  }
  for (let x = 0; x < cols; x++) {
    let run: { x: number; y: number }[] = [];
    for (let y = 0; y <= rows; y++) {
      if (y === rows || cells[y][x].definition) {
        if (run.length > 1) slots.push({ direction: "vertical", cells: run });
        run = [];
      } else run.push({ x, y });
    }
  }
  return { cells, slots };
}

// ─── Timing helpers ──────────────────────────────────────────────────────

export interface Timing {
  avg: number;
  min: number;
  max: number;
  samples: number[];
}

export function timeIt(fn: () => void, iterations = 5): Timing {
  fn(); // warmup
  const samples: number[] = [];
  for (let i = 0; i < iterations; i++) {
    const start = performance.now();
    fn();
    samples.push(performance.now() - start);
  }
  const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
  return {
    avg,
    min: Math.min(...samples),
    max: Math.max(...samples),
    samples,
  };
}

// ─── Naive per-candidate scoring (the current production behavior) ───────
//
// Mirrors `placementScore` in client/src/worker/utils/theme.ts: for each
// candidate, simulate placing the word and run a FULL AC-3 from scratch.
// This is the "up to 200 AC-3 passes per resolveTheme" inefficiency.

function deepCopyCells(cells: GridCell[][]): GridCell[][] {
  return cells.map((row) => row.map((c) => ({ ...c })));
}

/**
 * Prefill a grid with `count` valid words (consistent letters), producing a
 * realistic partially-filled grid for canPlace/finishGrid measurements.
 */
export function prefillConsistent(
  dict: DictionaryIndex,
  cells: GridCell[][],
  rawSlots: RawSlot[],
  count: number
): GridCell[][] {
  const out = deepCopyCells(cells);
  const solver = new AC3Solver(dict);
  solver.buildGraph(cells, rawSlots);
  const res = solver.solve();
  const slots = res.slots;

  for (let k = 0; k < count; k++) {
    const incomplete = slots.filter(
      (s) =>
        s.cells.some(({ x, y }) => out[y][x].text === "") &&
        solver.getDomainSize(s.id) > 0
    );
    if (incomplete.length === 0) break;
    const target = incomplete.reduce((a, b) =>
      solver.getDomainSize(a.id) <= solver.getDomainSize(b.id) ? a : b
    );
    const cands = solver.suggest(target.id, 1);
    if (cands.length === 0) break;
    const word = cands[0].word;
    const r = solver.setWord(target.id, word);
    if (r.hasDeadEnd) {
      solver.revert();
      break;
    }
    target.cells.forEach(({ x, y }, i) => {
      out[y][x] = { ...out[y][x], text: word[i] };
    });
  }
  return out;
}

function sumDomains(solver: AC3Solver, slotCount: number): number {
  let total = 0;
  for (let i = 0; i < slotCount; i++) total += solver.getDomainSize(i);
  return total;
}

export interface ScoreStats {
  ms: number;
  passes: number;
  buildGraphCalls: number;
  bitSetAllocs: number;
}

export function naiveScoreAll(
  dict: DictionaryIndex,
  cells: GridCell[][],
  rawSlots: RawSlot[],
  targetId: number,
  targetCells: { x: number; y: number }[],
  words: string[]
): ScoreStats {
  let buildGraphCalls = 0;
  let bitSetAllocs = 0;
  const t0 = performance.now();
  for (const word of words) {
    const next = deepCopyCells(cells);
    targetCells.forEach(({ x, y }, i) => {
      if (i < word.length) next[y][x] = { ...next[y][x], text: word[i] };
    });
    const s = new AC3Solver(dict);
    s.buildGraph(next, rawSlots);
    buildGraphCalls += 1;
    const res = s.solve();
    bitSetAllocs += s.stats.bitSetAllocs;
    if (!res.hasDeadEnd) sumDomains(s, rawSlots.length);
  }
  return {
    ms: performance.now() - t0,
    passes: words.length,
    buildGraphCalls,
    bitSetAllocs,
  };
}

export function batchedScoreAll(
  dict: DictionaryIndex,
  cells: GridCell[][],
  rawSlots: RawSlot[],
  candidates: PlacementCandidate[]
): ScoreStats {
  const t0 = performance.now();
  scorePlacements(dict, cells, rawSlots, candidates);
  return {
    ms: performance.now() - t0,
    passes: candidates.length,
    buildGraphCalls: 1,
    bitSetAllocs: 0,
  };
}

// ─── Profile result types ────────────────────────────────────────────────

export interface CaseSpec {
  locale: string;
  rows: number;
  cols: number;
  defRatio: number;
  prefillRatio: number;
  seed: number;
}

export interface CaseResult {
  spec: CaseSpec;
  dictBuildMs: number;
  wordCount: number;
  slotCount: number;
  crossingCount: number;
  buildGraphMs: number;
  solveMs: number;
  suggestMs: number;
  getDomainSizeUs: number;
  forEachBitUs: number;
  filler: {
    ms: number;
    status: string;
    placements: number;
  };
  naiveScore: {
    msPerCandidate: number;
    passes: number;
    totalMs: number;
    buildGraphCalls: number;
    bitSetAllocs: number;
  };
  batchedScore: {
    msPerCandidate: number;
    passes: number;
    totalMs: number;
    buildGraphCalls: number;
  };
}

// ─── Single-case profile ─────────────────────────────────────────────────

export function runCase(spec: CaseSpec, dict: DictionaryIndex): CaseResult {
  const rng = mulberry32(spec.seed);
  const consistent = process.env.PREFILL_MODE === "consistent";
  const { cells: baseCells, slots } = makeGrid(
    spec.rows,
    spec.cols,
    rng,
    spec.defRatio,
    consistent ? 0 : spec.prefillRatio
  );
  const cells = consistent
    ? prefillConsistent(dict, baseCells, slots, envNum("PREFILL_COUNT", 5))
    : baseCells;

  const solver = new AC3Solver(dict);
  const buildGraph = timeIt(() => {
    solver.buildGraph(cells, slots);
  });
  const solved = solver.solve();
  const solveMs = timeIt(() => {
    const s = new AC3Solver(dict);
    s.buildGraph(cells, slots);
    s.solve();
  });

  // Crossing count
  const cellToSlots = new Map<string, number>();
  let crossings = 0;
  for (const slot of slots) {
    for (const { x, y } of slot.cells) {
      const key = `${x},${y}`;
      if (cellToSlots.has(key)) crossings++;
      cellToSlots.set(key, (cellToSlots.get(key) ?? 0) + 1);
    }
  }

  // suggest on the most-constrained alive slot
  let suggestMs = { avg: 0, min: 0, max: 0, samples: [] as number[] };
  let aliveId = -1;
  for (let i = 0; i < slots.length; i++) {
    if (solver.getDomainSize(i) > 0) {
      if (aliveId === -1 || solver.getDomainSize(i) < solver.getDomainSize(aliveId)) {
        aliveId = i;
      }
    }
  }
  if (aliveId >= 0) {
    suggestMs = timeIt(() => solver.suggest(aliveId, 100));
  }

  // getDomainSize micro
  const getDomainSizeUs = timeIt(() => {
    for (let i = 0; i < slots.length; i++) solver.getDomainSize(i);
  }).avg * 1000 / Math.max(1, slots.length);

  // forEachBit micro over the largest domain
  let forEachBitUs = 0;
  if (aliveId >= 0) {
    const domain = solved.domains.get(aliveId)!;
    const n = Math.max(1, domain.popcount());
    forEachBitUs = timeIt(() => {
      domain.forEachBit(() => {});
    }).avg * 1000 / n;
  }

  // Filler.fill (the "canPlace"/"finishGrid" core), bounded to 3s like prod.
  const filler = new Filler(dict);
  const bounded = () => ({ maxCandidates: 40, shouldStop: () => Date.now() > deadline });
  let deadline = Date.now() + 3000;
  const fillerMs = timeIt(() => {
    deadline = Date.now() + 3000;
    filler.fill(cells, slots, bounded());
  }, 1);
  // Re-run once for the reported status/placements (timeIt already warmed up).
  deadline = Date.now() + 3000;
  const fillResult = filler.fill(cells, slots, bounded());

  // Per-candidate scoring (resolveTheme core): use the top words from
  // suggest of the alive slot as the "theme candidates".
  const candidateWords = aliveId >= 0
    ? solver.suggest(aliveId, 200).map((s) => s.word)
    : [];
  const targetCells = aliveId >= 0 ? solved.slots[aliveId].cells : [];
  const placements: PlacementCandidate[] = candidateWords.map((word) => ({
    slotId: aliveId,
    word,
  }));
  const batchedScore = batchedScoreAll(dict, cells, slots, placements);
  const skipNaive = process.env.SKIP_NAIVE === "1";
  const naiveScore = skipNaive
    ? { ms: 0, passes: 0, buildGraphCalls: 0, bitSetAllocs: 0 }
    : naiveScoreAll(dict, cells, slots, aliveId, targetCells, candidateWords);

  return {
    spec,
    dictBuildMs: 0,
    wordCount: Array.from(dict.counts.values()).reduce((a, b) => a + b, 0),
    slotCount: slots.length,
    crossingCount: crossings,
    buildGraphMs: buildGraph.avg,
    solveMs: solveMs.avg,
    suggestMs: suggestMs.avg,
    getDomainSizeUs,
    forEachBitUs,
    filler: {
      ms: fillerMs.avg,
      status: fillResult.status,
      placements: fillResult.placements.length,
    },
    naiveScore: {
      msPerCandidate: candidateWords.length ? naiveScore.ms / candidateWords.length : 0,
      passes: naiveScore.passes,
      totalMs: naiveScore.ms,
      buildGraphCalls: naiveScore.buildGraphCalls,
      bitSetAllocs: naiveScore.bitSetAllocs,
    },
    batchedScore: {
      msPerCandidate: candidateWords.length ? batchedScore.ms / candidateWords.length : 0,
      passes: batchedScore.passes,
      totalMs: batchedScore.ms,
      buildGraphCalls: batchedScore.buildGraphCalls,
    },
  };
}

// ─── Main ────────────────────────────────────────────────────────────────
//
// Configured via environment variables (vite-node does not forward extra CLI
// args to process.argv). Run:
//   LOCALE=fr-fr ROWS=13 COLS=13 PREFILL=0.2 JSON=1 npx vite-node auto-fill/bench/profile.ts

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
const prefillRatio = envNum("PREFILL", 0);
const seed = envNum("SEED", 12345);

const t0 = performance.now();
const words = loadZipWords(locale);
const dict = new DictionaryIndex(words);
const dictBuildMs = performance.now() - t0;

const spec: CaseSpec = { locale, rows, cols, defRatio, prefillRatio, seed };
const result = runCase(spec, dict);
result.dictBuildMs = dictBuildMs;

if (process.env.JSON) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`locale=${locale} grid=${rows}x${cols} prefill=${prefillRatio}`);
  console.log(`  dict: ${result.wordCount} words indexed in ${dictBuildMs.toFixed(0)}ms`);
  console.log(`  slots=${result.slotCount} crossings=${result.crossingCount}`);
  console.log(`  buildGraph=${result.buildGraphMs.toFixed(2)}ms solve=${result.solveMs.toFixed(2)}ms suggest=${result.suggestMs.toFixed(2)}ms`);
  console.log(`  getDomainSize=${result.getDomainSizeUs.toFixed(2)}µs forEachBit=${result.forEachBitUs.toFixed(2)}µs`);
  console.log(`  filler: ${result.filler.ms.toFixed(1)}ms (${result.filler.status}, ${result.filler.placements} placements)`);
  console.log(`  naiveScore:  ${result.naiveScore.passes} passes @ ${result.naiveScore.msPerCandidate.toFixed(2)}ms/candidate = ${result.naiveScore.totalMs.toFixed(1)}ms  (${result.naiveScore.buildGraphCalls} buildGraph, ${result.naiveScore.bitSetAllocs} bitset allocs)`);
  console.log(`  batchedScore: ${result.batchedScore.passes} deltas @ ${result.batchedScore.msPerCandidate.toFixed(3)}ms/candidate = ${result.batchedScore.totalMs.toFixed(1)}ms  (${result.batchedScore.buildGraphCalls} buildGraph)`);
}
