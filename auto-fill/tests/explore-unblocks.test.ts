/**
 * Phase 3 contract tests — the deep gate for the unblocking flow.
 *
 * Contract: `.agents/tmp/solver-completeness-spec.md` §"Phase 3 — deep gate for
 * the unblocking flow", with the vocabulary of `.agents/plans/unblocking.md`
 * (Edit / Solution / Proposal / Proof) and §3 of
 * `.agents/plans/solver-completeness.md` (the AC-3-clean fallback).
 *
 * What is being pinned here, and why:
 *
 * - A **Solution** is an Edit whose result has a search-*verified* complete
 *   fill. Any edit that only AC-3 likes is a Proposal at best; it must never
 *   carry a fill it does not have, and never be presented as a proof.
 * - `budget` is inconclusive: a search that was cut can never produce a
 *   Solution, so a node budget that cuts everything yields `[]`.
 * - An AC-3-clean grid has no `blockedCells` to seed from; the deep search's
 *   `deadSlots` witness (phase 1 amendment) is the only seed, marked
 *   `provenance: "search"`.
 * - Determinism: same inputs ⇒ same array *including order*. Ranking is
 *   **grid shape first** (`shapeOf` of the edited grid): fewest one-letter
 *   words, then fewest definition cells, then fewest 2–3-letter words; then
 *   fewest cells changed; then `quality` descending; then the edit key. It is a
 *   preference, not a filter — an edit that creates a one-letter word is still
 *   returned, it just loses.
 *
 * Deterministic only: node budgets and `shouldStop`. No wall clock, no
 * randomness, no real dictionary.
 */

import { describe, expect, it } from "vitest";
import {
  AC3Solver,
  DeepFiller,
  DictionaryIndex,
  Filler,
  exploreUnblocks,
  planUnblockEdits,
  proposeUnblocks,
  rankUnblockSolutions,
  shapeOf,
  verifyUnblockCandidate,
} from "../src/index";
import type {
  Edit,
  GridCell,
  Placement,
  UnblockProposal,
  UnblockSolution,
} from "../src/index";
import {
  buildSlots,
  cloneCells,
  gridAc3CleanButUnfillable,
  gridAc3Dead,
  gridCapTruncated,
  gridSolvable3x3,
  makeCells,
  setText,
  tinyDict,
} from "./helpers/grids";

// ─── Editing helpers (the test's own implementation of the Edit space) ───

/** Deep-copy `cells` and apply `edits` (the §"Edit space" of unblocking.md). */
function applyEdits(cells: GridCell[][], edits: Edit[]): GridCell[][] {
  const out = cloneCells(cells);
  for (const edit of edits) {
    switch (edit.type) {
      case "clear-slot":
        for (const { x, y } of edit.cells) out[y][x].text = "";
        break;
      case "set-definition":
        out[edit.cell.y][edit.cell.x].definition = true;
        out[edit.cell.y][edit.cell.x].text = "";
        break;
      case "clear-definition":
        out[edit.cell.y][edit.cell.x].definition = false;
        out[edit.cell.y][edit.cell.x].text = "";
        break;
      case "move-definition":
        out[edit.from.y][edit.from.x].definition = false;
        out[edit.from.y][edit.from.x].text = "";
        out[edit.to.y][edit.to.x].definition = true;
        out[edit.to.y][edit.to.x].text = "";
        break;
    }
  }
  return out;
}

/** Squares an edit "owns" — what the ranking counts as cells changed. */
function editSquares(edit: Edit): string[] {
  switch (edit.type) {
    case "clear-slot":
      return edit.cells.map(({ x, y }) => `${x},${y}`);
    case "set-definition":
    case "clear-definition":
      return [`${edit.cell.x},${edit.cell.y}`];
    case "move-definition":
      return [`${edit.from.x},${edit.from.y}`, `${edit.to.x},${edit.to.y}`];
  }
}

/**
 * Cells changed by an edit sequence, per `unblocking.md` §"Solutions and
 * ranking": `clear-slot` = the Slot's cells, `set`/`clear-definition` = 1,
 * `move-definition` = 2.
 */
function cellsChanged(edits: Edit[]): number {
  let n = 0;
  for (const edit of edits) {
    if (edit.type === "clear-slot") n += edit.cells.length;
    else if (edit.type === "move-definition") n += 2;
    else n += 1;
  }
  return n;
}

/**
 * Order-insensitive key of an edit sequence (phase 3 rule 4: dedupe by edit
 * key). Every primitive edit is canonicalised to `type:args`, then the
 * sequence's keys are sorted so the key describes the edited *set*.
 */
function editKey(edits: Edit[]): string {
  const parts = edits.map((edit) => {
    switch (edit.type) {
      case "clear-slot":
        return `clear-slot:${edit.slotId}:${edit.cells
          .map(({ x, y }) => `${x},${y}`)
          .sort()
          .join(";")}`;
      case "set-definition":
        return `set-definition:${edit.cell.x},${edit.cell.y}`;
      case "clear-definition":
        return `clear-definition:${edit.cell.x},${edit.cell.y}`;
      case "move-definition":
        return `move-definition:${edit.from.x},${edit.from.y}>${edit.to.x},${edit.to.y}`;
    }
  });
  return parts.sort().join("|");
}

/** Squares the AC-3 tier proposed as repairs of the original grid. */
function proposalSquares(proposals: UnblockProposal[]): Set<string> {
  const out = new Set<string>();
  for (const p of proposals) {
    if (p.type === "clear-word") {
      for (const { x, y } of p.cells) out.add(`${x},${y}`);
    } else {
      out.add(`${p.cell.x},${p.cell.y}`);
    }
  }
  return out;
}

