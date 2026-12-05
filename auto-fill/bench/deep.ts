/**
 * Deep-tier measurement harness — REAL French grids × REAL dictionary.
 *
 * Plan: `.agents/plans/solver-completeness.md` §4 ("search quality before
 * throughput") + phase 4. Contract: `.agents/tmp/solver-completeness-spec.md`
 * §"Phase 4 — measurement harness" and §"Non-negotiable semantics".
 *
 * Purpose: measure `DeepFiller` (`auto-fill/src/deep-filler.ts`) on the grids
 * and the word list the product actually uses, so the worker-pool size and the
 * per-edit node budget of phases 5–7 are chosen from data instead of taste.
 *
 * Per case it reports the verdict (`status`, `reason`, `proof`), the ladder tier
 * that produced it (`tier.index` / `tier.maxCandidates`), the deterministic
 * committed-node count, the wall clock, `deadSlots.length`, and the AC-3
 * pre-state (clean/dead, min/mean domain) that makes a grid easy, hard or an
 * AC-3-clean-but-unfillable case. Then:
 *
 *   3. a node-budget scale study on a hard grid (`maxNodes` 1e3…1e6), so it is
 *      visible whether the limiter is the search tree or the clock;
 *   4. the §4 quality tweaks (`lookahead`, transposition sizing, transposition
 *      off) on a solvable-but-not-trivial grid — the plan says "measure before
 *      adopting";
 *   5. fixed-cost-vs-search-cost repeats on an easy grid, because every
 *      candidate edit of the unblocking gate pays the setup again;
 *   6. the **per-edit cost distribution** of a realistic gate workload: clear
 *      one word of a solved 13×10 grid and re-fill it, once per slot — this is
 *      what a worker-pool fan-out would actually run;
 *   7. process memory, for the per-worker `DictionaryIndex` decision.
 *
 * Real grid material: `client/public/debug-db-8.json`, a database dump that
 * ships with the client and holds 58 real published French mots-fléchés grids
 * ("Mots Flex 2" n°01–n°51, "Médor" 10×13 / 10×15, a 26×20 hand-made grid and
 * two 10×10 scratch grids). Every grid is a definition-cell layout:
 * `definition: true` cells interrupt horizontal/vertical runs, so slots are
 * 2–13 letters (one 20-letter outlier on the 26×20 grid) and definitions sit
 * between them, exactly like the product's grids. Most grids carry the
 * *published solution* in `cell.text`; it is used
 * (a) as the real layout and (b) as a realistic "the user has typed some
 * letters" prefill.
 *
 * Run it (from `auto-fill/`; `tsx` is unavailable and `/tmp` is not writable in
 * this sandbox, so bundle first — the recipe used elsewhere in this repo):
 *
 *   cd auto-fill
 *   ./node_modules/.bin/esbuild bench/deep.ts --bundle --platform=node \
 *       --format=esm --outfile=bench/.deep.mjs && node bench/.deep.mjs
 *   rm -f bench/.deep.mjs
 *
 * `bench/.deep.mjs` is scratch output — delete it; nothing tracked uses it.
 *
 * Environment knobs (optional):
 *   DEEP_CASE_CAP_MS    wall-clock cap for one case-table run, default 60000
 *   DEEP_STUDY_CAP_MS   wall-clock cap for one scale/tweak run, default 30000
 *   DEEP_QUICK=1        only sections 1–2 and 6 (fast smoke run)
 */

import { cpus } from "node:os";
import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { AC3Solver } from "../src/ac3-solver";
import { DeepFiller, DEEP_TIERS, defaultTranspositionSize } from "../src/deep-filler";
import { DictionaryIndex } from "../src/dictionary-index";
import type { GridCell, SolverResult } from "../src/ac3-solver";
import type { RawSlot } from "../src/filler";
import type { DeepOptions, DeepResult } from "../src/deep-filler";

// ─── Dictionary ──────────────────────────────────────────────────────────

