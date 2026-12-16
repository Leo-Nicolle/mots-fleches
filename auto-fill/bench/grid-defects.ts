/**
 * Where do the defects magazine grids avoid come from? For grids built by
 * `themeConstruct`:
 *
 * 1. Each defect of the final grid — 2-letter word, unchecked letter,
 *    touching clue pair (off the staircase) — is tagged with the packing
 *    geometry around it, first match wins:
 *    - `parallel`: between (or on) two parallel theme words 1–2 lines apart;
 *    - `closure`: on or next to a clue cell closing a theme word;
 *    - `cross-end`: next to a crossing of theme words near a word's end;
 *    - `edge`: next to a theme letter on the last two rows / columns;
 *    - `theme`: next to any other theme letter;
 *    - `none`: away from every theme word.
 * 2. The packed board is shaped again (shape only, no fill) three ways:
 *    as packed, with the theme letters erased but their closing clue cells
 *    kept, and blank. Packed − erased = what the fixed letters cost; erased −
 *    blank = what the fixed clue cells cost.
 *
 *   SIZES=13x20 SEEDS=3 npx vite-node auto-fill/bench/grid-defects.ts
 *   SHOW=1 prints the first grid (theme letters in lowercase).
 */
import { DictionaryIndex } from "../src/dictionary-index";
import { anchoredBoard, boardToCells, buildShape, cloneBoard, PatternCounter, replayPlacements, themeConstruct } from "../src/theme-pack";
import type { Board, ThemePlacement } from "../src/theme-pack";
import { gridQuality } from "../src/grid-quality";
import type { GridQuality } from "../src/grid-quality";
import type { GridCell } from "../src/ac3-solver";
import { mulberry32, loadWords, loadVectors, themeWords, relatedBy } from "./bench-data";

const env = (k: string, d: string) => process.env[k] || d;
const sizes = env("SIZES", "13x20").split(",").map((s) => s.split(/[x×]/).map(Number) as [number, number]);
const seeds = Number(env("SEEDS", "2"));
const shapeTries = Number(env("SHAPE_TRIES", "6"));
const themes = env("THEMES", "animaux,cuisine,mer,musique,sport,jardin").split(",");
const json = (s?: string) => (s ? JSON.parse(s, (_, v) => (v === "Infinity" ? Infinity : v)) : undefined);
const shape = json(process.env.SHAPE);
const pack = json(process.env.PACK);
const anchorsOpt = json(process.env.ANCHORS);
const words = loadWords("fr-fr");
const dict = new DictionaryIndex(words);
const dictSet = new Set(words);
const vectors = loadVectors("fr-fr");
// The client lets a theme word go in as another form only above this similarity.
const related = relatedBy(vectors);
const pc = new PatternCounter(dict);

const TAGS = ["parallel", "closure", "cross-end", "edge", "theme", "none"] as const;
type Tag = (typeof TAGS)[number];