/** Write `placements` into a copy of `cells`. */
function fillInto(cells: GridCell[][], placements: Placement[]): GridCell[][] {
  const out = cloneCells(cells);
  for (const p of placements) {
    p.cells.forEach(({ x, y }, i) => {
      out[y][x].text = p.word[i];
    });
  }
  return out;
}

/**
 * The evidence rule: `placements` must be a complete fill of the *edited*
 * grid, every slot must spell a dictionary word, and a fresh AC-3 pass must
 * agree the result is consistent. The search is re-run here so the assertion
 * never trusts the implementation's own verdict.
 */
function expectCompleteFill(
  words: string[],
  edited: GridCell[][],
  placements: Placement[]
): void {
  const filled = fillInto(edited, placements);
  const slots = buildSlots(filled);
  const dict = new Set(words);
  for (const slot of slots) {
    const word = slot.cells.map(({ x, y }) => filled[y][x].text).join("");
    expect(word).toHaveLength(slot.cells.length);
    expect(dict.has(word)).toBe(true);
  }
  const solver = new AC3Solver(new DictionaryIndex(words));
  solver.buildGraph(filled, slots);
  expect(solver.solve().hasDeadEnd).toBe(false);
}

/** A verified Solution: the edited grid really fills, with that evidence. */
function expectVerifiedSolution(
  words: string[],
  cells: GridCell[][],
  solution: UnblockSolution
): void {
  expect(solution.proof).toBe("solved");
  expect(solution.edits.length).toBeGreaterThanOrEqual(1);
  expect(solution.placements.length).toBeGreaterThanOrEqual(1);
  expect(typeof solution.quality).toBe("number");
  expect(Number.isFinite(solution.quality)).toBe(true);
  expect(Array.isArray(solution.removedBlocks)).toBe(true);
  for (const block of solution.removedBlocks) {
    expect(typeof block.x).toBe("number");
    expect(typeof block.y).toBe("number");
  }
  const edited = applyEdits(cells, solution.edits);
  const slots = buildSlots(edited);
  // The shape is part of the evidence: it must be the profile of the grid the
  // search ran on, never a stale one (see `shapeOf`).
  expect(solution.shape).toEqual(shapeOf(edited));
  // Re-run the complete search on the edited grid: it must find a fill.
  const check = new Filler(new DictionaryIndex(words)).fill(edited, slots, {
    maxCandidates: Infinity,
    maxNodes: Infinity,
  });
  expect(check.status).toBe("solved");
  expectCompleteFill(words, edited, solution.placements);
}

/**
 * The documented rank order as a pairwise walk: **grid shape first** —
 * `oneLetterWords`, then `definitions`, then `shortWords`, each ascending — then
 * cells changed ascending, then `quality` descending. The final edit-key
 * tiebreak is a total order and is pinned by the determinism tests instead of
 * re-derived here.
 */
function expectRankedOrder(solutions: UnblockSolution[]): void {
  const shapeTerms = (solution: UnblockSolution): number[] => [
    solution.shape.oneLetterWords,
    solution.shape.definitions,
    solution.shape.shortWords,
  ];
  for (let i = 1; i < solutions.length; i++) {
    const prev = solutions[i - 1];
    const cur = solutions[i];
    const prevShape = shapeTerms(prev);
    const curShape = shapeTerms(cur);

    let shapeDecided = false;
    for (let term = 0; term < prevShape.length; term++) {
      expect(curShape[term]).toBeGreaterThanOrEqual(prevShape[term]);
      if (curShape[term] !== prevShape[term]) {
        shapeDecided = true;
        break;
      }
    }
    if (shapeDecided) continue;

    // The shape ties: the edit size decides, then the theme quality.
    const prevCells = cellsChanged(prev.edits);
    const curCells = cellsChanged(cur.edits);
    expect(curCells).toBeGreaterThanOrEqual(prevCells);
    if (curCells === prevCells) {
      expect(prev.quality).toBeGreaterThanOrEqual(cur.quality);
    }
  }
}

// ─── Additional fixtures (built from the shared primitives) ─────────────

/**
 * The AC-3-clean-but-unfillable 3×3 with one stray `Z` at (0,0): AC-3 now
 * diagnoses a `pattern` block on row 0, and clearing that word restores the
 * original AC-3-clean-yet-unfillable grid. So the cheap tier *accepts* an edit
 * after which no fill exists — exactly the case where an AC-3 "yes" must not
 * become a claimed Solution.
 */
function gridUnfillableWithStrayLetter(): {
  cells: GridCell[][];
  slots: ReturnType<typeof buildSlots>;
  words: string[];
} {
  const base = gridAc3CleanButUnfillable();
  const cells = cloneCells(base.cells);
  setText(cells, 0, 0, "Z");
  return { cells, slots: buildSlots(cells), words: [...base.words] };
}

/**
 * Two independent length-4 rows (a definition row between them) against a
 * 3-letter dictionary. Each row is a `length` block on all four cells; fixing
 * one leaves the other dead, so **no single edit can solve this grid** and the
 * only Solutions are compound (two definition flips, one per row).
 */
function gridTwoDeadRows(): {
  cells: GridCell[][];
  slots: ReturnType<typeof buildSlots>;
  words: string[];
} {
  const cells = makeCells(3, 4, new Set(["0,1", "1,1", "2,1", "3,1"]));
  return { cells, slots: buildSlots(cells), words: tinyDict() };
}

/**
 * A 1×4 row already holding `CAT` in its first three cells, fourth cell empty.
 * The `length` block is on all four cells; flipping the empty cell to a
 * definition leaves the row as a *complete* length-3 `CAT`, so the verified
 * Solution legitimately carries **no placements** — the edit alone finished the
 * grid (the documented empty-evidence case of `UnblockSolution`).
 */
