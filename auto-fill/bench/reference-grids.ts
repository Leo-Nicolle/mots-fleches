/**
 * Compare published-style grids (typed in by users) with ours, on the
 * `gridQuality` metrics. Input: a text file, one grid per block, one line per
 * row, a space = clue cell (trailing spaces may be trimmed).
 *
 *   GRIDS=ocr/grids-ocr.md npx vite-node auto-fill/bench/reference-grids.ts
 */
import { readFileSync } from "node:fs";
import { DictionaryIndex } from "../src/dictionary-index";
import { themeConstruct } from "../src/theme-pack";
import { gridQuality } from "../src/grid-quality";
import { gridLayout } from "../src/grid-layout";
import type { GridLayout } from "../src/grid-layout";
import type { GridQuality } from "../src/grid-quality";
import type { GridCell } from "../src/ac3-solver";
import { mulberry32, loadWords, loadVectors, themeWords, relatedBy } from "./bench-data";

const file = process.env.GRIDS ?? new URL("../../grids-sample.md", import.meta.url).pathname;
const text = readFileSync(file, "utf8");
const ocr = /^## PAGE/m.test(text);
const blocks = ocr ? ocrBlocks(text) : text
  .split(/\n\s*\n/)
  .map((b) => b.split("\n").filter((l) => l.trim().length > 0))
  .filter((b) => b.length > 1);

/**
 * OCR'd magazine (`ocr/grids-ocr.md`): one fenced grid per `## PAGE n`
 * section; sections flagged ⚠ (unreadable or cut) are skipped, and so are
 * grids with ragged rows, a broken staircase (row 0 / column 0 must hold
 * letters on odd positions; even positions may be a clue or a short word)
 * few dictionary words (`OCR_MIN_HIT`, words of ≥ 3 letters) or a run
 * longer than 16 letters (clue cells read as letters), or letters in more
 * than one piece — what OCR damage looks like.
 */
function ocrBlocks(src: string): string[][] {
  const dico = new Set(loadWords("fr-fr"));
  const minHit = Number(process.env.OCR_MIN_HIT ?? "0.6");
  const pct = (x: number) => `${Math.round(100 * x)} %`;
  const hits: number[] = [];
  const runsOf = (lines: string[]) =>
    [...lines, ...[...lines[0]].map((_, x) => lines.map((l) => l[x]).join(""))].flatMap((l) => l.slice(1).split(" "));
  const hitRate = (lines: string[]) => {
    const ws = runsOf(lines).filter((w) => w.length >= 3);
    return ws.filter((w) => dico.has(w)).length / Math.max(1, ws.length);
  };
  const onePiece = (lines: string[]) => {
    const w = lines[0].length;
    const letters = lines.flatMap((l, y) => [...l].flatMap((c, x) => (c === " " ? [] : [y * w + x])));
    const seen = new Set([letters[0]]);
    for (const stack = [letters[0]]; stack.length; ) {
      const i = stack.pop()!;
      for (const j of [i - w, i + w, i % w ? i - 1 : -1, (i + 1) % w ? i + 1 : -1])
        if (j >= 0 && !seen.has(j) && lines[Math.floor(j / w)]?.[j % w] !== " " && j < lines.length * w) { seen.add(j); stack.push(j); }
    }
    return seen.size === letters.length;
  };
  const out: string[][] = [];
  const skipped: string[] = [];
  for (const sec of src.split(/^## /m).slice(1)) {
    const title = sec.split("\n")[0].trim();
    const m = /```\n([\s\S]*?)\n```/.exec(sec);
    if (!m) continue;
    const lines = m[1].split("\n");
    const width = lines[0].length;
    const stair = (s: string) => s[0] === " " && [...s].every((c, i) => i % 2 === 0 || c !== " " || i === s.length - 1);
    const hit = hitRate(lines);
    const bad =
      title.includes("⚠") ? "flagged" :
      lines.some((l) => l.length !== width) ? "ragged" :
      !stair(lines[0]) ? "row 0" :
      !stair(lines.map((l) => l[0]).join("")) ? "column 0" :
      hit < minHit ? `dico ${Math.round(100 * hit)} %` :
      // Clue cells read as letters merge words: the longest real ones are 16.
      runsOf(lines).some((w) => w.length > 16) ? "merged run" :
      // Published grids are one piece: islands are letters read as blanks.
      !onePiece(lines) ? "islands" : "";
    hits.push(hit);
    if (bad) skipped.push(`${title.replace(/\s+⚠.*/, "")} (${bad})`);
    else out.push(lines);
  }
  hits.sort((a, b) => a - b);
  console.log(`OCR: ${out.length} grids kept, skipped ${skipped.join(", ")}`);
  console.log(`dictionary hit rate per grid: min ${pct(hits[0])}, median ${pct(hits[hits.length >> 1])}, max ${pct(hits[hits.length - 1])}\n`);
  return out;
}
const seen = new Set<string>();
const grids: GridCell[][][] = [];
for (const raw of blocks) {
  // Row 0 is the clue staircase: letters on odd columns. A row typed with one
  // space too many ("  L L…" instead of " L L…") is shifted back.
  const lines = raw[0].startsWith("  ") ? [raw[0].slice(1), ...raw.slice(1)] : raw;
  const key = lines.join("|").replace(/\s+$/gm, "");
  if (seen.has(key)) continue; // the sample repeats one grid
  seen.add(key);
  const cols = Math.max(...lines.map((l) => l.trimEnd().length));
  grids.push(lines.map((l, y) => Array.from(l.padEnd(cols).slice(0, cols), (ch, x) => ({ x, y, definition: ch === " ", text: ch === " " ? "" : ch }))));
}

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
];
const row = (label: string, qs: GridQuality[], extra = "") =>
  console.log(
    `${label.padEnd(16)} ${String(qs.length).padStart(3)} ` +
      keys.map(([k, , s]) => ((qs.reduce((a, q) => a + (q[k] as number), 0) / Math.max(1, qs.length)) * s).toFixed(s === 100 ? 0 : 2).padStart(9)).join(" ") +
      extra
  );