/** Geometry tag sets per cell, from the theme placements. */
function geometry(rows: number, cols: number, placed: ThemePlacement[]) {
  const n = rows * cols;
  const sets: Record<Exclude<Tag, "none">, Uint8Array> = {
    parallel: new Uint8Array(n),
    closure: new Uint8Array(n),
    "cross-end": new Uint8Array(n),
    edge: new Uint8Array(n),
    theme: new Uint8Array(n),
  };
  const ok = (x: number, y: number) => x >= 0 && y >= 0 && x < cols && y < rows;
  const around = (set: Uint8Array, x: number, y: number, r: number) => {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (ok(x + dx, y + dy)) set[(y + dy) * cols + x + dx] = 1;
  };
  const cellsOf = (p: ThemePlacement) => {
    const [dx, dy] = p.direction === "horizontal" ? [1, 0] : [0, 1];
    return Array.from({ length: p.word.length }, (_, k) => [p.x + dx * k, p.y + dy * k]);
  };
  const owners = new Map<number, { p: ThemePlacement; k: number }[]>();
  for (const p of placed) {
    const [dx, dy] = p.direction === "horizontal" ? [1, 0] : [0, 1];
    cellsOf(p).forEach(([x, y], k) => {
      const i = y * cols + x;
      owners.set(i, [...(owners.get(i) ?? []), { p, k }]);
      around(sets.theme, x, y, 1);
      if (x >= cols - 2 || y >= rows - 2) around(sets.edge, x, y, 1);
    });
    for (const [cx, cy] of [
      [p.x - dx, p.y - dy],
      [p.x + dx * p.word.length, p.y + dy * p.word.length],
    ])
      if (ok(cx, cy) && cx > 0 && cy > 0)
        for (const [ax, ay] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) if (ok(cx + ax, cy + ay)) sets.closure[(cy + ay) * cols + cx + ax] = 1;
  }
  for (const [i, os] of owners) {
    if (os.length < 2) continue;
    if (os.some(({ p, k }) => k <= 1 || k >= p.word.length - 2)) around(sets["cross-end"], i % cols, Math.floor(i / cols), 1);
  }
  // Parallel theme words 1–2 free lines apart, overlapping over ≥ 2 cells.
  for (const a of placed)
    for (const b of placed) {
      if (a === b || a.direction !== b.direction) continue;
      const h = a.direction === "horizontal";
      const [aLine, bLine] = h ? [a.y, b.y] : [a.x, b.x];
      if (bLine - aLine < 2 || bLine - aLine > 3) continue;
      const [aS, bS] = h ? [a.x, b.x] : [a.y, b.y];
      const lo = Math.max(aS, bS);
      const hi = Math.min(aS + a.word.length, bS + b.word.length) - 1;
      if (hi - lo < 1) continue;
      for (let t = lo; t <= hi; t++)
        for (let l = aLine; l <= bLine; l++) sets.parallel[h ? l * cols + t : t * cols + l] = 1;
    }
  return (cells: number[]): Tag => {
    for (const t of TAGS) if (t !== "none" && cells.some((i) => sets[t][i])) return t;
    return "none";
  };
}

const KEYS: [keyof GridQuality, string][] = [
  ["clueDensity", "clues"],
  ["checkedRate", "checked"],
  ["twoShare", "2-let"],
  ["shortShare", "≤3"],
  ["touchingShare", "touching"],
];
const fmt = (qs: GridQuality[]) =>
  KEYS.map(([k, h]) => `${h} ${Math.round((100 * qs.reduce((a, q) => a + (q[k] as number), 0)) / Math.max(1, qs.length))} %`).join(", ");