/**
 * Load the shipped French word list exactly as `tests/solver-reliability.test.ts`
 * and `bench/profile.ts` do (`client/public/fr-fr.zip` → `dico.txt`, diacritics
 * stripped). Built **once** and shared by every case, like a worker would.
 */
function loadFrench(): string[] {
  const path = new URL("../../client/public/fr-fr.zip", import.meta.url);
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

// ─── Real grid material ──────────────────────────────────────────────────

interface DbCell {
  x: number;
  y: number;
  definition?: boolean;
  text?: string;
}
interface DbGrid {
  id: string;
  rows: number;
  cols: number;
  cells: DbCell[][];
  title?: string;
}

const GRID_DB_PATH = new URL("../../client/public/debug-db-8.json", import.meta.url);

function loadGridDb(): DbGrid[] {
  const db = JSON.parse(readFileSync(GRID_DB_PATH, "utf8")) as { grids: DbGrid[] };
  return db.grids;
}

/**
 * Grid → solver cells. Definition cells carry the definition *text* in the
 * dump, but the solver never reads it, so it is dropped.
 *
 * @param letters - `"empty"` blanks every fillable cell; `"published"` keeps the
 *   published solution letters (the puzzle as shipped/exported).
 */
function toCells(grid: DbGrid, letters: "empty" | "published"): GridCell[][] {
  return grid.cells.map((row) =>
    row.map((c) => ({
      x: c.x,
      y: c.y,
      definition: !!c.definition,
      text: letters === "published" && !c.definition ? (c.text ?? "") : "",
    }))
  );
}

/**
 * Derive H/V slots from the cell grid: a slot is a maximal run of
 * non-definition cells longer than one cell — the convention of the client's
 * grid model and of every `auto-fill` test.
 */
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
      } else {
        run.push({ x, y });
      }
    }
  }
  for (let x = 0; x < cols; x++) {
    let run: { x: number; y: number }[] = [];
    for (let y = 0; y <= rows; y++) {
      if (y === rows || cells[y][x].definition) {
        if (run.length > 1) slots.push({ direction: "vertical", cells: run });
        run = [];
      } else {
        run.push({ x, y });
      }
    }
  }
  return slots;
}

/** Deterministic PRNG (mulberry32) — every construction below is seeded. */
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

// ─── Case construction ───────────────────────────────────────────────────

interface Ac3Pre {
  clean: boolean;
  deadSlots: number;
  slotCount: number;
  minDomain: number;
  meanDomain: number;
}

/** AC-3 + `solve()` on the grid: the "is it already inconsistent?" pre-state. */
function ac3Pre(dict: DictionaryIndex, cells: GridCell[][], slots: RawSlot[]): Ac3Pre {
  const solver = new AC3Solver(dict);
  solver.buildGraph(cells, slots);
  const res: SolverResult = solver.solve();
  let minDomain = Infinity;
  let sum = 0;
  for (const slot of res.slots) {
    const size = solver.getDomainSize(slot.id);
    minDomain = Math.min(minDomain, size);
    sum += size;
  }
  return {
    clean: !res.hasDeadEnd,
    deadSlots: res.deadSlots.length,
    slotCount: res.slots.length,
    minDomain: Number.isFinite(minDomain) ? minDomain : 0,
    meanDomain: res.slots.length ? sum / res.slots.length : 0,
  };
}

/**
 * Prefill a deterministic `keep` fraction of the **published** solution's
 * letters into an empty grid — the realistic "a user has typed some of the
 * puzzle" grid. Note the published solution need not be a fill the shipped
 * dictionary accepts (3 of 41 words of this grid are missing from `fr-fr.zip`),
 * which is precisely what makes some of these grids real searches instead of
 * greedy ones.
 */