console.log(`${"grids".padEnd(16)} ${"n".padStart(3)} ` + keys.map(([, h]) => h.padStart(9)).join(" "));

const bySize = new Map<string, GridQuality[]>();
for (const g of grids) {
  const k = `${g[0].length}×${g.length}`;
  bySize.set(k, [...(bySize.get(k) ?? []), gridQuality(g)]);
}
const longest = Math.max(...grids.flatMap((g) => gridLongest(g)));
for (const [size, qs] of bySize) row(`users ${size}`, qs);
const profiles: string[] = [];
const layouts: [string, GridCell[][][]][] = [["users", grids]];
profiles.push(profile("users", grids));
row("users all", [...bySize.values()].flat(), `   longest word ${longest}`);

/** Long words per grid, and whether row 1 / the last full row is one word. */
function profile(label: string, gs: GridCell[][][]): string {
  let l8 = 0;
  let l10 = 0;
  let row1 = 0;
  let col1 = 0;
  const longestIn = (line: GridCell[]) => Math.max(...runLengths([line]));
  for (const g of gs) {
    const lens = gridLongest(g);
    l8 += lens.filter((n) => n >= 8).length;
    l10 += lens.filter((n) => n >= 10).length;
    const cols = g[0].length;
    row1 += longestIn(g[1]) / cols;
    col1 += longestIn(g.map((r) => r[1])) / g.length;
  }
  const n = Math.max(1, gs.length);
  return `${label.padEnd(6)} words ≥8: ${(l8 / n).toFixed(1)}/grid, ≥10: ${(l10 / n).toFixed(1)}/grid, longest word on row 1: ${Math.round((100 * row1) / n)} % of the width, on column 1: ${Math.round((100 * col1) / n)} % of the height`;
}

function gridLongest(g: GridCell[][]): number[] {
  return runLengths([...g, ...g[0].map((_, x) => g.map((r) => r[x]))]);
}

function runLengths(lines: GridCell[][]): number[] {
  const out: number[] = [];
  for (const line of lines) {
    let n = 0;
    for (const c of [...line, { definition: true }]) {
      if (c.definition) { out.push(n); n = 0; } else n++;
    }
  }
  return out;
}

