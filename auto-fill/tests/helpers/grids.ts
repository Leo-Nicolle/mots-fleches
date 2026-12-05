/**
 * Deterministic crossword fixtures for the solver-completeness work.
 *
 * Plan: `.agents/plans/solver-completeness.md` (phases 1–2; the fixture base
 * for phases 3 and 5–6 as well).
 * Contract: `.agents/tmp/solver-completeness-spec.md`.
 *
 * Design rules for this module:
 *
 * - **No vitest imports** — reusable by tests and benches alike.
 * - **No randomness, no `Date.now()`, no I/O.** Every factory is a pure
 *   function of its literal data, so the same call always yields the same
 *   grid, the same words and the same search.
 * - **Fresh objects on every call.** Tests mutate cells (`setText`,
 *   `applyWord`) and reuse fixtures, so call a factory again rather than
 *   sharing its return value between tests.
 * - Only public `auto-fill` types are imported, and only type imports, so this
 *   file never drags runtime code into a bench.
 *
 * Every factory documents **what it is for** plus the facts that were
 * *measured* on this repo's `AC3Solver` + `Filler` when the fixture was
 * created (domain sizes, node counts, verdicts). If the solver is later
 * changed and those numbers move, the numbers in the comments are stale, not
 * the fixture — the honest fix is to re-measure, not to fudge the assertion.
 *
 * The word lists are real French 3-letter words taken from
 * `client/public/fr-fr.zip` (diacritics stripped, as the rest of the repo
 * does), filtered down to small explicit lists so every fixture stays
 * hand-checkable without loading the 460k-word dictionary.
 */

import type { GridCell } from "../../src/ac3-solver";
import type { RawSlot } from "../../src/filler";

// ─── Types ──────────────────────────────────────────────────────────────

/**
 * One ready-to-use fixture: a grid, the slots derived from it, and the exact
 * dictionary the fixture is tuned for.
 *
 * Build the solver as `new DictionaryIndex(fixture.words)` and pass
 * `fixture.cells` / `fixture.slots` straight to `Filler.fill` /
 * `AC3Solver.buildGraph`.
 */
export interface GridFixture {
  /** Stable short id, handy as a test-name suffix. */
  name: string;
  /** `cells[y][x]`; a fresh copy on every factory call. */
  cells: GridCell[][];
  /** H/V word slots derived from `cells` (runs longer than one cell). */
  slots: RawSlot[];
  /** Explicit dictionary word list the fixture was tuned against. */
  words: string[];
}

// ─── Primitives ─────────────────────────────────────────────────────────

/**
 * Build a `rows × cols` cell matrix. A cell is a definition (blocking,
 * never fillable, and it breaks every run it touches) when its `"x,y"` key is
 * in `definitions`; every cell starts with empty text.
 */
export function makeCells(
  rows: number,
  cols: number,
  definitions: Set<string>
): GridCell[][] {
  return Array.from({ length: rows }, (_, y) =>
    Array.from({ length: cols }, (_, x) => ({
      x,
      y,
      definition: definitions.has(`${x},${y}`),
      text: "",
    }))
  );
}

/**
 * Derive horizontal then vertical word slots from the grid itself: a slot is a
 * maximal run of non-definition cells longer than one cell. Same convention as
 * `buildSlots` in the existing test files (and what the client's grid model
 * produces), so a fixture needs no hand-written slot list.
 *
 * Order is deterministic: all horizontal slots top-to-bottom, then all
 * vertical slots left-to-right. Slot ids are therefore positional — do not
 * assume a specific id means a specific word without reading the grid.
 */