function gridOneCellShort(): {
  cells: GridCell[][];
  slots: ReturnType<typeof buildSlots>;
  words: string[];
} {
  const cells = makeCells(1, 4, new Set());
  setText(cells, 0, 0, "C");
  setText(cells, 1, 0, "A");
  setText(cells, 2, 0, "T");
  return { cells, slots: buildSlots(cells), words: tinyDict() };
}

/** `gridSolvable3x3` with its own verified fill written in (a complete grid). */
function filledSolvableGrid(): {
  cells: GridCell[][];
  slots: ReturnType<typeof buildSlots>;
  words: string[];
} {
  const base = gridSolvable3x3();
  const filled = new Filler(new DictionaryIndex(base.words)).fill(
    base.cells,
    base.slots,
    { maxCandidates: Infinity, maxNodes: Infinity }
  );
  expect(filled.status).toBe("solved");
  const cells = cloneCells(base.cells);
  if (filled.status === "solved") {
    for (const placement of filled.placements) {
      placement.cells.forEach(({ x, y }, i) => {
        cells[y][x].text = placement.word[i];
      });
    }
  }
  return { cells, slots: buildSlots(cells), words: base.words };
}

/**
 * White squares that belong to no Slot (length-1 runs) — the D4 rule: an edit
 * may not strand a square, because the solver would "fill" such a grid while a
 * single letter sits outside every word.
 */
function strandedSquares(cells: GridCell[][]): string[] {
  const covered = new Set<string>();
  for (const slot of buildSlots(cells)) {
    for (const { x, y } of slot.cells) covered.add(`${x},${y}`);
  }
  const out: string[] = [];
  for (let y = 0; y < cells.length; y++) {
    for (let x = 0; x < cells[y].length; x++) {
      if (cells[y][x].definition) continue;
      const key = `${x},${y}`;
      if (!covered.has(key)) out.push(key);
    }
  }
  return out;
}

/**
 * A 3×3 against the cap-truncated dictionary with row 1 typed `IC*`: AC-3
 * diagnoses a `pattern` block on that row, and exactly two verified Solutions
 * survive — `clear-slot(1)` (2 cells changed, the open grid's shape) and
 * `set-definition(1,1)` (1 cell changed, denser but it creates four
 * one-letter words). Shape-first ranking must put the *bigger* edit first.
 */
function gridCapTruncatedWithTypedRow(): {
  cells: GridCell[][];
  slots: ReturnType<typeof buildSlots>;
  words: string[];
} {
  const base = gridCapTruncated();
  const cells = cloneCells(base.cells);
  setText(cells, 0, 1, "I");
  setText(cells, 1, 1, "C");
  return { cells, slots: buildSlots(cells), words: [...base.words] };
}

/** A `rows × cols` grid whose only white square is `(x, y)`. */
function onlyWhite(rows: number, cols: number, x: number, y: number): GridCell[][] {
  const definitions = new Set<string>();
  for (let yy = 0; yy < rows; yy++) {
    for (let xx = 0; xx < cols; xx++) {
      if (xx !== x || yy !== y) definitions.add(`${xx},${yy}`);
    }
  }
  return makeCells(rows, cols, definitions);
}

// ─── Grid shape (the primary ranking term) ──────────────────────────────

describe("shapeOf: the structural profile", () => {
  it("counts slots, letters, definitions and 2–3-letter words", () => {
    // A fully open 2×2: four length-2 slots, no 1-runs, no definition.
    expect(shapeOf(makeCells(2, 2, new Set()))).toEqual({
      oneLetterWords: 0,
      definitions: 0,
      shortWords: 4,
      slots: 4,
      letters: 8,
    });
    // Flipping the centre of a 3×3 leaves four length-3 slots and four 1-runs
    // (the cells left over in the middle row and column).
    expect(shapeOf(makeCells(3, 3, new Set(["1,1"])))).toEqual({
      oneLetterWords: 4,
      definitions: 1,
      shortWords: 4,
      slots: 4,
      letters: 12,
    });
  });

  it("excludes only the inherent row-0 and column-0 one-letter words", () => {
    // The lone (0,0) square is a horizontal 1-run in row 0 *and* a vertical
    // 1-run in column 0, so both inherent exemptions apply.
    expect(shapeOf(makeCells(3, 3, new Set(["0,1", "1,0"]))).oneLetterWords).toBe(0);
    // The lone (2,2) square is a 1-run in row 2 only (column 2 is a length-3
    // slot), so it counts once.
    expect(shapeOf(makeCells(3, 3, new Set(["0,2", "1,2"]))).oneLetterWords).toBe(1);
  });

  it("applies the exemption per direction, not per square", () => {
    // A lone (0,0): inherent both ways → not counted at all.
    expect(shapeOf(onlyWhite(2, 2, 0, 0)).oneLetterWords).toBe(0);
    // A lone (1,1): isolated in both directions → two one-letter words.
    expect(shapeOf(onlyWhite(3, 3, 1, 1)).oneLetterWords).toBe(2);
    // A lone (0,1): its horizontal run is in row 1 (counted), its vertical run
    // is in column 0 (inherent) → exactly one.
    expect(shapeOf(onlyWhite(3, 3, 0, 1)).oneLetterWords).toBe(1);
    // A lone (1,0): the mirror — row 0 inherent, column 1 counted → one.
    expect(shapeOf(onlyWhite(3, 3, 1, 0)).oneLetterWords).toBe(1);
  });

  it("derives the shape from the cells alone (no dictionary, no fill)", () => {
    // Typed letters change neither the runs nor the counts.
    const typed = cloneCells(gridCapTruncatedWithTypedRow().cells);
    const blank = cloneCells(gridCapTruncated().cells);
    expect(shapeOf(typed)).toEqual(shapeOf(blank));
    expect(shapeOf(typed).slots).toBe(6);
    expect(shapeOf(typed).letters).toBe(18);
  });

  it("exempts row-0/column-0 one-runs unconditionally (the documented heuristic)", () => {
    // Pinning the documented rule as written: the exemption is positional, not
    // historical, so a 1-run an *edit* creates in row 0 is not counted either.
    // (The D4 stranded filter is the opposite — it compares against the input
    // grid. A caller wanting "only the inherent ones" would need that variant.)
    const cells = makeCells(3, 3, new Set(["1,0"]));
    const shape = shapeOf(cells);
    expect(shape.oneLetterWords).toBe(0); // (0,0) and (2,0) are row-0 1-runs
    expect(shape.slots).toBe(5); // rows 1–2 and columns 0–2
    expect(shape.definitions).toBe(1);
  });
});