// Ours, same sizes, app settings (1 s of best-of-N selection).
const words = loadWords("fr-fr");
const dict = new DictionaryIndex(words);
const dictSet = new Set(words);
const vectors = loadVectors("fr-fr");
// The client lets a theme word go in as another form only above this similarity.
const related = relatedBy(vectors);
const themes = (process.env.THEMES ?? "animaux,cuisine,mer,musique,sport,jardin").split(",");
const seeds = Number(process.env.SEEDS ?? "2");
const sizesOnly = process.env.SIZES?.split(",");
const maxLen = process.env.MAXLEN ? Number(process.env.MAXLEN) : undefined;
const all: GridQuality[] = [];
for (const size of bySize.keys()) {
  if (sizesOnly && !sizesOnly.includes(size)) continue;
  const [cols, rows] = size.split("×").map(Number);
  const qs: GridQuality[] = [];
  let themeN = 0;
  let packMs = 0;
  let cleaned = 0;
  let totalMs = 0;
  let longestOurs = 0;
  const built: GridCell[][][] = [];
  for (const theme of themes) {
    // BLANK=1: no theme words, the shaper alone (magazine grids have no theme).
    // LONG_FIRST=n: the n longest words first, the rest by relevance — the
    // client packs the user's picks longest band first (~2 long ones).
    const sortPool = (ws: string[]) => {
      const n = Number(process.env.LONG_FIRST ?? 0);
      const long = [...ws].sort((a, b) => b.length - a.length).slice(0, n);
      return [...long, ...ws.filter((w) => !long.includes(w))];
    };
    const pool = process.env.BLANK ? [] : sortPool(themeWords(vectors, theme, dictSet, Math.max(rows, cols) - 1, Math.min(32, Math.max(12, Math.round((rows * cols) / 8)))));
    for (let s = 0; s < seeds; s++) {
      const res = themeConstruct(dict, rows, cols, pool, { rng: mulberry32(31 * s + 7), qualityMs: 1000, related, shape: { ...(maxLen ? { maxLen } : {}), ...(process.env.SHAPE ? JSON.parse(process.env.SHAPE, (_, v) => (v === "Infinity" ? Infinity : v)) : {}) }, pack: process.env.PACK ? JSON.parse(process.env.PACK, (_, v) => (v === "Infinity" ? Infinity : v)) : undefined, scoreWeights: process.env.SCORE ? JSON.parse(process.env.SCORE) : undefined, relaxWeights: process.env.RELAX ? JSON.parse(process.env.RELAX) : undefined, anchors: process.env.ANCHORS ? JSON.parse(process.env.ANCHORS) : undefined, cleanupMs: process.env.CLEANUP_MS ? Number(process.env.CLEANUP_MS) : undefined });
      packMs += res.stats.packMs;
      totalMs += res.stats.ms;
      cleaned += res.stats.cleaned ?? 0;
      if (!res.cells) continue;
      qs.push(gridQuality(res.cells));
      built.push(res.cells);
      themeN += res.placed.length;
      longestOurs = Math.max(longestOurs, ...gridLongest(res.cells));
    }
  }
  all.push(...qs);
  profiles.push(profile(`ours ${size}`, built));
  layouts.push([`ours ${size}`, built]);
  row(`ours  ${size}`, qs, `   solved ${qs.length}/${themes.length * seeds}, theme words ${(themeN / Math.max(1, qs.length)).toFixed(1)}, longest ${longestOurs}, packMs ${Math.round(packMs / (themes.length * seeds))}, ms ${Math.round(totalMs / (themes.length * seeds))}, cleaned ${(cleaned / Math.max(1, qs.length)).toFixed(1)}`);
}
row("ours  all", all);
for (const p of profiles) console.log(p);

const lkeys: [keyof GridLayout, string, number][] = [
  ["touchingShare", "touch%", 100],
  ["clarkEvans", "R", 1],
  ["blockCV", "blockCV", 1],
  ["largestOpenSquare", "openSq", 1],
  ["islands", "islands", 1],
  ["components", "comps", 1],
  ["cutWords", "cutW", 1],
  ["bridges", "bridges", 1],
  ["seamCrossings", "seamX", 1],
  ["seamShare", "seam%", 100],
  ["seamConductance", "seamφ", 1],
];
console.log(`\n${"layout".padEnd(16)} ${"n".padStart(3)} ` + lkeys.map(([, h]) => h.padStart(8)).join(" "));
for (const [label, gs] of layouts) {
  const ls = gs.map(gridLayout);
  const worst = Math.min(...ls.map((l) => l.seamConductance));
  console.log(
    `${label.padEnd(16)} ${String(ls.length).padStart(3)} ` +
      lkeys.map(([k, , sc]) => ((ls.reduce((a, l) => a + (l[k] as number), 0) / Math.max(1, ls.length)) * sc).toFixed(sc === 100 ? 0 : 2).padStart(8)).join(" ") +
      `   worst seamφ ${worst.toFixed(2)}`
  );
}
if (process.env.SHOW_SEAM) {
  for (const [label, gs] of [layouts[0], layouts[1]]) {
    const ls = gs.map(gridLayout);
    const k = ls.reduce((b, l, i) => (l.seamConductance < ls[b].seamConductance ? i : b), 0);
    const side = new Set(ls[k].seamCells);
    const g = gs[k];
    console.log(`\n${label}: weakest seam — ${ls[k].seamCrossings} crossings hold ${ls[k].seamWords} words (lowercase)`);
    console.log(g.map((r, y) => r.map((c, x) => (c.definition ? "■" : side.has(y * r.length + x) ? c.text.toLowerCase() : c.text)).join(" ")).join("\n"));
  }
}