function prefillFromPublished(grid: DbGrid, keep: number, seed: number): GridCell[][] {
  const solved = toCells(grid, "published");
  const cells = toCells(grid, "empty");
  const points: { x: number; y: number; text: string }[] = [];
  for (const row of solved) {
    for (const c of row) {
      if (!c.definition && c.text) points.push({ x: c.x, y: c.y, text: c.text });
    }
  }
  const rng = mulberry32(seed);
  for (let i = points.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [points[i], points[j]] = [points[j], points[i]];
  }
  const n = Math.round(points.length * keep);
  for (let i = 0; i < n; i++) cells[points[i].y][points[i].x].text = points[i].text;
  return cells;
}

/**
 * A complete fill the **real** dictionary accepts for this layout.
 *
 * Empty real grids are solved greedily by the deep tier (see the results
 * table), so one complete-tier run supplies it. Deterministic for a given
 * solver build — if `Filler`'s ordering changes, the letters this returns
 * change too, and the derived prefills would need re-measuring (which is the
 * point of a benchmark that reports them).
 */
function dictFill(grid: DbGrid, dict: DictionaryIndex): Map<string, string> {
  const cells = toCells(grid, "empty");
  const slots = buildSlots(cells);
  const result = new DeepFiller(dict).search(cells, slots, { tiers: [Infinity] });
  if (result.status !== "solved") {
    throw new Error(`dictFill: empty grid "${grid.title}" was not solved`);
  }
  const letters = new Map<string, string>();
  for (const p of result.placements) {
    p.cells.forEach(({ x, y }, i) => letters.set(`${x},${y}`, p.word[i]));
  }
  return letters;
}

/**
 * Prefill a deterministic `keep` fraction of a known-good fill's letters — the
 * "the user has typed some letters, finish the grid" scenario, guaranteed
 * fillable because the whole fill is a witness.
 */
function prefillFromFill(
  grid: DbGrid,
  fill: Map<string, string>,
  keep: number,
  seed: number
): GridCell[][] {
  const cells = toCells(grid, "empty");
  const points = [...fill.entries()];
  const rng = mulberry32(seed);
  for (let i = points.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [points[i], points[j]] = [points[j], points[i]];
  }
  const n = Math.round(points.length * keep);
  for (let i = 0; i < n; i++) {
    const [key, letter] = points[i];
    const [x, y] = key.split(",").map(Number);
    cells[y][x].text = letter;
  }
  return cells;
}

/**
 * Partially fill a real grid by *placing whole words* into random slots, each
 * checked against the letters already on the grid, so no crossing is ever
 * contradicted. Unlike `prefillFromPublished` this does not start from one
 * global fill: the placed words are locally consistent but need not extend to a
 * complete fill — which is how an AC-3-clean yet unfillable grid arises, and how
 * a half-typed grid looks in practice.
 *
 * No AC-3 runs inside the loop (that costs seconds per attempt against 460k
 * words); the caller measures the AC-3 pre-state once.
 */
function placeRandomWords(
  grid: DbGrid,
  dict: DictionaryIndex,
  wordCount: number,
  seed: number
): { cells: GridCell[][]; placed: number; words: string[] } {
  const cells = toCells(grid, "empty");
  const slots = buildSlots(cells);
  const rng = mulberry32(seed);
  const order = slots.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const words: string[] = [];
  for (const slotIndex of order) {
    if (words.length >= wordCount) break;
    const slot = slots[slotIndex];
    const len = slot.cells.length;
    const list = dict.wordsByLength.get(len);
    if (!list) continue;
    for (let attempt = 0; attempt < 200; attempt++) {
      const word = list[Math.floor(rng() * list.length)];
      let fits = true;
      for (let i = 0; i < len; i++) {
        const fixed = cells[slot.cells[i].y][slot.cells[i].x].text;
        if (fixed && fixed !== word[i]) {
          fits = false;
          break;
        }
      }
      if (!fits) continue;
      slot.cells.forEach(({ x, y }, i) => {
        cells[y][x].text = word[i];
      });
      words.push(word);
      break;
    }
  }
  return { cells, placed: words.length, words };
}