// ─── The deep gate on AC-3-diagnosed grids ──────────────────────────────

describe("exploreUnblocks: AC-3 diagnosis → search-verified solutions", () => {
  it("turns a too-long word into verified Solutions with that fill as evidence", () => {
    const f = gridAc3Dead();
    const dict = new DictionaryIndex(f.words);
    const proposals = proposeUnblocks(dict, f.cells, f.slots);
    expect(proposals.length).toBeGreaterThan(0); // the AC-3 tier has something to seed

    const solutions = exploreUnblocks(dict, f.cells, f.slots);
    expect(solutions.length).toBeGreaterThan(0);

    const seeds = proposalSquares(proposals);
    for (const solution of solutions) {
      expectVerifiedSolution(f.words, f.cells, solution);
      // `maxEdits` defaults to 1: single primitive edits only.
      expect(solution.edits).toHaveLength(1);
      // Seeded by the diagnosis, never by a blind scan of the grid.
      for (const edit of solution.edits) {
        const owned = editSquares(edit);
        expect(owned.some((square) => seeds.has(square))).toBe(true);
      }
      // The AC-3 diagnosis did not come from the deep search here.
      expect(solution.provenance).toBe("ac3");
      // `quality` is `solutionQuality(...)`, i.e. 0 without a priority map…
      expect(solution.quality).toBe(0);
      // …and the evidence names exactly the blocking squares the edit cleared
      // (the four `length` squares of the too-long row).
      expect(
        solution.removedBlocks.map(({ x, y }) => `${x},${y}`).sort()
      ).toEqual(["0,0", "1,0", "2,0", "3,0"]);
    }

    // Sanity: the edit really is the length repair (either end of the row).
    for (const solution of solutions) {
      for (const edit of solution.edits) {
        for (const square of editSquares(edit)) {
          expect(["0,0", "3,0"]).toContain(square);
        }
      }
    }
  });

  it("does not fall back to the search witness when AC-3 has a diagnosis", () => {
    // The two-dead-rows grid *does* have blocking squares, so provenance must
    // be "ac3" (rule 2 is the no-blocked-cells fallback only).
    const f = gridTwoDeadRows();
    const dict = new DictionaryIndex(f.words);
    const solutions = exploreUnblocks(dict, f.cells, f.slots, { maxEdits: 2 });
    expect(solutions.length).toBeGreaterThan(0);
    for (const solution of solutions) {
      expect(solution.provenance).toBe("ac3");
    }
  });

  it("scores quality from the priority map when one is given", () => {
    const f = gridAc3Dead();
    const dict = new DictionaryIndex(f.words);
    const priority = new Map(f.words.map((word) => [word, 1]));
    const solutions = exploreUnblocks(dict, f.cells, f.slots, { priority });
    expect(solutions.length).toBeGreaterThan(0);
    for (const solution of solutions) {
      expect(solution.quality).toBeGreaterThan(0);
    }
  });
});

// ─── The AC-3-clean fallback (plan §3 / spec rule 2) ────────────────────

describe("exploreUnblocks: AC-3-clean-but-unfillable seeding", () => {
  it('seeds usable edits from the deep search witness (provenance "search")', () => {
    const f = gridAc3CleanButUnfillable();
    const dict = new DictionaryIndex(f.words);

    // Pre-condition: nothing for the cheap tier to seed an edit from.
    const solver = new AC3Solver(dict);
    solver.buildGraph(f.cells, f.slots);
    const diagnosis = solver.solve();
    expect(diagnosis.hasDeadEnd).toBe(false);
    expect(diagnosis.blockedCells).toEqual([]);

    // The deep search's witness is the only seed available (phase 1 amendment:
    // the slots whose Domain emptied inside a pruned `setWord`, first
    // occurrence order).
    const deep = new DeepFiller(dict).search(f.cells, f.slots, { tiers: [Infinity] });
    expect(deep.status).toBe("unsolved");
    expect(deep.reason).toBe("exhausted");
    expect(deep.deadSlots.length).toBeGreaterThan(0);
    const witnessSlots = new Set(deep.deadSlots);
    // Every square of every witness slot: the only places an edit may target.
    const witnessSquares = new Set<string>();
    for (const id of deep.deadSlots) {
      for (const { x, y } of f.slots[id].cells) witnessSquares.add(`${x},${y}`);
    }

    const solutions = exploreUnblocks(dict, f.cells, f.slots);

    // The fallback exists so the search-verified tier does not "silently skip
    // exactly the case it exists for". This fixture *is* seedable — flipping
    // the centre cell to a definition breaks the cyclic contradiction and the
    // remaining four slots fill — so an empty answer would mean the fallback
    // is not doing its job. (The acceptable empty case is a grid where no
    // primitive edit is seedable at all; that is not this one.)
    expect(solutions.length).toBeGreaterThan(0);

    for (const solution of solutions) {
      expect(solution.provenance).toBe("search");
      expectVerifiedSolution(f.words, f.cells, solution);
      // An AC-3-clean diagnosis has no blocking square, so nothing is claimed
      // as removed; the evidence is the verified fill itself.
      expect(solution.removedBlocks).toEqual([]);
      // Every edit must be seeded from the witness, not invented.
      for (const edit of solution.edits) {
        const squares = editSquares(edit);
        const seededFromWitness =
          edit.type === "clear-slot"
            ? witnessSlots.has(edit.slotId)
            : squares.some((square) => witnessSquares.has(square));
        expect(seededFromWitness).toBe(true);
      }
    }
  });
});

