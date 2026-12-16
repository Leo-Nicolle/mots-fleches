/**
 * Word-first construction benchmark.
 *
 * Headline: completion rate of the `Constructor` (word-first) vs the production
 * shape-first path (the `client/src/js/maze-generator.ts` staircase + weighted
 * cuts, reimplemented here deterministically over plain `GridCell[][]`) followed
 * by a greedy freedom-ranked fill.
 *
 * Run (from the repo root):
 *   npx vite-node auto-fill/bench/constructor.ts
 *   LOCALE=fr-fr ROWS=9 COLS=9 GRIDS=5 JSON=1 npx vite-node auto-fill/bench/constructor.ts
 *
 * The full 13x13 / 20x13 matrix is expensive; pass ROWS/COLS to run a single
 * size (both set ⇒ that size only, otherwise the [9x9, 13x13, 20x13] matrix).
 */

import { DictionaryIndex } from "../src/dictionary-index";
import { AC3Solver } from "../src/ac3-solver";
import { Constructor } from "../src/constructor";
import { buildRuns } from "../src/slots";
import { loadZipWords } from "./dictionary";
import type { GridCell } from "../src/ac3-solver";
import type { RawSlot } from "../src/filler";

/** Deterministic PRNG (mulberry32), same family as `profile.ts` / `greedy-fill.ts`. */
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

function envNum(name: string, fallback: number): number {
  const v = process.env[name];
  if (v === undefined || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

// ─── Shape-first baseline (deterministic port of client/src/js/maze-generator.ts) ──

function getLength(
  vec: { x: number; y: number },
  cells: GridCell[][],
  pos: { x: number; y: number }
): number {
  let length = -1;
  let { x, y } = pos;
  while (cells[y] && cells[y][x] && !cells[y][x].definition) {
    length++;
    x += vec.x;
    y += vec.y;
  }
  return length;
}

function getBounds(
  cells: GridCell[][],
  x: number,
  y: number,
  direction: "horizontal" | "vertical"
): { cells: { x: number; y: number }[]; length: number } {
  const rows = cells.length;
  const cols = cells[0].length;
  if (x < 0 || x >= cols || y < 0 || y >= rows || cells[y][x].definition) {
    return { cells: [], length: 0 };
  }
  const out: { x: number; y: number }[] = [];
  if (direction === "horizontal") {
    let sx = x;
    while (sx > 0 && !cells[y][sx - 1].definition) sx--;
    let ex = x;
    while (ex < cols - 1 && !cells[y][ex + 1].definition) ex++;
    for (let i = sx; i <= ex; i++) out.push({ x: i, y });
  } else {
    let sy = y;
    while (sy > 0 && !cells[sy - 1][x].definition) sy--;
    let ey = y;
    while (ey < rows - 1 && !cells[ey + 1][x].definition) ey++;
    for (let i = sy; i <= ey; i++) out.push({ x, y: i });
  }
  return { cells: out, length: out.length };
}

/** Mirror of maze-generator's `getDistribution` (bugs included, for parity). */
function getDistribution(
  cells: GridCell[][],
  min: number,
  max: number
): Record<string, number> {
  const rows = cells.length;
  const cols = cells[0].length;
  const visitedH = new Set<string>();
  const visitedV = new Set<string>();
  const distribution: Record<string, number> = {};
  for (let i = min; i <= max; i++) distribution[i] = 0;
  let total = 0;
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const id = `${i}-${j}`;
      if (visitedH.has(id) || cells[i][j].definition) continue;
      const bounds = getBounds(cells, j, i, "horizontal");
      if (!bounds.length) continue;
      for (let k = 0; k < bounds.length; k++) {
        visitedH.add(`${bounds.cells[k].y}-${bounds.cells[k].x}`);
      }
      if (!distribution[bounds.length]) distribution[bounds.length] = 0;
      distribution[bounds.length] += 1;
      total++;
    }
  }
  for (let j = 0; j < cols; j++) {
    for (let i = 0; i < rows; i++) {
      const id = `${i}-${j}`;
      if (visitedV.has(id) || cells[i][j].definition) continue;
      const bounds = getBounds(cells, j, i, "vertical");
      if (!bounds.length) continue;
      for (let k = 0; k < bounds.length; k++) {
        visitedH.add(`${bounds.cells[k].y}-${bounds.cells[k].x}`);
      }
      if (!distribution[bounds.length]) distribution[bounds.length] = 0;
      distribution[bounds.length] += 1;
      total++;
    }
  }
  const maxD = Math.max(...Object.keys(distribution).map((e) => +e));
  [0, min].fill(0).forEach((_, i) => {
    delete distribution[i];
  });
  new Array(Math.max(max, maxD) - Math.min(max, maxD)).fill(0).forEach((_, i) => {
    delete distribution[i + Math.min(max, maxD)];
  });
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(distribution)) {
    out[key] = value / total;
  }
  return out;
}