for (const [cols, rows] of sizes) {
  const counts: Record<string, Record<Tag, number>> = {};
  const add = (kind: string, tag: Tag) => {
    counts[kind] ??= Object.fromEntries(TAGS.map((t) => [t, 0])) as Record<Tag, number>;
    counts[kind][tag]++;
  };
  const split: Record<string, GridQuality[]> = { packed: [], erased: [], blank: [] };
  const tries: Record<string, number> = { packed: 0, erased: 0, blank: 0 };
  let n = 0;
  let themeN = 0;
  const byCoverage: [number, number][] = [];
  let shown = !process.env.SHOW;
  const anchors = anchorsOpt ?? { corner: Math.min(6, Math.round(0.6 * Math.min(rows, cols))) };
  for (const theme of themes) {
    const pool = themeWords(vectors, theme, dictSet, Math.max(rows, cols) - 1, Math.min(32, Math.max(12, Math.round((rows * cols) / 8))));
    for (let s = 0; s < seeds; s++) {
      const res = themeConstruct(dict, rows, cols, pool, { rng: mulberry32(31 * s + 7), qualityMs: 1000, related, shape, pack, anchors: anchorsOpt });
      if (!res.cells) continue;
      n++;
      themeN += res.placed.length;
      const g = res.cells;
      const tagOf = geometry(rows, cols, res.placed);
      const themeCells = new Set(res.placed.flatMap((p) => Array.from({ length: p.word.length }, (_, k) => (p.direction === "horizontal" ? p.y * cols + p.x + k : (p.y + k) * cols + p.x))));
      let bad = 0;
      defects(g, (kind, cells) => {
        add(kind, tagOf(cells));
        if (kind === "unchecked letter") add(themeCells.has(cells[0]) ? "  …theme letter" : "  …filler letter", tagOf(cells));
        if (kind !== "touching pair") bad++;
      });
      byCoverage.push([themeCells.size / (rows * cols), bad]);
      for (let i = 0; i < rows * cols; i++) if (!g[Math.floor(i / cols)][i % cols].definition) add("(letter cells)", tagOf([i]));
      if (!shown) {
        shown = true;
        const theme = new Set(res.placed.flatMap((p) => Array.from({ length: p.word.length }, (_, k) => (p.direction === "horizontal" ? p.y * cols + p.x + k : (p.y + k) * cols + p.x))));
        console.log(g.map((r, y) => r.map((c, x) => (c.definition ? "■" : theme.has(y * cols + x) ? c.text.toLowerCase() : c.text)).join(" ")).join("\n"));
      }
      // Shape the packed board again: as packed, letters erased, blank.
      const start = anchoredBoard(rows, cols, anchors);
      const packed = replayPlacements(start, res.placed);
      const erased = cloneBoard(packed);
      for (let i = 0; i < erased.txt.length; i++) {
        if (!erased.txt[i]) continue;
        erased.txt[i] = "";
        erased.keep[i] = start.keep[i];
      }
      const boards: [string, Board][] = [["packed", packed], ["erased", erased], ["blank", start]];
      for (const [label, b] of boards) {
        for (let t = 0; t < shapeTries; t++) {
          tries[label]++;
          const shaped = buildShape(dict, b, { ...shape, rng: mulberry32(1000 * s + t + 1) }, pc);
          if (shaped) split[label].push(gridQuality(boardToCells(shaped)));
        }
      }
    }
  }
  console.log(`\n${cols}×${rows}: ${n} grids, ${(themeN / Math.max(1, n)).toFixed(1)} theme words`);
  console.log(`defects per grid by geometry (first match: ${TAGS.join(" > ")})`);
  for (const [kind, c] of Object.entries(counts)) {
    const tot = TAGS.reduce((a, t) => a + c[t], 0);
    console.log(`  ${kind.padEnd(16)} ${(tot / n).toFixed(1).padStart(5)}: ` + TAGS.map((t) => `${t} ${(c[t] / n).toFixed(1)}`).join(", "));
  }
  byCoverage.sort((a, b) => a[0] - b[0]);
  const half = byCoverage.length >> 1;
  const avg = (xs: [number, number][], k: 0 | 1) => xs.reduce((a, x) => a + x[k], 0) / Math.max(1, xs.length);
  for (const [label, xs] of [["low", byCoverage.slice(0, half)], ["high", byCoverage.slice(half)]] as const)
    console.log(`  ${label}-coverage half: theme letters ${Math.round(100 * avg(xs, 0))} %, 2-letter words + unchecked letters ${avg(xs, 1).toFixed(1)}/grid`);
  console.log(`shapes only (no fill), ${shapeTries} tries per grid:`);
  for (const label of Object.keys(split))
    console.log(`  ${label.padEnd(7)} ${split[label].length}/${tries[label]} shaped: ${fmt(split[label])}`);
}

/** Calls `on` for every 2-letter word, unchecked letter and touching clue pair (off the staircase). */
function defects(g: GridCell[][], on: (kind: string, cells: number[]) => void): void {
  const rows = g.length;
  const cols = g[0].length;
  const def = (x: number, y: number) => x < 0 || y < 0 || x >= cols || y >= rows || g[y][x].definition;
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x;
      if (g[y][x].definition) {
        if (x === 0 || y === 0) continue;
        for (const [nx, ny] of [[x + 1, y], [x, y + 1]])
          if (nx < cols && ny < rows && g[ny][nx].definition) on("touching pair", [i, ny * cols + nx]);
        continue;
      }
      // 2-letter words, counted from their first letter.
      if (def(x - 1, y) && !def(x + 1, y) && def(x + 2, y)) on("2-letter word", [i, i + 1]);
      if (def(x, y - 1) && !def(x, y + 1) && def(x, y + 2)) on("2-letter word", [i, i + cols]);
      if (x === 0 || y === 0) continue;
      const h = !def(x - 1, y) || !def(x + 1, y);
      const v = !def(x, y - 1) || !def(x, y + 1);
      if (!(h && v)) on("unchecked letter", [i]);
    }
}