// ─── The AC-3 tier is not a proof ───────────────────────────────────────

describe("exploreUnblocks: verify \"ac3\" is a cheap gate, never a proof", () => {
  it("drops an AC-3-accepted edit that no fill backs (no false proof)", () => {
    const f = gridUnfillableWithStrayLetter();
    const dict = new DictionaryIndex(f.words);

    // Pre-conditions: AC-3 diagnoses a pattern block, and clearing that word
    // leaves a grid with no complete fill at all.
    const solver = new AC3Solver(dict);
    solver.buildGraph(f.cells, f.slots);
    const diagnosis = solver.solve();
    expect(diagnosis.hasDeadEnd).toBe(true);
    expect(diagnosis.blockedCells.length).toBeGreaterThan(0);

    const cleared = cloneCells(f.cells);
    for (const { x, y } of f.slots[0].cells) cleared[y][x].text = "";
    const afterFill = new Filler(dict).fill(cleared, buildSlots(cleared), {
      maxCandidates: Infinity,
      maxNodes: Infinity,
    });
    expect(afterFill.status).toBe("unsolved");

    const solutions = exploreUnblocks(dict, f.cells, f.slots, { verify: "ac3" });
    // The AC-3 gate *does* accept the clear-slot edit (it strictly reduces the
    // blocking squares), but the bounded fill attempt that backs the cheap
    // tier finds nothing, so nothing may be reported: an entry here would be a
    // `proof: "solved"` with no fill behind it — a false proof on an
    // unfillable grid. The accepted edit is silently dropped instead.
    expect(solutions).toEqual([]);
  });

  it("returns nothing for a clean grid it cannot diagnose (search tier owns the proof)", () => {
    const f = gridAc3CleanButUnfillable();
    const dict = new DictionaryIndex(f.words);
    // AC-3 sees no blocking square, so the AC-3 tier has no edit to seed and
    // no cheap fill to report: the deep tier is where this grid is decided.
    expect(exploreUnblocks(dict, f.cells, f.slots, { verify: "ac3" })).toEqual([]);
  });
});

// ─── Budget honesty ─────────────────────────────────────────────────────

describe("exploreUnblocks: a budget cut is never a Solution", () => {
  it("verifies nothing when the per-edit node budget cannot spend a single node", () => {
    const f = gridAc3Dead();
    const dict = new DictionaryIndex(f.words);

    // Control: with the default budget the same grid yields verified Solutions.
    const solutions = exploreUnblocks(dict, f.cells, f.slots);
    expect(solutions.length).toBeGreaterThan(0);
    // Non-vacuous: the winning repair costs a real placement commit, so the
    // zero budget changes the answer instead of capping an unreachable search.
    const edited = applyEdits(f.cells, solutions[0].edits);
    const fill = new Filler(dict).fill(edited, buildSlots(edited), {
      maxCandidates: Infinity,
      maxNodes: Infinity,
    });
    expect(fill.nodes).toBeGreaterThan(0);

    // A zero node budget cuts every verification before its first commit, so
    // the answer is "don't know" — and nothing may be emitted as solved.
    const cut = exploreUnblocks(dict, f.cells, f.slots, { maxNodesPerEdit: 0 });
    expect(cut).toEqual([]);
  });

  it("emits nothing for a zero budget even when one edit alone completes the grid", () => {
    // D2: a zero budget is "don't search", not "search for free". Before the
    // repair a *complete* grid was reported `solved` at 0 nodes, so this case
    // leaked a Solution through the cut.
    const f = gridOneCellShort();
    const dict = new DictionaryIndex(f.words);
    expect(exploreUnblocks(dict, f.cells, f.slots)).toHaveLength(1);
    expect(
      exploreUnblocks(dict, f.cells, f.slots, { maxNodesPerEdit: 0 })
    ).toEqual([]);
  });

  it("reports a complete grid as a budget cut, not a free solve (D2)", () => {
    const f = filledSolvableGrid();
    const dict = new DictionaryIndex(f.words);

    // Without a budget the grid already fills: solved, no placement needed.
    const free = new DeepFiller(dict).search(f.cells, f.slots, { tiers: [Infinity] });
    expect(free.status).toBe("solved");
    expect(free.nodes).toBe(0);

    // With a zero budget nothing was searched, so nothing is concluded.
    const cut = new DeepFiller(dict).search(f.cells, f.slots, {
      tiers: [Infinity],
      maxNodes: 0,
    });
    expect(cut.status).toBe("unsolved");
    expect(cut.reason).toBe("budget");
    expect(cut.proof).toBeNull();
    expect(cut.nodes).toBe(0);
  });

  it("still reads a root dead-end off the free root probe under a zero budget", () => {
    // The root probe costs no node: it is a verdict on the propagated Domains,
    // so D2's "zero budget proves nothing" must not swallow it.
    const f = gridAc3Dead();
    const dict = new DictionaryIndex(f.words);
    const cut = new DeepFiller(dict).search(f.cells, f.slots, {
      tiers: [Infinity],
      maxNodes: 0,
    });
    expect(cut.status).toBe("unsolved");
    expect(cut.reason).toBe("dead-end");
    expect(cut.proof).toBeNull(); // a dead-end is never a completeness proof
    expect(cut.nodes).toBe(0);
  });

  it("verifies nothing when the search is stopped externally", () => {
    const f = gridAc3Dead();
    const dict = new DictionaryIndex(f.words);
    expect(
      exploreUnblocks(dict, f.cells, f.slots, { shouldStop: () => true })
    ).toEqual([]);
  });

  it("verifies nothing when the whole-exploration budget is already spent", () => {
    // A zero budget is a deterministic cut by construction (`>=` against the
    // deadline), unlike a positive one — this is the only clock-based assertion
    // in this file, and it does not depend on how long anything took.
    const f = gridAc3Dead();
    const dict = new DictionaryIndex(f.words);
    expect(
      exploreUnblocks(dict, f.cells, f.slots, { timeBudgetMs: 0 })
    ).toEqual([]);
  });

  it("never reports a Solution on the unfillable grid when the budget is cut", () => {
    const f = gridAc3CleanButUnfillable();
    const dict = new DictionaryIndex(f.words);
    const cut = exploreUnblocks(dict, f.cells, f.slots, { maxNodesPerEdit: 0 });
    expect(cut).toEqual([]);
  });
});