// ─── Measurement ─────────────────────────────────────────────────────────

const CASE_CAP_MS = Number(process.env.DEEP_CASE_CAP_MS ?? 45_000);
const STUDY_CAP_MS = Number(process.env.DEEP_STUDY_CAP_MS ?? 20_000);

interface Run {
  result: DeepResult;
  ms: number;
  /** True when the wall-clock safety cap (not `maxNodes`) ended the search. */
  clockCut: boolean;
}

/**
 * One deep search under a wall-clock safety cap.
 *
 * The cap exists only so a pathological run cannot hang this harness. Node
 * budgets (`maxNodes`) are what the verdicts rest on; a cap hit is reported as
 * a clock cut and never read as a proof (the result's `reason` is `"budget"`
 * anyway, which is exactly the spec's "inconclusive").
 */
function runDeep(
  dict: DictionaryIndex,
  cells: GridCell[][],
  slots: RawSlot[],
  options: DeepOptions,
  capMs: number
): Run {
  const start = performance.now();
  const deadline = start + capMs;
  let clockCut = false;
  const result = new DeepFiller(dict).search(cells, slots, {
    ...options,
    shouldStop: () => {
      if (performance.now() >= deadline) {
        clockCut = true;
        return true;
      }
      return false;
    },
  });
  return { result, ms: performance.now() - start, clockCut };
}

// ─── Formatting ──────────────────────────────────────────────────────────

const pad = (value: string | number, width: number): string =>
  String(value).padStart(width);
const padr = (value: string | number, width: number): string =>
  String(value).padEnd(width);
const num = (value: number): string =>
  Number.isFinite(value) ? String(Math.round(value)) : "inf";
const rate = (nodes: number, ms: number): string =>
  ms > 0 ? ((nodes / ms) * 1000).toFixed(1) : "-";

function verdictOf(run: Run): string {
  const r = run.result;
  if (r.status === "solved") return "solved";
  const cut = run.clockCut ? "+clock" : "";
  return `${r.reason}${r.proof ? `/${r.proof}` : ""}${cut}`;
}

function boundsOf(result: DeepResult): string {
  return `mc=${num(result.bounds.maxCandidates)} mn=${num(result.bounds.maxNodes)}${
    result.bounds.truncated ? " TRUNC" : ""
  }`;
}

// ─── Setup ───────────────────────────────────────────────────────────────

const tLoad = performance.now();
const memBefore = process.memoryUsage();
const words = loadFrench();
const dict = new DictionaryIndex(words);
const memAfter = process.memoryUsage();
const loadMs = performance.now() - tLoad;
const wordCount = [...dict.counts.values()].reduce((a, b) => a + b, 0);
/** Per-worker cost of the word list + its bitset index (heap and typed arrays). */
const dictHeapMb = (memAfter.heapUsed - memBefore.heapUsed) / (1024 * 1024);
const dictTypedMb =
  (memAfter.external - memBefore.external + (memAfter.arrayBuffers - memBefore.arrayBuffers)) /
  (1024 * 1024);
const grids = loadGridDb();

console.log("Deep tier — real French grids × real dictionary");
console.log(
  `host: ${process.platform}/${process.arch}, ${cpus().length} cpus, node ${process.version}`
);
console.log(
  `dictionary: ${wordCount} real French words indexed in ${loadMs.toFixed(0)} ms ` +
    `(client/public/fr-fr.zip → dico.txt); ≈${dictHeapMb.toFixed(0)} MB heap + ` +
    `${Math.abs(dictTypedMb).toFixed(0)} MB typed arrays per worker`
);
console.log(
  `grids: ${grids.length} real published grids from client/public/debug-db-8.json ` +
    `(definition-cell layouts, slots 2–13 letters); wall-clock caps ${CASE_CAP_MS} ms/case, ${STUDY_CAP_MS} ms/study run`
);