/** Mirror of maze-generator's `scaleDistribution` (slice-by-index, for parity). */
function scaleDistribution(
  distribution: [number, number][],
  maxLength: number
): Record<string, number> {
  const total = distribution
    .slice(2, maxLength + 1)
    .reduce((acc, [, e]) => acc + e, 0);
  return distribution
    .slice(2, maxLength + 1)
    .reduce((acc, [key, value]) => {
      acc[key] = value / total;
      return acc;
    }, {} as Record<string, number>);
}

interface Place {
  y: number;
  x: number;
  lengthLeft: number;
  lengthRight: number;
  lengthBottom: number;
  lengthTop: number;
  lengthH: number;
  lengthV: number;
}

/** Mirror of maze-generator's `placeDefinition` (weighted cut via the PRNG). */
function placeDefinition(
  scaledDistrib: Record<string, number>,
  cells: GridCell[][],
  minWord: number,
  maxWord: number,
  rng: () => number
): void {
  const rows = cells.length;
  const cols = cells[0].length;
  const lengths: Place[] = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (cells[y][x].definition) continue;
      const lengthLeft = getLength({ x: -1, y: 0 }, cells, { x, y });
      const lengthRight = getLength({ x: 1, y: 0 }, cells, { x, y });
      const lengthTop = getLength({ x: 0, y: -1 }, cells, { x, y });
      const lengthBottom = getLength({ x: 0, y: 1 }, cells, { x, y });
      const lengthH = lengthLeft + lengthRight + 1;
      const lengthV = lengthTop + lengthBottom + 1;
      lengths.push({ y, x, lengthLeft, lengthRight, lengthBottom, lengthTop, lengthH, lengthV });
    }
  }

  const actDistrib = getDistribution(cells, minWord, maxWord);
  const weights = lengths
    .map((e) => {
      const weightIfCut = [e.lengthLeft, e.lengthRight, e.lengthTop, e.lengthBottom]
        .map((length) => (scaledDistrib[length] || 0) - (actDistrib[length] || 0))
        .reduce((acc, diff) => acc + (diff + 1) / 2, 0) / 4;
      const weightIfNotCut = [e.lengthH, e.lengthV]
        .map((length) => (actDistrib[length] || 0) - (scaledDistrib[length] || 0))
        .reduce((acc, diff) => acc + (diff + 1) / 2, 0) / 2;
      const weight = weightIfCut + weightIfNotCut;
      const impossible =
        e.lengthLeft < minWord ||
        e.lengthTop < minWord ||
        (e.x < cols - 1 && e.lengthRight < minWord) ||
        (e.y < rows - 1 && e.lengthBottom < minWord) ||
        (e.x === cols - 1 && e.y === rows - 1);
      return { x: e.x, y: e.y, weight: weight * (1 - +impossible) };
    })
    .sort((a, b) => a.weight - b.weight);

  const totalWeight = weights.reduce((acc, p) => acc + p.weight, 0);
  const chosenCut = rng() * totalWeight;
  const cut = weights.reduce(
    (acc, e) => {
      if (acc.chosen) return acc;
      acc.total += e.weight;
      if (acc.total > chosenCut) acc.chosen = e;
      return acc;
    },
    { total: 0, chosen: null as { x: number; y: number; weight: number } | null }
  ).chosen;
  if (cut) cells[cut.y][cut.x].definition = true;
}

/** Deterministic shape-first generator: staircase + weighted cuts. */
function generateShapeFirst(
  rows: number,
  cols: number,
  distribution: [number, number][],
  rng: () => number
): GridCell[][] {
  const cells: GridCell[][] = Array.from({ length: rows }, (_, y) =>
    Array.from({ length: cols }, (_, x) => ({ x, y, definition: false, text: "" }))
  );
  const minWord = 2;
  const maxWord = Math.max(...distribution.map(([l]) => l));
  const scaledDistrib = scaleDistribution(distribution, Math.max(rows, cols));

  for (let i = 0; i < cols; i += 2) cells[0][i].definition = true;
  for (let i = 0; i < rows; i += 2) cells[i][0].definition = true;
  for (let i = 0; i < rows; i++) {
    placeDefinition(scaledDistrib, cells, minWord, maxWord, rng);
  }
  return cells;
}