// ─── Empty evidence (D3) and the stranded-cell filter (D4) ──────────────

describe("exploreUnblocks: evidence and the stranded-cell filter", () => {
  it("reports a Solution with no placements when the edit alone completes the grid (D3)", () => {
    // A 1×4 row already holding "CAT": flipping the empty cell to a definition
    // leaves a complete crossword, so there is nothing left to place.
    const f = gridOneCellShort();
    const dict = new DictionaryIndex(f.words);
    const solutions = exploreUnblocks(dict, f.cells, f.slots);
    expect(solutions).toHaveLength(1);

    const [solution] = solutions;
    expect(solution.edits).toEqual([
      { type: "set-definition", cell: { x: 3, y: 0 } },
    ]);
    // `[]` is the documented, legitimate evidence here: the fill the caller
    // sees is the edited grid itself.
    expect(solution.placements).toEqual([]);
    expect(solution.proof).toBe("solved");
    expect(solution.provenance).toBe("ac3");

    // …and that edited grid really is a completed crossword.
    const edited = applyEdits(f.cells, solution.edits);
    const slots = buildSlots(edited);
    expect(slots).toHaveLength(1);
    expect(slots[0].cells.map(({ x, y }) => edited[y][x].text).join("")).toBe("CAT");
    expect(f.words).toContain("CAT");
    expect(strandedSquares(edited)).toEqual([]);
  });

  it("drops the interior flips that would strand a white square (D4)", () => {
    const f = gridAc3Dead();
    const dict = new DictionaryIndex(f.words);

    // End flips shorten the row to a valid length-3 run. An interior flip cuts
    // it into a 1-cell orphan plus an invalid run, and the orphan belongs to no
    // Slot — a "fillable" grid the user could not publish, so it is dropped.
    const candidates = planUnblockEdits(dict, f.cells, f.slots);
    expect(candidates.map((candidate) => editKey(candidate.edits)).sort()).toEqual([
      "set-definition:0,0",
      "set-definition:3,0",
    ]);
    for (const candidate of candidates) {
      expect(strandedSquares(applyEdits(f.cells, candidate.edits))).toEqual([]);
    }

    // The same two edits survive to the Solutions, so a regression in the
    // filter shows up as new keys, not just as a count.
    expect(
      exploreUnblocks(dict, f.cells, f.slots).map((solution) =>
        editKey(solution.edits)
      ).sort()
    ).toEqual(["set-definition:0,0", "set-definition:3,0"]);
  });

  it("keeps the search-seeded centre flip, which strands nothing (D4)", () => {
    const f = gridAc3CleanButUnfillable();
    const dict = new DictionaryIndex(f.words);
    const candidates = planUnblockEdits(dict, f.cells, f.slots);
    expect(candidates.map((candidate) => editKey(candidate.edits))).toEqual([
      "set-definition:1,1",
    ]);

    const solutions = exploreUnblocks(dict, f.cells, f.slots);
    expect(solutions).toHaveLength(1);
    expect(editKey(solutions[0].edits)).toBe("set-definition:1,1");
    // After the flip every white square still belongs to one of the four
    // remaining Slots, so the filter must not swallow the fallback solution.
    const edited = applyEdits(f.cells, solutions[0].edits);
    expect(strandedSquares(edited)).toEqual([]);
    expectVerifiedSolution(f.words, f.cells, solutions[0]);
  });
});

// ─── Determinism and ranking ────────────────────────────────────────────