// ─── Case catalogue ──────────────────────────────────────────────────────
//
// Grid ids are indexes into client/public/debug-db-8.json; titles appear in the
// table so a reader can find them. Every construction is seeded, hence
// reproducible; the AC-3 pre-state is measured, never assumed.

interface Case {
  name: string;
  grid: DbGrid;
  cells: GridCell[][];
  slots: RawSlot[];
  pre: Ac3Pre;
  options: DeepOptions;
  note: string;
}

const gridEasy = grids[0]; // 13x10  "Mots Flex 2 - n°17"
const gridLarge = grids[13]; // 26x20  "Léo"
const gridSmall = grids[52]; // 10x10  "Nouvelle Grille"

function makeCase(
  name: string,
  grid: DbGrid,
  cells: GridCell[][],
  options: DeepOptions,
  note: string
): Case {
  const slots = buildSlots(cells);
  return { name, grid, cells, slots, pre: ac3Pre(dict, cells, slots), options, note };
}

const twoWordFill = placeRandomWords(gridEasy, dict, 2, 4);
const fourWordFill = placeRandomWords(gridSmall, dict, 4, 1);
const largeFill = dictFill(gridLarge, dict);

const cases: Case[] = [
  makeCase(
    "easy-empty",
    gridEasy,
    toCells(gridEasy, "empty"),
    { tiers: DEEP_TIERS },
    "13×10 real layout, nothing typed — the default ladder, as the unblocking gate would call it"
  ),
  makeCase(
    "easy-empty-complete",
    gridEasy,
    toCells(gridEasy, "empty"),
    { tiers: [Infinity] },
    "same grid on the complete tier only (rung 0 vs rung 3 of the ladder)"
  ),
  makeCase(
    "published-solution",
    gridEasy,
    toCells(gridEasy, "published"),
    { tiers: DEEP_TIERS },
    "the puzzle as shipped: 3 of its 41 words are absent from fr-fr.zip → root dead-end"
  ),
  makeCase(
    "hard-published-15",
    gridEasy,
    prefillFromPublished(gridEasy, 0.15, 11),
    { tiers: [Infinity] },
    "13×10 with 15% of the published letters typed: AC-3 clean, a real (non-greedy) search"
  ),
  makeCase(
    "hard-two-words",
    gridEasy,
    twoWordFill.cells,
    { tiers: [Infinity] },
    `13×10 + 2 crossing-consistent words (${twoWordFill.words.join(", ")}): AC-3 clean, wide open domains`
  ),
  makeCase(
    "large-26x20-empty",
    gridLarge,
    toCells(gridLarge, "empty"),
    { tiers: [Infinity] },
    "26×20 real layout (159 slots), nothing typed"
  ),
  makeCase(
    "large-26x20-25pct",
    gridLarge,
    prefillFromFill(gridLarge, largeFill, 0.25, 11),
    { tiers: [Infinity] },
    "26×20 with 25% of a known-good fill typed: fillable by construction, yet the search crawls"
  ),
  makeCase(
    "ac3clean-unfillable",
    gridSmall,
    fourWordFill.cells,
    { tiers: [Infinity] },
    `10×10 + 4 consistent words (${fourWordFill.words.join(", ")}): AC-3 clean, yet no fill exists`
  ),
  makeCase(
    "ac3clean-relative-cap",
    gridSmall,
    fourWordFill.cells,
    { tiers: [1] },
    "same grid on a 1-candidate tier: exhaustion is truncated → proof must be *relative*"
  ),
];

const hardCase = cases.find((c) => c.name === "hard-two-words")!;
const tweakCase = cases.find((c) => c.name === "hard-published-15")!;

// ─── Section 1: grid context ─────────────────────────────────────────────