function buildSlots(cells: GridCell[][]): RawSlot[] {
  const rows = cells.length;
  const cols = cells[0].length;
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
  return slots;
}

/** Greedy freedom-ranked fill (no backtracking), mirroring `bench/greedy-fill.ts`. */
function greedyFill(
  dict: DictionaryIndex,
  cells: GridCell[][],
  slots: RawSlot[],
  cap: number
): { outcome: "complete" | "dead-end" | "invalid"; nodes: number } {
  const text = cells.map((row) => row.map((c) => c.text));
  const solver = new AC3Solver(dict);
  solver.buildGraph(cells, slots);
  const res = solver.solve();
  if (res.hasDeadEnd) return { outcome: "invalid", nodes: 0 };
  let nodes = 0;
  for (;;) {
    const incomplete = res.slots.filter(
      (s) => s.cells.some(({ x, y }) => text[y][x] === "") && solver.getDomainSize(s.id) > 0
    );
    if (incomplete.length === 0) return { outcome: "complete", nodes };
    const target = incomplete.reduce((a, b) => {
      const da = solver.getDomainSize(a.id);
      const db = solver.getDomainSize(b.id);
      if (da !== db) return da <= db ? a : b;
      return solver.getCrossingCount(a.id) >= solver.getCrossingCount(b.id) ? a : b;
    });
    const candidates = solver.suggest(target.id, cap).map((s) => s.word);
    let placed = false;
    for (const word of candidates) {
      const r = solver.setWord(target.id, word);
      if (!r.hasDeadEnd) {
        target.cells.forEach(({ x, y }, i) => {
          text[y][x] = word[i];
        });
        nodes++;
        placed = true;
        break;
      }
      solver.revert();
    }
    if (!placed) return { outcome: "dead-end", nodes };
  }
}

// ─── Metrics ────────────────────────────────────────────────────────────

function gridMetrics(cells: GridCell[][]): { wordLength: number; definitions: number } {
  let totalLength = 0;
  let wordCount = 0;
  for (const run of buildRuns(cells)) {
    if (run.length < 2) continue;
    if (run.cells.every(({ x, y }) => cells[y][x].text !== "")) {
      totalLength += run.length;
      wordCount++;
    }
  }
  let definitions = 0;
  for (const row of cells) for (const c of row) if (c.definition) definitions++;
  return { wordLength: wordCount ? totalLength / wordCount : 0, definitions };
}

interface RunRow {
  engine: "word-first" | "shape-first";
  runOrder: "light" | "mrv" | "—";
  symmetry: boolean;
  complete: number;
  notComplete: number;
  invalid: number;
  successRate: number;
  avgWordLength: number;
  avgDefinitions: number;
  avgNodes: number;
  avgMs: number;
}

// ─── Main ───────────────────────────────────────────────────────────────

const locale = process.env.LOCALE ?? "fr-fr";
const rowsEnv = envNum("ROWS", 0);
const colsEnv = envNum("COLS", 0);
const gridCount = envNum("GRIDS", 100);
const maxNodes = envNum("NODES", 300);
const timeBudgetMs = envNum("TIME_MS", 1000);
const greedyCap = envNum("GREEDY_CAP", 60);

const sizes: { rows: number; cols: number }[] =
  rowsEnv > 0 && colsEnv > 0
    ? [{ rows: rowsEnv, cols: colsEnv }]
    : [
        { rows: 9, cols: 9 },
        { rows: 13, cols: 13 },
        { rows: 20, cols: 13 },
      ];

const t0 = performance.now();
const words = loadZipWords(locale);
const dict = new DictionaryIndex(words);
const dictBuildMs = performance.now() - t0;

// Word-length histogram (what `wordsSearch.getDistribution()` returns), for the
// shape-first baseline's `scaleDistribution`.
const lengthCounts = new Map<number, number>();
for (const w of words) lengthCounts.set(w.length, (lengthCounts.get(w.length) ?? 0) + 1);
const distribution: [number, number][] = [...lengthCounts.entries()].sort(([a], [b]) => a - b);

const rows_out: RunRow[] = [];