export function buildSlots(cells: GridCell[][]): RawSlot[] {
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

/** Write one letter into a cell, in place. Ignores definition cells. */
export function setText(
  cells: GridCell[][],
  x: number,
  y: number,
  letter: string
): GridCell[][] {
  if (cells[y][x].definition) {
    throw new Error(`setText: (${x},${y}) is a definition cell`);
  }
  cells[y][x].text = letter;
  return cells;
}

/**
 * Place `word` into `slot`'s cells, in place (the caller keeps ownership of
 * the constraints — this only writes letters, it does not check anything).
 * Throws when the word does not fit the slot, so a mistyped fixture fails
 * loudly instead of silently producing a different grid.
 */
export function applyWord(
  cells: GridCell[][],
  slot: RawSlot,
  word: string
): GridCell[][] {
  if (word.length !== slot.cells.length) {
    throw new Error(
      `applyWord: "${word}" is ${word.length} letters, slot needs ${slot.cells.length}`
    );
  }
  slot.cells.forEach(({ x, y }, i) => {
    setText(cells, x, y, word[i]);
  });
  return cells;
}

/** Deep-copy a cell matrix (tests mutate their copy, fixtures stay pristine). */
export function cloneCells(cells: GridCell[][]): GridCell[][] {
  return cells.map((row) => row.map((cell) => ({ ...cell })));
}

/**
 * The 20-word 3-letter dictionary used across the existing `auto-fill` tests
 * (`tests/filler.test.ts`). Returned as a fresh array.
 */
export function tinyDict(): string[] {
  return [
    "DOG", "CAT", "RAT", "BAT", "POT", "NOT", "LOT", "MAN", "PAN", "FAN",
    "SON", "SUN", "RUN", "BUG", "MUD", "BED", "RED", "TEN", "PEN", "HEN",
  ];
}

// ─── Fixture word lists ─────────────────────────────────────────────────

/**
 * Eight 3-letter French words with a deliberately *cyclic* crossing
 * structure: rows/columns can only be `LES`/`SAL` or `AGA`/`ERE`, and the two
 * combinations that survive AC-3 dead-end in a second-order (cyclic) way that
 * arc consistency cannot see. See {@link gridAc3CleanButUnfillable}.
 */
const UNFILLABLE_WORDS = ["AGA", "CHU", "COL", "ERE", "LES", "NAC", "SAL", "TOS"];

/**
 * Fifteen 3-letter French words whose AC-3 domains each hold exactly three
 * candidates, so a per-slot candidate cap of 1 or 2 provably cannot reach the
 * (unique) fill. See {@link gridCapTruncated}.
 */
const CAP_WORDS = [
  "ACO", "CIS", "DIA", "FAR", "FOI", "LAC", "LIN", "MES", "ODE", "OFF",
  "OKA", "OTA", "PLA", "SEP", "TIP",
];

// ─── Fixtures ───────────────────────────────────────────────────────────

/**
 * **Purpose: the "a fill exists" floor.** A 3×3 block whose four corners are
 * definition cells, leaving exactly two length-3 slots — row 1 and column 1 —
 * crossing once at (1,1). With {@link tinyDict} this grid is comfortably
 * fillable, so it is the control case every incompleteness claim is compared
 * against ("the solver can obviously solve *something*").
 *
 * Measured on this repo's solver: AC-3 keeps both domains at all 20 words
 * (`blockedCells === []`, `hasDeadEnd === false`); `Filler.fill` with
 * `{ maxCandidates: Infinity, maxNodes: Infinity }` returns
 * `status: "solved"` after `nodes === 2` placements (the exact words depend on
 * `suggest`'s ordering — assert that the placement is *a* dictionary word with
 * a matching crossing letter, not a specific word).
 *
 * Note: the *fully open* 3×3 with the same dictionary is **not** fillable
 * (AC-3 kills it with a clash at (2,1)), which is why this fixture keeps the
 * definition corners — it is the same layout `tests/filler.test.ts` uses.
 */
export function gridSolvable3x3(): GridFixture {
  const cells = makeCells(3, 3, new Set(["0,0", "2,0", "0,2", "2,2"]));
  return { name: "solvable-3x3", cells, slots: buildSlots(cells), words: tinyDict() };
}

/**
 * **Purpose: the root `dead-end` verdict.** A single 1×4 row against a
 * dictionary that only has 3-letter words, so the one slot can never be
 * filled: the root state is inconsistent before any branching.
 *
 * Measured: AC-3 `hasDeadEnd === true`, `deadSlots === [0]`, and
 * `blockedCells` is the four cells of the row with `reason: "length"`.
 * `Filler.fill` returns `status: "unsolved"`, `reason: "dead-end"`,
 * `nodes === 0` — a *verdict* (the plan's honesty rule: the grid cannot be
 * filled as-is), not a truncated search.
 */
export function gridAc3Dead(): GridFixture {
  const cells = makeCells(1, 4, new Set());
  return { name: "ac3-dead", cells, slots: buildSlots(cells), words: tinyDict() };
}

/**
 * **Purpose: THE key fixture — AC-3 finds nothing wrong, yet no fill exists.**
 *
 * A fully open 3×3 grid (six length-3 slots: three rows, three columns, each
 * slot crossing the three perpendicular ones, 9 crossings) against the eight
 * words in {@link UNFILLABLE_WORDS}. AC-3 reports **no** dead slot and **no**
 * blocked cell, and every single crossing has a compatible pair of words —
 * and still there is no complete fill. This is the grid class the plan calls
 * "AC-3-clean-but-unfillable" (§3): there is no AC-3 diagnosis to seed an
 * edit from, only a deep search can tell "unfillable" from "not found yet".
 *
 * Measured: AC-3 domains are exactly 2 words per slot —
 * rows 0/2 and columns 0/2 keep `{LES, SAL}`, row 1 and column 1 keep
 * `{AGA, ERE}` — so every slot has 2 candidates and every slot has degree 3.
 * `Filler.fill` with `{ maxCandidates: Infinity, maxNodes: Infinity }`
 * returns `status: "unsolved"`, `reason: "exhausted"`, `nodes === 0`,
 * `deadSlots === [0, 5, 2, 4, 1, 3]` (the phase 1 witness, see below),
 * `blockedCells === []`.
 *
 * Hand proof that no fill exists (worth keeping in a test comment): the
 * middle column must be `AGA` or `ERE`, so the rows' middle letters are
 * `A,G,A` (⇒ rows `SAL, AGA, SAL`) or `E,R,E` (⇒ rows `LES, ERE, LES`). The
 * first gives column 0 = `SAS`, the second gives `LEL`; neither is a word.
 * Arc consistency only ever looks at one crossing at a time, which is exactly
 * why it cannot see this.
 *
 * Two caveats for tests that assert on the *reason* and the witness:
 *
 * - `nodes === 0` is correct here: every root candidate immediately empties a
 *   crossing domain inside `setWord`, so nothing is ever committed. The
 *   exhaustion is still `exhausted`, **not** `dead-end` — no domain emptied
 *   at the root, only deep-branch pruning that turned out to be total. This
 *   fixture is the boundary case that pins that distinction.
 * - `deadSlots` is **not** empty: since the phase 1 amendment the search also
 *   records the slots whose Domain emptied during a pruned `setWord`, in
 *   first-pruning-occurrence order (deduped). Here that witness is
 *   `[0, 5, 2, 4, 1, 3]` — all six slots, in the order the root candidates'
 *   cascades killed them. This is what phase 3's "seed from the search
 *   witness" fallback consumes, and the reason `blockedCells === []` does not
 *   mean "nothing to fix".
 */
export function gridAc3CleanButUnfillable(): GridFixture {
  const cells = makeCells(3, 3, new Set());
  return {
    name: "ac3-clean-unfillable",
    cells,
    slots: buildSlots(cells),
    words: [...UNFILLABLE_WORDS],
  };
}

/**
 * **Purpose: `budget` is not a verdict — same grid, two budgets, two honest
 * answers.**
 *
 * The unfillable 3×3 square of {@link gridAc3CleanButUnfillable} (rows 0–2),
 * a separator row of definition cells (row 3), and one isolated 3-letter slot
 * in row 4 whose first cell is pre-filled with `N`, so its domain is the
 * singleton `{NAC}` and it crosses nothing. Because it has the smallest
 * domain, MRV commits it first — which is the whole point: without a
 * committed placement the exhaustive search returns `nodes === 0` and a
 * `maxNodes` budget could never trigger, so the budget could not be
 * distinguished from the proof. The isolated slot cannot change whether the
 * square above it is fillable.
 *
 * Measured: AC-3 clean, seven slots, domain sizes `[2, 2, 2, 1, 2, 2, 2]`.
 *
 * | run | status | reason | nodes | deadSlots |
 * |---|---|---|---|---|
 * | `{ maxCandidates: Infinity, maxNodes: Infinity }` | unsolved | `exhausted` | 1 | `[0, 6, 2, 5, 1, 4]` |
 * | `{ maxCandidates: Infinity, maxNodes: 1 }` | unsolved | `budget` | 1 | `[]` |
 * | `{ maxCandidates: Infinity, maxNodes: 2 }` | unsolved | `exhausted` | 1 | `[0, 6, 2, 5, 1, 4]` |
 *
 * The `deadSlots` column is the phase 1 witness (first-pruning-occurrence
 * order, deduped): the six 3-letter slots of the unfillable square, in the
 * order the committed `NAC` placement's cascades emptied them. Slot 3 (the
 * isolated `N**` slot) is absent — it was committed, never emptied. A
 * `budget` cut records no witness at all, because the search was interrupted
 * before anything was pruned.
 *
 * The middle row is the honesty rule in one test: the search *was* cut, so the
 * answer is "don't know" — and it must never be presented as "unfillable".
 */
export function gridExhaustedButBudgetCut(): GridFixture {
  const cells = makeCells(5, 3, new Set(["0,3", "1,3", "2,3"]));
  setText(cells, 0, 4, "N"); // isolated slot pattern "N**" → only NAC
  return {
    name: "exhausted-budget-cut",
    cells,
    slots: buildSlots(cells),
    words: [...UNFILLABLE_WORDS],
  };
}

/**
 * **Purpose: the per-slot candidate cap is an *incompleteness* knob.** A fully
 * open 3×3 grid against {@link CAP_WORDS}. AC-3 leaves exactly three
 * candidates in every slot, and the only fill needs a candidate that is not
 * first in `suggest`'s ranking, so cutting the candidate list changes the
 * answer while changing nothing about how "hard" the grid is.
 *
 * Measured (AC-3 clean, six slots of degree 3, domains
 * `{LAC, OFF, PLA}` / `{ACO, FOI, LAC}` / `{ACO, CIS, FOI}` repeated):
 *
 * | `maxCandidates` | status | reason | `bounds.truncated` | nodes |
 * |---|---|---|---|---|
 * | `Infinity` | solved (`PLA`, `LAC`, `ACO`) | — | `false` | 3 |
 * | `3` | solved (same) | — | `false` | 3 |
 * | `2` | unsolved | `exhausted` | **`true`** | 0 |
 * | `1` | unsolved | `exhausted` | **`true`** | 0 |
 *
 * So a truncated `exhausted` must be reported as a proof only *relative* to
 * `bounds` (spec: absolute only when `maxCandidates`/`maxNodes` are both
 * `Infinity` and `truncated === false`), and a deep tier must escalate to a
 * wider tier instead of accepting it as a verdict.
 */
export function gridCapTruncated(): GridFixture {
  const cells = makeCells(3, 3, new Set());
  return { name: "cap-truncated", cells, slots: buildSlots(cells), words: [...CAP_WORDS] };
}