describe("exploreUnblocks: determinism and ranking", () => {
  it("returns the identical array (order included) on two identical calls", () => {
    const f = gridAc3Dead();
    const dict = new DictionaryIndex(f.words);
    const a = exploreUnblocks(dict, f.cells, f.slots);
    const b = exploreUnblocks(dict, f.cells, f.slots);
    expect(b).toEqual(a);
    expect(a.length).toBeGreaterThan(0);
  });

  it("ranks by grid shape first, then the size of the edit, then quality", () => {
    // Three fixtures with different shape profiles: the walkers below check the
    // whole documented order, not only the cells-changed tail.
    const cases = [
      { cells: gridAc3Dead(), options: {} },
      { cells: gridTwoDeadRows(), options: { maxEdits: 2 } },
      { cells: gridCapTruncatedWithTypedRow(), options: {} },
    ];
    for (const { cells, options } of cases) {
      const dict = new DictionaryIndex(cells.words);
      const solutions = exploreUnblocks(dict, cells.cells, cells.slots, options);
      expect(solutions.length).toBeGreaterThan(0);
      expectRankedOrder(solutions);
      // Order-independent: the same solutions handed over reversed rank
      // identically (the comparator is total and clock-free).
      expect(rankUnblockSolutions([...solutions].reverse())).toEqual(solutions);
    }
  });

  it("prefers the untouched grid over a denser one that creates one-letter words", () => {
    // The measured regression case: shape beats edit size. `set-definition(1,1)`
    // is the *smaller* edit (1 cell vs 2) and makes the grid denser (1
    // definition, 4 slots), but it leaves four one-letter words in the middle
    // row/column. `clear-slot(1)` restores the open 3×3 (6 slots, 18 letters,
    // no one-letter word) and must rank first.
    const f = gridCapTruncatedWithTypedRow();
    const dict = new DictionaryIndex(f.words);
    const solutions = exploreUnblocks(dict, f.cells, f.slots);
    expect(solutions).toHaveLength(2);

    const [first, second] = solutions;
    expect(first.edits).toEqual([
      {
        type: "clear-slot",
        slotId: 1,
        cells: [
          { x: 0, y: 1 },
          { x: 1, y: 1 },
        ],
      },
    ]);
    expect(first.shape).toEqual({
      oneLetterWords: 0,
      definitions: 0,
      shortWords: 6,
      slots: 6,
      letters: 18,
    });
    expect(cellsChanged(first.edits)).toBe(2);

    expect(second.edits).toEqual([
      { type: "set-definition", cell: { x: 1, y: 1 } },
    ]);
    expect(second.shape).toEqual({
      oneLetterWords: 4,
      definitions: 1,
      shortWords: 4,
      slots: 4,
      letters: 12,
    });
    expect(cellsChanged(second.edits)).toBe(1); // the smaller edit loses

    // Ranking, not filtering: the shape-penalised solution is still returned.
    expect(solutions).toHaveLength(2);
    expectRankedOrder(solutions);
    expect(rankUnblockSolutions([...solutions].reverse())).toEqual(solutions);
  });

  it("carries the shape of the edited grid on every Solution", () => {
    const cases = [
      { cells: gridAc3Dead(), options: {} },
      { cells: gridCapTruncatedWithTypedRow(), options: {} },
      { cells: gridAc3CleanButUnfillable(), options: {} },
      { cells: gridTwoDeadRows(), options: { maxEdits: 2 } },
    ];
    let checked = 0;
    for (const { cells, options } of cases) {
      const dict = new DictionaryIndex(cells.words);
      for (const solution of exploreUnblocks(dict, cells.cells, cells.slots, options)) {
        // Recompute from a copy with the edits applied: the carried shape must
        // be exactly the profile of the grid the search verified.
        expect(solution.shape).toEqual(shapeOf(applyEdits(cells.cells, solution.edits)));
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("streams every returned Solution through onSolution", () => {
    const f = gridAc3Dead();
    const dict = new DictionaryIndex(f.words);
    const streamed: UnblockSolution[] = [];
    const returned = exploreUnblocks(dict, f.cells, f.slots, {
      onSolution: (solution) => streamed.push(solution),
    });
    expect(returned.length).toBeGreaterThan(0);
    // `onSolution` streams in discovery order while the returned array is
    // ranked, so compare the multiset (same solutions, not necessarily the
    // same sequence) by edit key.
    const byKey = (a: UnblockSolution, b: UnblockSolution) =>
      editKey(a.edits) < editKey(b.edits) ? -1 : 1;
    expect([...streamed].sort(byKey)).toEqual([...returned].sort(byKey));
  });

  it("never returns the same edit key twice", () => {
    const f = gridTwoDeadRows();
    const dict = new DictionaryIndex(f.words);
    const solutions = exploreUnblocks(dict, f.cells, f.slots, { maxEdits: 2 });
    expect(solutions.length).toBeGreaterThan(0);
    const keys = solutions.map((solution) => editKey(solution.edits));
    expect(new Set(keys).size).toBe(keys.length);
  });
});

// ─── Compound edits (maxEdits > 1) ──────────────────────────────────────

describe("exploreUnblocks: compound edits", () => {
  it("composes two edits when no single edit can solve the grid", () => {
    const f = gridTwoDeadRows();
    const dict = new DictionaryIndex(f.words);

    // No single edit is a Solution here: each row must be repaired separately
    // (verified below by the maxEdits: 1 control).
    const singles = exploreUnblocks(dict, f.cells, f.slots, { maxEdits: 1 });
    expect(singles).toEqual([]);

    const solutions = exploreUnblocks(dict, f.cells, f.slots, { maxEdits: 2 });
    expect(solutions.length).toBeGreaterThan(0);

    let compounds = 0;
    for (const solution of solutions) {
      expectVerifiedSolution(f.words, f.cells, solution);
      expect(solution.edits.length).toBeLessThanOrEqual(2);
      if (solution.edits.length === 2) {
        compounds++;
        // Rule 5: a compound may not repeat a primitive edit/square.
        const squares = solution.edits.flatMap(editSquares);
        expect(new Set(squares).size).toBe(squares.length);
        const primitives = solution.edits.map((edit) => editKey([edit]));
        expect(new Set(primitives).size).toBe(primitives.length);
      }
    }
    expect(compounds).toBeGreaterThan(0);
    // Both rows really were repaired: exactly two definition flips, one per row.
    const compound = solutions.find((solution) => solution.edits.length === 2);
    expect(compound).toBeDefined();
    if (compound) {
      const rows = compound.edits.map((edit) => {
        const [square] = editSquares(edit);
        return Number(square.split(",")[1]);
      });
      expect(new Set(rows)).toEqual(new Set([0, 2]));
    }
  });

  it("refuses to invent a compound when the budget cannot verify it", () => {
    const f = gridTwoDeadRows();
    const dict = new DictionaryIndex(f.words);
    const cut = exploreUnblocks(dict, f.cells, f.slots, {
      maxEdits: 2,
      maxNodesPerEdit: 0,
    });
    expect(cut).toEqual([]);
  });

  it("is deterministic for compound exploration too", () => {
    const f = gridTwoDeadRows();
    const dict = new DictionaryIndex(f.words);
    const a = exploreUnblocks(dict, f.cells, f.slots, { maxEdits: 2 });
    const b = exploreUnblocks(dict, f.cells, f.slots, { maxEdits: 2 });
    expect(b).toEqual(a);
  });

  it("keeps a narrow beam inside the wider beam's solution set", () => {
    const f = gridTwoDeadRows();
    const dict = new DictionaryIndex(f.words);
    const wide = exploreUnblocks(dict, f.cells, f.slots, { maxEdits: 2, beamWidth: 8 });
    const narrow = exploreUnblocks(dict, f.cells, f.slots, { maxEdits: 2, beamWidth: 1 });
    expect(wide.length).toBeGreaterThan(0);
    expect(narrow.length).toBeGreaterThan(0);
    // A beam is a cap on composed parents, so it can only lose candidates.
    expect(narrow.length).toBeLessThanOrEqual(wide.length);
    const wideKeys = new Set(wide.map((solution) => editKey(solution.edits)));
    for (const solution of narrow) {
      expect(wideKeys.has(editKey(solution.edits))).toBe(true);
      expectVerifiedSolution(f.words, f.cells, solution);
    }
  });
});

// ─── Pool sharding (phase 5 correctness at pool size 1) ─────────────────

/**
 * The sharded path: plan once on the main thread, verify each candidate
 * independently (that is one deep search per candidate, exactly what a worker
 * runs), then merge with the ranker. For level-1 exploration this must be
 * byte-identical to the sequential `exploreUnblocks` — that is the
 * "pool-disabled path still correct" guarantee.
 */
function planVerifyRank(
  dict: DictionaryIndex,
  cells: GridCell[][],
  slots: ReturnType<typeof buildSlots>
): UnblockSolution[] {
  const candidates = planUnblockEdits(dict, cells, slots);
  const verified: UnblockSolution[] = [];
  for (const candidate of candidates) {
    const solution = verifyUnblockCandidate(dict, cells, slots, candidate);
    if (solution) verified.push(solution);
  }
  return rankUnblockSolutions(verified);
}

describe("exploreUnblocks: plan → verify → rank equals the sequential run", () => {
  it("reproduces exploreUnblocks on an AC-3-diagnosed grid", () => {
    const f = gridAc3Dead();
    const dict = new DictionaryIndex(f.words);
    const sequential = exploreUnblocks(dict, f.cells, f.slots);
    expect(sequential.length).toBeGreaterThan(0);

    const candidates = planUnblockEdits(dict, f.cells, f.slots);
    expect(candidates.length).toBeGreaterThan(0);
    // A candidate is plain JSON and unverified: it carries no placements.
    for (const candidate of candidates) {
      expect(candidate.edits.length).toBeGreaterThanOrEqual(1);
      expect(["ac3", "search"]).toContain(candidate.provenance);
    }

    expect(planVerifyRank(dict, f.cells, f.slots)).toEqual(sequential);
  });

  it("reproduces exploreUnblocks on the AC-3-clean-but-unfillable grid", () => {
    const f = gridAc3CleanButUnfillable();
    const dict = new DictionaryIndex(f.words);
    const sequential = exploreUnblocks(dict, f.cells, f.slots);
    expect(sequential.length).toBeGreaterThan(0);
    expect(sequential.every((solution) => solution.provenance === "search")).toBe(
      true
    );

    expect(planVerifyRank(dict, f.cells, f.slots)).toEqual(sequential);
  });

  it("ranks the same array whatever order the solutions came back in", () => {
    const f = gridTwoDeadRows();
    const dict = new DictionaryIndex(f.words);
    const sequential = exploreUnblocks(dict, f.cells, f.slots, { maxEdits: 2 });
    expect(sequential.length).toBeGreaterThan(2);

    // Worker completion order is arbitrary: feed the ranker a reversed list and
    // a rotated one, with no randomness anywhere.
    const reversed = sequential.slice().reverse();
    const rotated = [...sequential.slice(2), ...sequential.slice(0, 2)];
    expect(rankUnblockSolutions(reversed)).toEqual(sequential);
    expect(rankUnblockSolutions(rotated)).toEqual(sequential);
    // Ranking is a pure function of its input…
    const given = sequential.slice();
    expect(rankUnblockSolutions(given)).toEqual(sequential);
    // …including not mutating the array it was handed.
    expect(given).toEqual(sequential);
  });

  it("collapses a duplicate edit set when ranking", () => {
    const f = gridAc3Dead();
    const dict = new DictionaryIndex(f.words);
    const solutions = exploreUnblocks(dict, f.cells, f.slots);
    expect(solutions.length).toBeGreaterThan(0);
    const first = solutions[0];
    expect(rankUnblockSolutions([first, first, ...solutions.slice(1)])).toEqual(
      solutions
    );
  });

  it("verifies a single candidate to null on a budget cut (no false solution)", () => {
    const f = gridAc3Dead();
    const dict = new DictionaryIndex(f.words);
    const [candidate] = planUnblockEdits(dict, f.cells, f.slots);
    expect(candidate).toBeDefined();
    // On its own with the default budget this candidate is a Solution…
    expect(
      verifyUnblockCandidate(dict, f.cells, f.slots, candidate)
    ).not.toBeNull();
    // …and a zero node budget makes it inconclusive, never solved.
    expect(
      verifyUnblockCandidate(dict, f.cells, f.slots, candidate, {
        maxNodesPerEdit: 0,
      })
    ).toBeNull();
  });
});