for (const { rows, cols } of sizes) {
  const configs: { engine: "word-first" | "shape-first"; runOrder: "light" | "mrv" | "—"; symmetry: boolean }[] = [
    { engine: "word-first", runOrder: "light", symmetry: false },
    { engine: "word-first", runOrder: "light", symmetry: true },
    { engine: "word-first", runOrder: "mrv", symmetry: false },
    { engine: "word-first", runOrder: "mrv", symmetry: true },
    { engine: "shape-first", runOrder: "—", symmetry: false },
  ];

  for (const cfg of configs) {
    let complete = 0;
    let notComplete = 0;
    let invalid = 0;
    let wordLenSum = 0;
    let defSum = 0;
    let nodesSum = 0;
    let msSum = 0;

    for (let g = 0; g < gridCount; g++) {
      const tStart = performance.now();

      if (cfg.engine === "word-first") {
        const ctor = new Constructor(dict);
        const res = ctor.construct({
          rows,
          cols,
          runOrder: cfg.runOrder,
          symmetry: cfg.symmetry,
          maxNodes,
          timeBudgetMs,
        });
        msSum += performance.now() - tStart;
        nodesSum += res.nodes;
        if (res.status === "solved") {
          complete++;
          const m = gridMetrics(res.cells);
          wordLenSum += m.wordLength;
          defSum += m.definitions;
        } else {
          notComplete++;
        }
      } else {
        const rng = mulberry32(12345 + g);
        const shapeCells = generateShapeFirst(rows, cols, distribution, rng);
        const slots = buildSlots(shapeCells);
        const result = greedyFill(dict, shapeCells, slots, greedyCap);
        msSum += performance.now() - tStart;
        nodesSum += result.nodes;
        if (result.outcome === "complete") {
          complete++;
          const m = gridMetrics(shapeCells);
          wordLenSum += m.wordLength;
          defSum += m.definitions;
        } else if (result.outcome === "dead-end") {
          notComplete++;
        } else {
          invalid++;
        }
      }
    }

    const attempted = complete + notComplete;
    rows_out.push({
      engine: cfg.engine,
      runOrder: cfg.runOrder,
      symmetry: cfg.symmetry,
      complete,
      notComplete,
      invalid,
      successRate: attempted ? complete / attempted : 0,
      avgWordLength: complete ? wordLenSum / complete : 0,
      avgDefinitions: complete ? defSum / complete : 0,
      avgNodes: gridCount ? nodesSum / gridCount : 0,
      avgMs: gridCount ? msSum / gridCount : 0,
    });
  }
}

if (process.env.JSON) {
  console.log(
    JSON.stringify(
      {
        locale,
        sizes: sizes.map((s) => `${s.rows}x${s.cols}`),
        grids: gridCount,
        maxNodes,
        timeBudgetMs,
        greedyCap,
        dictBuildMs: Math.round(dictBuildMs),
        results: rows_out.map((r) => ({
          ...r,
          successRate: Number(r.successRate.toFixed(3)),
          avgWordLength: Number(r.avgWordLength.toFixed(2)),
          avgDefinitions: Number(r.avgDefinitions.toFixed(2)),
          avgNodes: Math.round(r.avgNodes),
          avgMs: Math.round(r.avgMs),
        })),
      },
      null,
      2
    )
  );
} else {
  console.log(
    `constructor  locale=${locale} grids=${gridCount} maxNodes=${maxNodes} timeBudget=${timeBudgetMs}ms (dict ${Math.round(dictBuildMs)}ms)`
  );
  console.log("");
  console.log(
    `${"engine".padEnd(12)} ${"order".padEnd(7)} ${"sym".padEnd(4)} ${"complete".padStart(9)} ${"dead".padStart(6)} ${"invalid".padStart(8)}  ${"success".padStart(8)}  ${"avgLen".padStart(7)} ${"avgDef".padStart(7)} ${"avgNodes".padStart(9)} ${"avgMs".padStart(7)}`
  );
  for (const r of rows_out) {
    const sym = r.symmetry ? "on" : "off";
    const ok = r.complete.toString().padStart(9);
    const dead = r.notComplete.toString().padStart(6);
    const inv = r.invalid.toString().padStart(8);
    const rate = `${(r.successRate * 100).toFixed(1)}%`.padStart(8);
    console.log(
      `${r.engine.padEnd(12)} ${r.runOrder.padEnd(7)} ${sym.padEnd(4)} ${ok} ${dead} ${inv}  ${rate}  ${r.avgWordLength.toFixed(2).padStart(7)} ${r.avgDefinitions.toFixed(2).padStart(7)} ${Math.round(r.avgNodes).toString().padStart(9)} ${Math.round(r.avgMs).toString().padStart(7)}`
    );
  }
}