console.log("\n1. Grids — AC-3 pre-state (minD = the tightest slot's domain)");
console.log(
  `${padr("case", 24)} ${padr("grid", 21)} ${padr("size", 7)} ${pad("slots", 5)} ` +
    `${pad("free", 5)} ${padr("ac3", 6)} ${pad("minD", 8)} ${pad("meanD", 7)}  note`
);
for (const c of cases) {
  const free = c.cells
    .flat()
    .filter((cell) => !cell.definition && cell.text === "").length;
  console.log(
    `${padr(c.name, 24)} ${padr(c.grid.title ?? "", 21)} ${padr(
      `${c.grid.rows}x${c.grid.cols}`,
      7
    )} ${pad(c.pre.slotCount, 5)} ${pad(free, 5)} ` +
      `${padr(c.pre.clean ? "clean" : "dead", 6)} ${pad(c.pre.minDomain, 8)} ` +
      `${pad(c.pre.meanDomain.toFixed(0), 7)}  ${c.note}`
  );
}

// ─── Section 2: verdicts ─────────────────────────────────────────────────

console.log("\n2. Deep-tier verdicts (nodes are deterministic; ms and nodes/s are wall clock)");
console.log(
  `${padr("case", 24)} ${padr("status", 8)} ${padr("reason", 20)} ${padr("tier", 12)} ` +
    `${pad("nodes", 8)} ${pad("ms", 8)} ${pad("nodes/s", 8)} ${pad("dead", 4)} ${padr("bounds", 26)}`
);
const caseRuns: { c: Case; run: Run }[] = [];
for (const c of cases) {
  const run = runDeep(dict, c.cells, c.slots, c.options, CASE_CAP_MS);
  caseRuns.push({ c, run });
  console.log(
    `${padr(c.name, 24)} ${padr(run.result.status, 8)} ${padr(verdictOf(run), 20)} ` +
      `${padr(`${run.result.tier.index}@${num(run.result.tier.maxCandidates)}`, 12)} ` +
      `${pad(run.result.nodes, 8)} ${pad(run.ms.toFixed(0), 8)} ` +
      `${pad(rate(run.result.nodes, run.ms), 8)} ${pad(run.result.deadSlots.length, 4)} ` +
      `${padr(boundsOf(run.result), 26)}`
  );
}

const quick = process.env.DEEP_QUICK === "1";

if (!quick) {
  // ─── Section 3: node-budget scale study on the hard grids ─────────────
  const tightCase = cases.find((c) => c.name === "large-26x20-25pct")!;
  const scaleTables: { label: string; c: Case }[] = [
    { label: `wide domains — ${hardCase.name} (mean domain ${hardCase.pre.meanDomain.toFixed(0)})`, c: hardCase },
    { label: `tight domains — ${tightCase.name} (mean domain ${tightCase.pre.meanDomain.toFixed(0)})`, c: tightCase },
  ];
  for (const table of scaleTables) {
    console.log(`\n3. Scale study — ${table.label}, complete tier only, maxNodes 1e3…1e6`);
    console.log(
      `${padr("maxNodes", 9)} ${padr("status", 8)} ${padr("reason", 16)} ${pad("nodes", 8)} ` +
        `${pad("ms", 8)} ${pad("nodes/s", 8)}  ended by`
    );
    for (const budget of [1e3, 1e4, 1e5, 1e6]) {
      const run = runDeep(
        dict,
        table.c.cells,
        table.c.slots,
        { tiers: [Infinity], maxNodes: budget },
        STUDY_CAP_MS
      );
      const endedBy = run.clockCut
        ? "wall cap"
        : run.result.reason === "budget"
          ? "node budget"
          : "—";
      console.log(
        `${padr(budget.toExponential(0), 9)} ${padr(run.result.status, 8)} ` +
          `${padr(verdictOf(run), 16)} ${pad(run.result.nodes, 8)} ${pad(run.ms.toFixed(0), 8)} ` +
          `${pad(rate(run.result.nodes, run.ms), 8)}  ${endedBy}`
      );
    }
  }

  // ─── Section 4: quality tweaks (§4 "measure before adopting") ─────────
  //
  // This case *solves*, so nodes-to-solve is a comparable quantity across
  // settings. Where a setting still runs into the wall cap its node count is a
  // budget, not the tree size — said plainly in the column.
  const defaultTrans = defaultTranspositionSize(tweakCase.pre.slotCount);
  const tweaks: { name: string; options: DeepOptions }[] = [
    { name: "baseline (as shipped)", options: { tiers: [Infinity] } },
    { name: "lookahead: true", options: { tiers: [Infinity], lookahead: true } },
    {
      name: `maxTranspositions ${defaultTrans}→4096 (Filler default)`,
      options: { tiers: [Infinity], maxTranspositions: 4_096 },
    },
    {
      name: `maxTranspositions ${defaultTrans}→131072`,
      options: { tiers: [Infinity], maxTranspositions: 131_072 },
    },
    { name: "transposition: false", options: { tiers: [Infinity], transposition: false } },
  ];
  console.log(`\n4. Quality tweaks — ${tweakCase.name} (solvable, so nodes-to-solve compares)`);
  console.log(
    `${padr("setting", 40)} ${padr("status", 8)} ${padr("reason", 16)} ${pad("nodes", 8)} ` +
      `${pad("ms", 8)} ${pad("nodes/s", 8)}`
  );
  for (const tweak of tweaks) {
    const run = runDeep(dict, tweakCase.cells, tweakCase.slots, tweak.options, STUDY_CAP_MS);
    console.log(
      `${padr(tweak.name, 40)} ${padr(run.result.status, 8)} ${padr(verdictOf(run), 16)} ` +
        `${pad(run.result.nodes, 8)} ${pad(run.ms.toFixed(0), 8)} ` +
        `${pad(rate(run.result.nodes, run.ms), 8)}`
    );
  }

  // ─── Section 5: fixed cost vs search cost ─────────────────────────────
  //
  // Each candidate edit of the unblocking gate pays the setup again (buildGraph
  // + the initial AC-3 pass over 460k words). Repeating an easy solve shows how
  // much of a short run is setup rather than search.
  const setupTimes = { buildGraph: 0, solve: 0, search: 0 };
  const setupReps = 3;
  for (let i = 0; i < setupReps; i++) {
    const c = cases[1];
    const t0 = performance.now();
    const solver = new AC3Solver(dict);
    solver.buildGraph(c.cells, c.slots);
    const t1 = performance.now();
    solver.solve();
    const t2 = performance.now();
    runDeep(dict, c.cells, c.slots, { tiers: [Infinity] }, CASE_CAP_MS);
    const t3 = performance.now();
    setupTimes.buildGraph += t1 - t0;
    setupTimes.solve += t2 - t1;
    setupTimes.search += t3 - t2;
  }
  console.log(
    `\n5. Setup breakdown — easy 13×10, mean of ${setupReps}: ` +
      `buildGraph ${(setupTimes.buildGraph / setupReps).toFixed(1)} ms, ` +
      `initial AC-3 solve ${(setupTimes.solve / setupReps).toFixed(1)} ms, ` +
      `whole deep search ${(setupTimes.search / setupReps).toFixed(0)} ms`
  );
  console.log("\n   Fixed cost vs search cost — easy-empty-complete, ×3");
  console.log(`${padr("run", 6)} ${pad("nodes", 8)} ${pad("ms", 8)} ${pad("nodes/s", 8)}`);
  for (let i = 1; i <= 3; i++) {
    const run = runDeep(dict, cases[1].cells, cases[1].slots, { tiers: [Infinity] }, CASE_CAP_MS);
    console.log(
      `${padr(i, 6)} ${pad(run.result.nodes, 8)} ${pad(run.ms.toFixed(0), 8)} ` +
        `${pad(rate(run.result.nodes, run.ms), 8)}`
    );
  }

  // A root dead-end costs *only* the setup — the cheapest possible verdict.
  console.log("\n   published-solution (root dead-end, 0 nodes), ×3 — the cheapest possible verdict");
  for (let i = 1; i <= 3; i++) {
    const c = cases.find((x) => x.name === "published-solution")!;
    const run = runDeep(dict, c.cells, c.slots, { tiers: DEEP_TIERS }, CASE_CAP_MS);
    console.log(
      `${padr(i, 6)} ${pad(run.result.nodes, 8)} ${pad(run.ms.toFixed(0), 8)} ` +
        `${pad(run.result.reason ?? "solved", 10)}`
    );
  }

  // ─── Section 6: per-edit cost of a realistic gate workload ────────────
  //
  // What the worker-pool fan-out of phase 5 would actually run: a solved real
  // grid, one word cleared (a "clear this word" edit), refilled by the deep
  // tier. Reported as a distribution because the pool is sized from the *tail*
  // (the slowest edit decides the latency), not from the mean.
  const easyFill = dictFill(gridEasy, dict);
  const solvedCells = toCells(gridEasy, "empty");
  for (const [key, letter] of easyFill) {
    const [x, y] = key.split(",").map(Number);
    solvedCells[y][x].text = letter;
  }
  const solvedSlots = buildSlots(solvedCells);
  const editRuns: { nodes: number; ms: number; verdict: string }[] = [];
  for (const slot of solvedSlots) {
    const cells = solvedCells.map((row) => row.map((cell) => ({ ...cell })));
    for (const { x, y } of slot.cells) cells[y][x].text = "";
    const run = runDeep(dict, cells, solvedSlots, { tiers: [Infinity] }, 10_000);
    editRuns.push({
      nodes: run.result.nodes,
      ms: run.ms,
      verdict: verdictOf(run),
    });
  }
  const stats = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
    return {
      min: at(0),
      median: at(0.5),
      p90: at(0.9),
      max: sorted[sorted.length - 1],
      mean: values.reduce((a, b) => a + b, 0) / values.length,
    };
  };
  const nodeStats = stats(editRuns.map((r) => r.nodes));
  const msStats = stats(editRuns.map((r) => r.ms));
  const verdictCounts = new Map<string, number>();
  for (const r of editRuns) verdictCounts.set(r.verdict, (verdictCounts.get(r.verdict) ?? 0) + 1);
  console.log(
    `\n6. Per-edit cost — ${editRuns.length} "clear one word, refill" edits on ${gridEasy.title ?? "13×10"}`
  );
  console.log(
    `   nodes   min ${nodeStats.min}  median ${nodeStats.median}  p90 ${nodeStats.p90}  ` +
      `max ${nodeStats.max}  mean ${nodeStats.mean.toFixed(1)}`
  );
  console.log(
    `   ms      min ${msStats.min.toFixed(0)}  median ${msStats.median.toFixed(0)}  ` +
      `p90 ${msStats.p90.toFixed(0)}  max ${msStats.max.toFixed(0)}  mean ${msStats.mean.toFixed(0)}`
  );
  console.log(
    `   verdicts: ${[...verdictCounts.entries()].map(([v, n]) => `${v}×${n}`).join(", ")}; ` +
      `sequential total ${(msStats.mean * editRuns.length / 1000).toFixed(1)} s`
  );
}

// ─── Section 7: memory, for the pool-size decision ───────────────────────

const mem = process.memoryUsage();
console.log(
  `\n7. Memory: rss ${(mem.rss / 1024 / 1024).toFixed(0)} MB, ` +
    `heapUsed ${(mem.heapUsed / 1024 / 1024).toFixed(0)} MB, ` +
    `external ${(mem.external / 1024 / 1024).toFixed(0)} MB — ` +
    `the dictionary part (≈${dictHeapMb.toFixed(0)} MB heap + ` +
    `${Math.abs(dictTypedMb).toFixed(0)} MB typed arrays) is paid once per worker`
);
console.log("\nDone. Interpretation and conclusions: bench/DEEP-RESULTS.md.");
