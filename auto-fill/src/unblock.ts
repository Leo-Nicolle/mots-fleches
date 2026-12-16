import { AC3Solver } from "./ac3-solver";
import type { Direction, GridCell, SolverResult, WordSlot } from "./ac3-solver";
import { solutionQuality } from "./scoring";
import { DeepFiller } from "./deep-filler";
import type { DeepResult } from "./deep-filler";
import type { DictionaryIndex } from "./dictionary-index";
import { Filler } from "./filler";
import type { FillResult, Placement, RawSlot } from "./filler";

/** Remove the letters of a word to resolve a pattern/clash block. */
export interface ClearWordProposal {
  type: "clear-word";
  /** Slot id (index into the grid's word slots) whose letters should be removed. */
  slotId: number;
  /** The currently-filled cells of that slot, i.e. the letters to clear. */
  cells: { x: number; y: number }[];
}

/** Move a definition (black) cell to reshape the words and get new candidates. */
export interface MoveDefinitionProposal {
  type: "move-definition";
  /** Square to turn into a definition (black) cell. */
  cell: { x: number; y: number };
  /** The too-long slot this edit is meant to fix. */
  slotId: number;
}

export type UnblockProposal = ClearWordProposal | MoveDefinitionProposal;

/**
 * Propose edits that unblock a grid reported as unsolvable by AC-3.
 *
 * Two kinds of edit:
 *  - **clear-word**: remove a word whose filled letters either match no
 *    dictionary word ("pattern") or clash with a crossing word ("clash").
 *  - **move-definition**: turn a white square into a definition (black) cell to
 *    split or shorten a word whose length has no dictionary candidate
 *    ("length").
 *
 * Every proposal is verified: the edit must strictly reduce the set of blocking
 * squares (from {@link AC3Solver.solve}.blockedCells) without introducing new
 * ones. Verification is at arc-consistency level, matching how blocks are
 * detected.
 *
 * **This is the cheap `verify: "ac3"` tier, not a proof.** Arc consistency is
 * incomplete: a grid can be AC-3-clean and still unfillable, so a proposal that
 * survives here may not unblock anything. Use {@link exploreUnblocks} with
 * `verify: "search"` for proposals that carry a verified fill.
 */
export function proposeUnblocks(
  dict: DictionaryIndex,
  cells: GridCell[][],
  rawSlots: RawSlot[]
): UnblockProposal[] {
  const solver = new AC3Solver(dict);
  solver.buildGraph(cells, rawSlots);
  const res = solver.solve();
  if (!res.hasDeadEnd) return [];

  const originalBlocked = new Set(res.blockedCells.map((c) => `${c.x},${c.y}`));
  const proposals: UnblockProposal[] = [];
  const seen = new Set<string>();

  /** True when `edit` strictly reduces the blocking squares without adding any. */
  const unblocks = (edit: (next: GridCell[][]) => void): boolean => {
    const next = copyCells(cells);
    edit(next);
    const s = new AC3Solver(dict);
    s.buildGraph(next, slotsFromCells(next));
    const r = s.solve();
    const nextBlocked = new Set(r.blockedCells.map((c) => `${c.x},${c.y}`));
    if (nextBlocked.size >= originalBlocked.size) return false;
    for (const key of nextBlocked) {
      if (!originalBlocked.has(key)) return false;
    }
    return true;
  };

  const addClearWord = (slotId: number): void => {
    const slot = res.slots[slotId];
    if (!slot) return;
    const filled = slot.cells.filter(({ x, y }) => cells[y][x].text.length > 0);
    if (filled.length === 0) return; // nothing to remove
    const key = `clear:${slotId}`;
    if (seen.has(key)) return;
    if (
      !unblocks((next) => {
        for (const { x, y } of filled) {
          next[y][x] = { ...next[y][x], text: "" };
        }
      })
    ) {
      return;
    }
    seen.add(key);
    proposals.push({ type: "clear-word", slotId, cells: filled });
  };

  // 1. Remove conflicting words (pattern / clash).
  for (const cell of res.blockedCells) {
    if (cell.reason === "pattern") {
      addClearWord(cell.slotId);
    } else if (cell.reason === "clash") {
      addClearWord(cell.slotId);
      if (cell.otherSlotId !== undefined) addClearWord(cell.otherSlotId);
    }
  }

  // 2. Move a definition to split or shorten too-long words.
  const validLengths = new Set(dict.lengths);
  const lengthDead = new Set<number>();
  for (const cell of res.blockedCells) {
    if (cell.reason === "length") lengthDead.add(cell.slotId);
  }
  for (const slotId of lengthDead) {
    const slot = res.slots[slotId];
    if (!slot) continue;
    for (const candidate of definitionCandidates(slot, validLengths)) {
      const key = `move:${candidate.x},${candidate.y}`;
      if (seen.has(key)) continue;
      if (
        !unblocks((next) => {
          next[candidate.y][candidate.x] = {
            ...next[candidate.y][candidate.x],
            definition: true,
            text: "",
          };
        })
      ) {
        continue;
      }
      seen.add(key);
      proposals.push({ type: "move-definition", cell: candidate, slotId });
    }
  }

  return proposals;
}

/**
 * A minimal, mechanical change to the grid.
 *
 * `clear-slot` empties a Slot's letters; `set-definition` /
 * `clear-definition` flip one square's {@link GridCell.definition} flag (which
 * splits, shortens, merges or lengthens the runs around it); `move-definition`
 * is the two-cell compound that preserves the grid's definition-cell count
 * (the black square is taken away from `from` and put at `to`).
 */
export type Edit =
  | { type: "clear-slot"; slotId: number; cells: { x: number; y: number }[] }
  | { type: "set-definition"; cell: { x: number; y: number } }
  | { type: "clear-definition"; cell: { x: number; y: number } }
  | { type: "move-definition"; from: { x: number; y: number }; to: { x: number; y: number } };

/**
 * An edit sequence whose edited grid has a **verified** complete fill.
 *
 * The guarantee is exactly: "applying {@link edits} to the grid yields a grid
 * that the deep tier filled". `proof` is always `"solved"` because the evidence
 * ({@link placements}) *is* a fill — there is nothing to prove about the
 * absence of one. What is *not* claimed: that the edit is the minimal or the
 * only fix. A grid with no solutions in the returned list is **not** proven
 * unblockable (see {@link exploreUnblocks}).
 *
 * {@link placements} and {@link removedBlocks} are expressed on the **edited**
 * grid (slot ids may differ from the original grid's, since flips create and
 * destroy Slots).
 */
/**
 * The **structural** profile of a grid: how dense it is and how long its words
 * are. Mutations of one grid are compared by this first, because a
 * mots-fléchés grid is judged on exactly those properties — as few **Definition
 * cells** as possible (density) and as few short words as possible.
 *
 * Computed from the **edited** grid (the grid the edit produced), by deriving
 * runs directly from the cells — no solver involved.
 *
 * **The inherent one-letter words.** A crossword's first row is normally pushed
 * to the right and its first column downwards, so a horizontal run of one white
 * square in row `0` and a vertical run of one white square in column `0` are
 * part of the grid's structure, not a defect the edit created. {@link
 * oneLetterWords} therefore does not count them (see {@link shapeOf}).
 */
export interface GridShape {
  /**
   * Runs of exactly one white square, per direction, excluding the inherent
   * ones: a horizontal 1-run in row `0` and a vertical 1-run in column `0` are
   * not counted. A square isolated in both directions counts twice, because it
   * really is two one-letter words (`Grid.getWords` yields runs of length ≥ 1
   * per direction).
   */
  oneLetterWords: number;
  /** Definition cells in the edited grid — fewer means a denser grid. */
  definitions: number;
  /** Word slots of 2–3 letters: the fewer the better. */
  shortWords: number;
  /** Word slots (length ≥ 2). */
  slots: number;
  /** Sum of slot lengths. */
  letters: number;
}

export interface UnblockSolution {
  /** 1..`maxEdits` primitive edits, canonically ordered by edit key. */
  edits: Edit[];
  /**
   * The verified complete fill of the **edited** grid (evidence / preview), or
   * `[]` when the edit alone already completes it — a `clear-slot` that removes
   * the last unfinished word leaves every Slot holding its letters, so there is
   * nothing left to place. Both cases are verified (the deep tier returned
   * `solved`); consumers must render "the grid is already complete after this
   * edit" rather than an empty preview grid.
   *
   * Slot ids and squares refer to the edited grid, not the input grid.
   */
  placements: Placement[];
  /**
   * `solutionQuality` of {@link placements}: theme relevance only (mean
   * priority), because the deep result does not carry the per-placement
   * freedom scores. 0 when no `priority` is given.
   */
  quality: number;
  /** Blocking squares (from the AC-3 diagnosis) that this edit clears. */
  removedBlocks: { x: number; y: number }[];
  /**
   * The structural profile of the **edited** grid — the one
   * {@link verifyUnblockCandidate} searched. It is the primary ranking term (see
   * {@link rankUnblockSolutions}): fewer one-letter words, then fewer
   * definitions, then fewer short words. It is a *preference*, not a filter: a
   * solution that creates a one-letter word is still returned, it just ranks
   * below one that does not.
   */
  shape: GridShape;
  /** Always `"solved"` at this tier: a complete fill was found. */
  proof: "solved";
  /** Where the edit was seeded from: the AC-3 diagnosis, or the search's witness. */
  provenance: "ac3" | "search";
}

export interface ExploreOptions {
  /**
   * Optional per-word priority (e.g. theme relevance); ranks the fill's word
   * choice and the final `quality` tiebreak. It never overrides the structural
   * ranking: solutions are ordered by **grid shape** first (fewest one-letter
   * words, then densest grid, then fewest short words), then by the size of the
   * edit, and only then by theme quality — see {@link rankUnblockSolutions}.
   * The shape penalty is a preference, not a filter, so a theme-preferred edit
   * that creates a one-letter word can still be returned, just ranked last.
   */
  priority?: Map<string, number>;
  /** 1 = single edits only (default); >1 enables compound edits. */
  maxEdits?: number;
  /** Survivors kept per level when composing compound edits. Default 8. */
  beamWidth?: number;
  /**
   * Deterministic node budget of **one** deep search (placement commits, not
   * milliseconds), shared by the AC-3-clean probe and by every candidate gate.
   * Default 50_000. `Infinity` is allowed (and makes a hard grid hang instead
   * of answering "don't know").
   */
  maxNodesPerEdit?: number;
  /** Wall-clock budget for the whole exploration. Default: none. */
  timeBudgetMs?: number;
  /** Return true to stop exploring (polled between candidates). */
  shouldStop?: () => boolean;
  /**
   * `"search"` (default) gates every candidate with the deep tier and only
   * emits edits whose edited grid it **filled** — the verified tier.
   *
   * `"ac3"` keeps the cheap arc-consistency gate (strictly fewer blocking
   * squares, no new ones) plus one bounded `Filler` attempt, and emits an edit
   * only when that attempt found its fill. **It is not a proof**: AC-3 is
   * incomplete, so the gate says "this looks better", not "this works", and an
   * accepted edit with no fill is silently dropped rather than reported as a
   * Solution. The tier also never runs a deep search, so an AC-3-clean grid
   * yields `[]` here — escalate to `"search"`, which owns that case.
   */
  verify?: "ac3" | "search";
  /** Ladder forwarded to the deep tier; tests use e.g. `[Infinity]`. */
  tiers?: readonly number[];
  /**
   * Try clearing **every** word that holds letters, instead of the edits next
   * to the diagnosed squares. A clash is reported where two words finally
   * disagree, but the word to blame may be several crossings away. Last resort:
   * it erases letters the user typed. Default false.
   */
  clearAnyWord?: boolean;
  /**
   * Called by {@link exploreUnblocks} for each solution as it is verified, in
   * discovery order (not rank order). Ignored by {@link planUnblockEdits} and
   * {@link verifyUnblockCandidate}: a sharded pool streams as its workers
   * report and then ranks once with {@link rankUnblockSolutions}.
   */
  onSolution?: (solution: UnblockSolution) => void;
}

/**
 * A grid edit that passed the cheap AC-3 pre-filter but is **not verified**: no
 * fill is claimed for it yet.
 *
 * This is the unit a worker pool shards (`solver-completeness.md` §5, phase 5):
 * one candidate = one independent subproblem = exactly one deep search
 * ({@link verifyUnblockCandidate}). It is plain JSON (arrays, strings, numbers
 * and `null` only — no Maps, classes or BitSets), so it can cross a
 * `postMessage` boundary unchanged.
 *
 * `removedBlocks` is the planner's record of the diagnosis squares this edit
 * clears, carried along so verification does not have to re-run the diagnosis;
 * {@link verifyUnblockCandidate} copies it into the solution it returns.
 */
export interface UnblockCandidate {
  /** 1..`maxEdits` primitive edits, canonically ordered by edit key. */
  edits: Edit[];
  /** Where the edit was seeded from: the AC-3 diagnosis, or the search's witness. */
  provenance: "ac3" | "search";
  /** Blocking squares (from the AC-3 diagnosis) this edit clears. */
  removedBlocks: { x: number; y: number }[];
}

/** Default per-candidate node budget of the search gate. */
const DEFAULT_MAX_NODES_PER_EDIT = 50_000;
/** Candidate cap of the bounded `Filler` attempt behind `verify: "ac3"`. */
const AC3_FILL_MAX_CANDIDATES = 60;

/**
 * Explore grid edits until the edited grid really fills, and return the
 * verified ones, ranked.
 *
 * This is the search-verified tier of `unblocking.md`: `proposeUnblocks` stays
 * the cheap AC-3 *proposal* generator, and the same "strictly fewer blocking
 * squares, no new ones" rule is the pre-filter here.
 *
 * ```
 * diagnose ─▶ seed ─▶ AC-3 pre-filter ─▶ deep gate ─▶ Solution / survivor ─▶ compose ─▶ rank
 * ```
 *
 * 1. **Diagnose** with `AC3Solver.solve()`. With blocking squares, primitive
 *    edits are seeded from them (`clear-slot` for `pattern` / `clash`,
 *    `set-definition` at the square and at every square of a `length`-dead Slot,
 *    `clear-definition` to merge a dead Slot with its neighbour, and
 *    count-preserving `move-definition` pairings).
 * 2. **AC-3-clean fallback** (`verify: "search"` only). When the diagnosis has
 *    no blocking squares there is nothing to seed from, so the deep tier runs
 *    **once** on the original grid: a fill ⇒ `[]`; a proof (`exhausted`, or
 *    `dead-end`) ⇒ seed from **every** slot in its `deadSlots` witness
 *    (deduped, witness order) with `provenance: "search"`; a `budget` cut ⇒
 *    `[]` (honest "don't know"). The cheap tier skips this step entirely — a
 *    full search to feed the cheap tier inverts the tiers — so it answers `[]`
 *    on an AC-3-clean grid and leaves that case to the search tier.
 * 3. **AC-3 pre-filter.** An edit survives when the edited grid adds no new
 *    blocking square and (when the diagnosis had any) strictly reduces them.
 *    Sound but incomplete: arc consistency being clean is *necessary* for a
 *    fill, not sufficient.
 * 4. **Deep gate.** `verify: "search"` runs the deep tier on the edited grid
 *    (slots recomputed) under `maxNodesPerEdit`; only `status: "solved"`
 *    becomes an {@link UnblockSolution}. `dead-end`, `exhausted` and `budget`
 *    are all "no solution from here" — a cut is never downgraded into a
 *    solution, a verdict, or a label.
 * 5. **Compound edits** (`maxEdits > 1`): AC-3-improving but search-failed
 *    survivors are composed into level-k+1 sequences, at most `beamWidth`
 *    parents per level, with no repeated or overwritten primitive.
 *
 * Steps 1–3 are {@link planUnblockEdits}, step 4 is
 * {@link verifyUnblockCandidate} and the last ranking is
 * {@link rankUnblockSolutions}; this function is exactly plan → verify →
 * (compose) → rank over them, so a sharded pool that plans once, verifies the
 * candidates on N workers and re-ranks the merged list produces the **same
 * array**, in the same order, as one call here. Compound levels stay inside
 * this function because they depend on the verification feedback, so a sharded
 * pool gets level-1 solutions and the sequential path remains the compound one.
 *
 * **Proof scope.** Each returned solution is a genuine verified fill of the
 * edited grid, found inside `maxNodesPerEdit`. Everything else is "not found":
 * the seeds are a diagnosed subset of the edit space, the pre-filter is
 * arc-consistency, and the gate is node-budgeted. So `[]` means "no verified
 * unblock found", never "this grid cannot be unblocked", and a run cut by
 * `timeBudgetMs` / `shouldStop` is inconclusive by construction. Only
 * `proveUnfillable` (in `./split-root`) may claim a grid is unfillable.
 *
 * **Determinism.** Same inputs, same `maxNodesPerEdit` (and no clock budget) ⇒
 * identical output array: ranking is (fewest cells changed, then `quality`
 * desc, then edit-key order), ties are total, and no ranking input is
 * time-derived. `timeBudgetMs`/`shouldStop` can cut the exploration short and
 * therefore shorten the output.
 *
 * @param dict - the dictionary shared by every candidate search (built once).
 * @param cells - `cells[y][x]` grid; never mutated (edits apply to a copy).
 * @param rawSlots - its word slots.
 * @param options - see {@link ExploreOptions}.
 */
export function exploreUnblocks(
  dict: DictionaryIndex,
  cells: GridCell[][],
  rawSlots: RawSlot[],
  options: ExploreOptions = {}
): UnblockSolution[] {
  const settings = normalizeOptions(options);
  const context = planContext(dict, cells, rawSlots, settings);
  if (!context) return [];

  const solutions: UnblockSolution[] = [];
  /** Edit-set keys already emitted (dedupe: one solution per edit set). */
  const emitted = new Set<string>();
  const add = (solution: UnblockSolution): void => {
    const key = editsKey(solution.edits);
    if (emitted.has(key)) return;
    emitted.add(key);
    solutions.push(solution);
    options.onSolution?.(solution);
  };

  /** Edit-set keys already built, so no level re-tests a sequence. */
  const seenSequences = new Set<string>();

  // Level 1: verify the planned candidates (already gated and deduped) in plan
  // order. A candidate that survives the gate without filling is a seed for the
  // compound levels.
  let survivors: Edit[][] = [];
  for (const candidate of planFromContext(context, settings)) {
    seenSequences.add(editsKey(candidate.edits));
    if (isCut(settings)) break;
    const solution = verifyCandidate(dict, cells, settings, candidate);
    if (solution) {
      add(solution);
      continue;
    }
    survivors.push(candidate.edits);
  }

  // Levels 2..maxEdits: compose the survivors (beam), then re-gate and verify
  // each composition — plan → verify again, one level at a time.
  for (let depth = 2; depth <= settings.maxEdits && survivors.length > 0; depth++) {
    // Beam: the cheapest survivors first, then by edit key (total, stable).
    survivors.sort(compareSequences);
    const beam = survivors.slice(0, settings.beamWidth);

    const composed: Edit[][] = [];
    for (const sequence of beam) {
      if (isCut(settings)) break;
      for (const seed of context.seeds) {
        if (conflicts(sequence, seed.edit)) continue;
        const next = canonicalEdits([...sequence, seed.edit]);
        const key = editsKey(next);
        if (seenSequences.has(key)) continue;
        seenSequences.add(key);
        composed.push(next);
      }
    }

    const deeper: Edit[][] = [];
    for (const sequence of composed) {
      if (isCut(settings)) break;
      const candidate = gateCandidate(
        context,
        sequence,
        provenanceOf(context.seeds, sequence)
      );
      if (!candidate) continue;
      const solution = verifyCandidate(dict, cells, settings, candidate);
      if (solution) {
        add(solution);
        continue;
      }
      if (depth < settings.maxEdits) deeper.push(sequence);
    }
    survivors = deeper;
  }

  return rankUnblockSolutions(solutions);
}

/**
 * **Plan**: everything up to (and excluding) the deep gate — diagnosis, the
 * AC-3-clean fallback seeding, primitive seed generation, the AC-3 pre-filter,
 * dedupe and canonical edit order. **No fill is verified and no search gate is
 * run**, so the result is a work list, not an answer.
 *
 * This is the planner half of the worker fan-out (`solver-completeness.md` §5):
 * call it once on the main thread, post the (plain-JSON) candidates to a pool,
 * run {@link verifyUnblockCandidate} once per candidate per worker, then merge
 * the solutions with {@link rankUnblockSolutions}. Because the plan order and
 * the ranking are both deterministic, the sharded merge is byte-identical to
 * the sequential {@link exploreUnblocks} result.
 *
 * The AC-3-clean fallback needs one deep search of the *original* grid (§3 of
 * the plan); it runs here, once, not per candidate — which is why planning is
 * the right place to pay for it.
 *
 * Only **level-1** (primitive) edits are planned. Compound levels are composed
 * inside {@link exploreUnblocks} because they depend on the verification
 * feedback (a survivor is a candidate that passed the gate but was not solved),
 * and that feedback only exists after verification.
 *
 * @param dict - the dictionary used for the diagnosis and the fallback probe.
 * @param cells - `cells[y][x]` grid; never mutated.
 * @param rawSlots - its word slots.
 * @param options - `verify`, `maxNodesPerEdit`, `tiers`, `timeBudgetMs`,
 *   `shouldStop` shape the diagnosis and the fallback probe; `maxEdits` and
 *   `beamWidth` are exploration-level and `onSolution` is ignored here.
 */
export function planUnblockEdits(
  dict: DictionaryIndex,
  cells: GridCell[][],
  rawSlots: RawSlot[],
  options: ExploreOptions = {}
): UnblockCandidate[] {
  const settings = normalizeOptions(options);
  const context = planContext(dict, cells, rawSlots, settings);
  return context ? planFromContext(context, settings) : [];
}

/**
 * **Verify** one candidate: one deep search of its edited grid, and a Solution
 * only on `solved`.
 *
 * The gate is the deep tier under `maxNodesPerEdit` (`verify: "ac3"` substitutes
 * one bounded `Filler` attempt, for the cheap tier). `solved` ⇒ the solution
 * with the fill as evidence; anything else (`dead-end`, `exhausted`, `budget`)
 * ⇒ `null`. There is deliberately no way to get a placements-less "solution":
 * `UnblockSolution.proof` is the literal `"solved"`, so an unverified edit is
 * never labelled. A `budget` cut is not a verdict and does not become one here.
 *
 * One candidate is one search: this is the shardable half of the fan-out, so a
 * worker needs only `dict` + the grid + the candidate.
 *
 * The original slot list is not used: the edited grid's Slots are recomputed
 * from the cells (a definition flip creates and destroys Slots), so
 * `_rawSlots` is accepted only so plan and verify take the same grid context.
 * `removedBlocks` is carried from the candidate (the planner owns the
 * diagnosis); it is copied, not re-derived.
 *
 * The AC-3 pre-filter — including the rule that a candidate may not strand a
 * white square outside every Slot — belongs to {@link planUnblockEdits}. A
 * hand-built candidate skips it, so a caller that bypasses the planner takes
 * responsibility for proposing a usable grid.
 *
 * @param dict - the dictionary the deep search uses.
 * @param cells - the **original** grid; never mutated.
 * @param _rawSlots - the original grid's slots (unused, see above).
 * @param candidate - a planned candidate, or any hand-built edit sequence.
 * @param options - `verify`, `maxNodesPerEdit`, `priority`, `tiers`,
 *   `timeBudgetMs`, `shouldStop` drive the search.
 */
export function verifyUnblockCandidate(
  dict: DictionaryIndex,
  cells: GridCell[][],
  _rawSlots: RawSlot[],
  candidate: UnblockCandidate,
  options: ExploreOptions = {}
): UnblockSolution | null {
  return verifyCandidate(dict, cells, normalizeOptions(options), candidate);
}

/**
 * **Rank**: dedupe by edit key and put solutions in the total order the tier
 * promises. The objective is structural first, then economical, then thematic:
 *
 * 1. fewest **one-letter words** (`shape.oneLetterWords`, inherent first-row /
 *    first-column ones excluded — see {@link shapeOf});
 * 2. **densest grid** (`shape.definitions`, fewer is better);
 * 3. fewest **short words** (`shape.shortWords`, 2–3 letters);
 * 4. smallest edit (fewest cells changed);
 * 5. best `quality` (theme relevance), descending;
 * 6. edit key, ascending.
 *
 * Steps 1–3 are a **ranking preference, not a filter**: an edit that unblocks
 * the grid by adding a definition cell which leaves a one-letter word is still a
 * returned solution — it merely sorts below one that keeps the grid's word
 * lengths clean. (Cells left in *no* word at all are rejected earlier, by the
 * stranded-cell filter in the AC-3 pre-filter.)
 *
 * The order is total (edit keys are unique after dedupe) and clock-free, so it
 * is the same however the solutions arrived: a pool that merges worker results
 * in completion order can hand them here and get exactly the array a sequential
 * run would have produced. Duplicates (same edit set verified twice) are
 * collapsed deterministically — the sort runs first, so the surviving entry is
 * the one the total order prefers.
 *
 * Does not mutate `solutions`.
 */
export function rankUnblockSolutions(
  solutions: UnblockSolution[]
): UnblockSolution[] {
  const sorted = solutions.slice().sort(compareSolutions);
  const out: UnblockSolution[] = [];
  for (const solution of sorted) {
    const last = out.length > 0 ? editsKey(out[out.length - 1].edits) : null;
    if (last !== null && last === editsKey(solution.edits)) continue;
    out.push(solution);
  }
  return out;
}

// ─── Exploration internals ──────────────────────────────────────────────

/** Options resolved once, so every entry point applies the same defaults. */
interface ExploreSettings {
  verify: "ac3" | "search";
  maxEdits: number;
  beamWidth: number;
  maxNodesPerEdit: number;
  priority: Map<string, number> | undefined;
  tiers: readonly number[] | undefined;
  clearAnyWord: boolean;
  shouldStop: (() => boolean) | undefined;
  /** Absolute wall-clock deadline, or `null` when the exploration is unbounded. */
  deadline: number | null;
}

function normalizeOptions(options: ExploreOptions): ExploreSettings {
  return {
    verify: options.verify ?? "search",
    maxEdits: Math.max(1, Math.floor(options.maxEdits ?? 1)),
    beamWidth: Math.max(1, Math.floor(options.beamWidth ?? 8)),
    maxNodesPerEdit: options.maxNodesPerEdit ?? DEFAULT_MAX_NODES_PER_EDIT,
    priority: options.priority,
    tiers: options.tiers,
    clearAnyWord: options.clearAnyWord ?? false,
    shouldStop: options.shouldStop,
    deadline:
      options.timeBudgetMs !== undefined ? Date.now() + options.timeBudgetMs : null,
  };
}

/** True once exploring must stop spending work (never consulted while ranking). */
function isCut(settings: ExploreSettings): boolean {
  return (
    settings.shouldStop?.() === true ||
    (settings.deadline !== null && Date.now() >= settings.deadline)
  );
}

/** One deep search of an edited grid, under the shared per-edit budget. */
function deepSearch(
  dict: DictionaryIndex,
  settings: ExploreSettings,
  editedCells: GridCell[][],
  editedSlots: RawSlot[]
): DeepResult {
  return new DeepFiller(dict).search(editedCells, editedSlots, {
    priority: settings.priority,
    maxNodes: settings.maxNodesPerEdit,
    tiers: settings.tiers,
    shouldStop: settings.shouldStop,
    timeBudgetMs:
      settings.deadline === null
        ? undefined
        : Math.max(0, settings.deadline - Date.now()),
  });
}

/**
 * The shared, read-only view of one exploration: the original grid's diagnosis,
 * its blocking squares and the primitive seeds derived from them.
 */
interface PlanContext {
  dict: DictionaryIndex;
  cells: GridCell[][];
  /** Blocking squares of the original grid, deduped, in diagnosis order. */
  blocked: { x: number; y: number }[];
  /** The same squares as `x,y` keys, for the pre-filter. */
  blockedKeys: Set<string>;
  /**
   * White squares the **original** grid already leaves outside every Slot
   * (length-1 runs). The candidate filter below only rejects edits that
   * *strand* a new square; a grid the user is still drawing may legitimately
   * have lonely squares already, and refusing every edit because of them would
   * make exploration useless there.
   */
  stranded: Set<string>;
  /** Primitive seeds in generation order (`planFromContext` dedupes them). */
  seeds: SeededEdit[];
}

/**
 * Diagnose the grid and derive the primitive seeds — or `null` when there is
 * nothing to plan (the grid fills, or the AC-3-clean probe was inconclusive).
 */
function planContext(
  dict: DictionaryIndex,
  cells: GridCell[][],
  rawSlots: RawSlot[],
  settings: ExploreSettings
): PlanContext | null {
  const solver = new AC3Solver(dict);
  solver.buildGraph(cells, rawSlots);
  const diagnosis = solver.solve();

  const blocked: { x: number; y: number }[] = [];
  const blockedKeys = new Set<string>();
  for (const cell of diagnosis.blockedCells) {
    const key = `${cell.x},${cell.y}`;
    if (blockedKeys.has(key)) continue;
    blockedKeys.add(key);
    blocked.push({ x: cell.x, y: cell.y });
  }

  let seeds: SeededEdit[];
  if (blockedKeys.size > 0) {
    seeds = ac3Seeds(dict, cells, diagnosis);
  } else if (diagnosis.hasDeadEnd) {
    // A dead Slot that the diagnosis could not trace to a square: still an
    // AC-3 verdict, so its dead Slots are a legitimate seed.
    seeds = witnessSeeds(dict, cells, diagnosis, diagnosis.deadSlots, "ac3");
  } else {
    // AC-3-clean-but-unfillable (§3 of the plan): the diagnosis has nothing to
    // offer, so let the deep tier decide. One run, on the original grid.
    //
    // Only the search tier does this. The AC-3 tier is the *cheap* one, and a
    // full deep search of the original grid is exactly the price it exists to
    // avoid — nor could it verify a search-seeded edit afterwards. On a clean
    // grid the honest cheap answer is "nothing to say": escalate to
    // `verify: "search"`, which owns the proof.
    if (settings.verify !== "search") return null;
    const probe = deepSearch(dict, settings, cells, rawSlots);
    if (probe.status === "solved") return null; // nothing is blocked
    if (probe.reason === null || probe.reason === "budget") return null; // a cut proves nothing
    // `deadSlots` is a witness in first-pruning order, not a ranked list: seed
    // from every slot it names, deduped, so the search that proved the grid
    // dead is what the edits are derived from.
    seeds = witnessSeeds(dict, cells, diagnosis, probe.deadSlots, "search");
  }
  if (settings.clearAnyWord) {
    seeds = clearWordSeeds(cells, diagnosis, blockedKeys.size > 0 || diagnosis.hasDeadEnd ? "ac3" : "search");
  }

  return {
    dict,
    cells,
    blocked,
    blockedKeys,
    stranded: strandedCells(cells, diagnosis.slots),
    seeds,
  };
}

/**
 * Turn the context's primitive seeds into candidates: dedupe by edit key, then
 * gate each one (AC-3 pre-filter). Generation order is the plan order.
 */
function planFromContext(
  context: PlanContext,
  settings: ExploreSettings
): UnblockCandidate[] {
  const out: UnblockCandidate[] = [];
  const seen = new Set<string>();
  for (const seed of context.seeds) {
    if (isCut(settings)) break;
    const key = editsKey([seed.edit]);
    if (seen.has(key)) continue;
    seen.add(key);
    const candidate = gateCandidate(context, [seed.edit], seed.provenance);
    if (candidate) out.push(candidate);
  }
  return out;
}

/**
 * Apply an edit sequence to a copy of the grid, then apply the AC-3 pre-filter:
 * the edited grid may not add a blocking square, and must strictly reduce them
 * when the diagnosis had any. With an AC-3-clean diagnosis there is nothing to
 * shrink, so "no new block" is the whole test (and a solvable grid is
 * AC-3-clean by necessity, so no real solution is lost to it). An edit that
 * erases every Slot is not a candidate at all.
 *
 * @returns the candidate, or `null` when it does not survive.
 */
function gateCandidate(
  context: PlanContext,
  edits: Edit[],
  provenance: "ac3" | "search"
): UnblockCandidate | null {
  const nextCells = applyEdits(context.cells, edits);
  const nextSlots = slotsFromCells(nextCells);
  // An edit that erases every Slot leaves nothing to fill — not a solution.
  if (nextSlots.length === 0) return null;
  // …and an edit that leaves a white square outside every Slot is a broken
  // crossword, not a solution (see `strandedCells`).
  if (strandsACell(nextCells, nextSlots, context.stranded)) return null;

  const ac3 = new AC3Solver(context.dict);
  ac3.buildGraph(nextCells, nextSlots);
  const nextBlocked = new Set(
    ac3.solve().blockedCells.map((c) => `${c.x},${c.y}`)
  );
  for (const key of nextBlocked) {
    if (!context.blockedKeys.has(key)) return null;
  }
  if (context.blockedKeys.size > 0 && nextBlocked.size >= context.blockedKeys.size) {
    return null;
  }

  return {
    // Canonical (key-sorted) order, so an equivalent sequence always comes out
    // identical whatever composition order produced it.
    edits: canonicalEdits(edits).map(cloneEdit),
    provenance,
    removedBlocks: context.blocked.filter(
      ({ x, y }) => !nextBlocked.has(`${x},${y}`)
    ),
  };
}

/**
 * The verification half of {@link verifyUnblockCandidate}, on already-resolved
 * settings: `exploreUnblocks` shares one deadline across the whole
 * exploration, while the public entry point resolves its own.
 */
function verifyCandidate(
  dict: DictionaryIndex,
  cells: GridCell[][],
  settings: ExploreSettings,
  candidate: UnblockCandidate
): UnblockSolution | null {
  const nextCells = applyEdits(cells, candidate.edits);
  const nextSlots = slotsFromCells(nextCells);
  // An edit that erases every Slot leaves nothing to fill — not a solution.
  if (nextSlots.length === 0) return null;

  const fill: DeepResult | FillResult =
    settings.verify === "search"
      ? deepSearch(dict, settings, nextCells, nextSlots)
      : // `verify: "ac3"`: the pre-filter was the gate; one bounded fill attempt
        // only supplies evidence. Not a proof (see ExploreOptions).
        new Filler(dict).fill(nextCells, nextSlots, {
          priority: settings.priority,
          maxCandidates: AC3_FILL_MAX_CANDIDATES,
          maxNodes: settings.maxNodesPerEdit,
          shouldStop: settings.shouldStop,
        });
  if (fill.status !== "solved") return null;

  return {
    edits: canonicalEdits(candidate.edits).map(cloneEdit),
    placements: fill.placements,
    quality: solutionQuality(fill.placements, [], settings.priority),
    removedBlocks: candidate.removedBlocks.map(({ x, y }) => ({ x, y })),
    shape: shapeOf(nextCells),
    proof: "solved",
    provenance: candidate.provenance,
  };
}

// ─── Seeding ────────────────────────────────────────────────────────────

/** A primitive edit plus where it was derived from. */
interface SeededEdit {
  edit: Edit;
  provenance: "ac3" | "search";
}

/**
 * Primitive edits derived from the AC-3 diagnosis: one per blocking square,
 * following the `unblocking.md` edit table.
 *
 * A `length`-dead Slot gets a `set-definition` at every one of its squares
 * (both the dictionary-valid splits/shortens and the flips that leave a 1-cell
 * orphan), plus its count-preserving `move-definition` pairings (flip the
 * split/shorten square, and open a definition cell beyond an end so the grid
 * keeps the same number of black squares). Merging (`clear-definition`) is
 * seeded for every diagnosis reason, because it is the only edit that can
 * *lengthen* a run.
 */
function ac3Seeds(
  dict: DictionaryIndex,
  cells: GridCell[][],
  res: SolverResult
): SeededEdit[] {
  const validLengths = new Set(dict.lengths);
  const out: SeededEdit[] = [];
  const add = (edit: Edit): void => {
    out.push({ edit, provenance: "ac3" });
  };

  for (const cell of res.blockedCells) {
    const slot = res.slots[cell.slotId];

    if (cell.reason === "length") {
      if (!slot) continue;
      // Break the run at *every* square, not only at the dictionary-valid
      // splits: a flip that leaves a 1-cell orphan still lifts the length
      // constraint from the rest of the run, which can be a legitimate fix. The
      // AC-3 pre-filter discards the flips that leave a new dead run.
      for (const { x, y } of slot.cells) {
        if (cells[y][x].definition) continue;
        add({ type: "set-definition", cell: { x, y } });
      }
      for (const candidate of definitionCandidates(slot, validLengths)) {
        for (const from of mergeCandidates(cells, slot)) {
          add({ type: "move-definition", from, to: candidate });
        }
      }
      for (const from of mergeCandidates(cells, slot)) {
        add({ type: "clear-definition", cell: from });
      }
      continue;
    }

    // `pattern`: the filled letters match no word. `clash`: the crossing square
    // cannot satisfy both sides. Both are fixed by dropping letters or by
    // removing the square from the word.
    const slots: number[] = [cell.slotId];
    if (cell.reason === "clash" && cell.otherSlotId !== undefined) {
      slots.push(cell.otherSlotId);
    }
    for (const slotId of slots) {
      const target = res.slots[slotId];
      if (!target) continue;
      const filled = filledCells(target, cells);
      if (filled.length > 0) {
        add({ type: "clear-slot", slotId, cells: filled });
      }
      for (const from of mergeCandidates(cells, target)) {
        add({ type: "clear-definition", cell: from });
      }
    }
    // Drop the offending letter itself instead of the whole word.
    if (cell.reason === "pattern" || cell.reason === "clash") {
      if (cell.y >= 0 && cell.y < cells.length && cell.x >= 0) {
        if (!cells[cell.y][cell.x].definition) {
          add({ type: "set-definition", cell: { x: cell.x, y: cell.y } });
        }
      }
    }
  }

  return out;
}

/**
 * Primitive edits derived from a **search witness**: the Slots whose Domain the
 * deep search saw empty out.
 *
 * A witness Slot names no square — only "this word could not be completed" — so
 * the seeds are the whole Slot: clear its letters; break it at each of its
 * squares (every `set-definition` is kept, not only the dictionary-valid
 * splits, because a cell that becomes an orphan still removes the constraint);
 * and open a neighbour definition cell to merge it into a fillable run.
 *
 * The witness order is first-pruning order (deterministic for a deterministic
 * search), so seeds are generated in that order and then deduped by edit key;
 * nothing here depends on which slot died *first* being more important.
 */
function witnessSeeds(
  dict: DictionaryIndex,
  cells: GridCell[][],
  res: SolverResult,
  deadSlots: number[],
  provenance: "ac3" | "search"
): SeededEdit[] {
  const validLengths = new Set(dict.lengths);
  const out: SeededEdit[] = [];
  const add = (edit: Edit): void => {
    out.push({ edit, provenance });
  };
  const visited = new Set<number>();

  for (const slotId of deadSlots) {
    if (visited.has(slotId)) continue;
    visited.add(slotId);
    const slot = res.slots[slotId];
    if (!slot) continue;

    const filled = filledCells(slot, cells);
    if (filled.length > 0) {
      add({ type: "clear-slot", slotId, cells: filled });
    }

    for (const { x, y } of slot.cells) {
      if (cells[y][x].definition) continue;
      add({ type: "set-definition", cell: { x, y } });
    }

    for (const candidate of definitionCandidates(slot, validLengths)) {
      for (const from of mergeCandidates(cells, slot)) {
        add({ type: "move-definition", from, to: candidate });
      }
    }

    for (const from of mergeCandidates(cells, slot)) {
      add({ type: "clear-definition", cell: from });
    }
  }

  return out;
}

/** One `clear-slot` per word holding letters ({@link ExploreOptions.clearAnyWord}). */
function clearWordSeeds(
  cells: GridCell[][],
  res: SolverResult,
  provenance: "ac3" | "search"
): SeededEdit[] {
  return res.slots.flatMap((slot) => {
    const filled = filledCells(slot, cells);
    if (filled.length === 0) return [];
    return [{ edit: { type: "clear-slot", slotId: slot.id, cells: filled }, provenance }];
  });
}

/** The squares of `slot` that currently hold a letter (what `clear-slot` removes). */
function filledCells(
  slot: WordSlot,
  cells: GridCell[][]
): { x: number; y: number }[] {
  return slot.cells.filter(({ x, y }) => cells[y][x].text.length > 0);
}

/**
 * Definition cells immediately beyond either end of `slot`.
 *
 * Turning one of them into a letter cell joins the dead run with whatever run
 * continues past it (`clear-definition`), or — paired with a `set-definition`
 * — moves a black square instead of adding one (`move-definition`).
 * At most two squares, in `[start, end]` order.
 */
function mergeCandidates(
  cells: GridCell[][],
  slot: WordSlot
): { x: number; y: number }[] {
  const rows = cells.length;
  const cols = cells[0]?.length ?? 0;
  const dx = slot.direction === "horizontal" ? 1 : 0;
  const dy = slot.direction === "horizontal" ? 0 : 1;
  const first = slot.cells[0];
  const last = slot.cells[slot.length - 1];
  const out: { x: number; y: number }[] = [];
  for (const probe of [
    { x: first.x - dx, y: first.y - dy },
    { x: last.x + dx, y: last.y + dy },
  ]) {
    if (probe.x < 0 || probe.y < 0 || probe.x >= cols || probe.y >= rows) continue;
    if (cells[probe.y][probe.x].definition) out.push(probe);
  }
  return out;
}

// ─── Edits: keys, conflicts, application ────────────────────────────────

/** Deterministic identity of one primitive edit, used for dedupe and ranking. */
function editKey(edit: Edit): string {
  switch (edit.type) {
    case "clear-slot":
      return `clear-slot:${edit.slotId}`;
    case "set-definition":
      return `set-definition:${edit.cell.x},${edit.cell.y}`;
    case "clear-definition":
      return `clear-definition:${edit.cell.x},${edit.cell.y}`;
    case "move-definition":
      return `move-definition:${edit.from.x},${edit.from.y}>${edit.to.x},${edit.to.y}`;
  }
}

/** Identity of a whole edit set: its sorted primitive keys. */
function editsKey(edits: Edit[]): string {
  return edits.map(editKey).sort().join("|");
}

/** Canonical edit order (by key), so equivalent sequences come out identical. */
function canonicalEdits(edits: Edit[]): Edit[] {
  return edits.slice().sort((a, b) => compareStrings(editKey(a), editKey(b)));
}

/** How many cells an edit rewrites — the "minimal edit" ranking term. */
function cellsChanged(edit: Edit): number {
  switch (edit.type) {
    case "clear-slot":
      return edit.cells.length;
    case "set-definition":
    case "clear-definition":
      return 1;
    case "move-definition":
      return 2;
  }
}

/**
 * Squares whose {@link GridCell.definition} flag an edit flips.
 *
 * These are the writes that can contradict each other, so they are what
 * {@link conflicts} compares: two edits are compatible when they clear
 * different words, incompatible when they flip the same square.
 */
function flipCells(edit: Edit): string[] {
  switch (edit.type) {
    case "clear-slot":
      return [];
    case "set-definition":
      return [`${edit.cell.x},${edit.cell.y}`];
    case "clear-definition":
      return [`${edit.cell.x},${edit.cell.y}`];
    case "move-definition":
      return [`${edit.from.x},${edit.from.y}`, `${edit.to.x},${edit.to.y}`];
  }
}

/**
 * True when `next` may not join `sequence`: it is an exact repeat, it clears a
 * Slot already cleared, or it flips a square the sequence already flips.
 */
function conflicts(sequence: Edit[], next: Edit): boolean {
  const key = editKey(next);
  const taken = new Set<string>();
  for (const edit of sequence) {
    if (editKey(edit) === key) return true;
    for (const cell of flipCells(edit)) taken.add(cell);
  }
  for (const cell of flipCells(next)) {
    if (taken.has(cell)) return true;
  }
  return false;
}

/**
 * Apply an edit sequence to a copy of the grid. Independent edits commute, so
 * the result is the same whatever order the sequence arrived in.
 */
function applyEdits(cells: GridCell[][], edits: Edit[]): GridCell[][] {
  const next = copyCells(cells);
  const flip = (cell: { x: number; y: number }, definition: boolean): void => {
    if (next[cell.y] === undefined || next[cell.y][cell.x] === undefined) return;
    next[cell.y][cell.x] = {
      ...next[cell.y][cell.x],
      definition,
      text: definition ? "" : next[cell.y][cell.x].text,
    };
  };
  for (const edit of canonicalEdits(edits)) {
    switch (edit.type) {
      case "clear-slot":
        for (const { x, y } of edit.cells) {
          if (next[y] === undefined || next[y][x] === undefined) continue;
          next[y][x] = { ...next[y][x], text: "" };
        }
        break;
      case "set-definition":
        flip(edit.cell, true);
        break;
      case "clear-definition":
        flip(edit.cell, false);
        break;
      case "move-definition":
        flip(edit.from, false);
        flip(edit.to, true);
        break;
    }
  }
  return next;
}

/** Deep copy of one edit, so emitted solutions never alias our seeds. */
function cloneEdit(edit: Edit): Edit {
  switch (edit.type) {
    case "clear-slot":
      return {
        type: "clear-slot",
        slotId: edit.slotId,
        cells: edit.cells.map(({ x, y }) => ({ x, y })),
      };
    case "set-definition":
      return { type: "set-definition", cell: { ...edit.cell } };
    case "clear-definition":
      return { type: "clear-definition", cell: { ...edit.cell } };
    case "move-definition":
      return {
        type: "move-definition",
        from: { ...edit.from },
        to: { ...edit.to },
      };
  }
}

/**
 * Which witness a sequence came from.
 *
 * A primitive seed carries its own provenance, so a sequence is labelled by its
 * first edit (all seeds in a level come from the same diagnosis, and a level
 * only ever composes seeds with each other).
 */
function provenanceOf(seeds: SeededEdit[], sequence: Edit[]): "ac3" | "search" {
  const key = editKey(sequence[0]);
  for (const seed of seeds) {
    if (editKey(seed.edit) === key) return seed.provenance;
  }
  return "ac3";
}

// ─── Ranking ────────────────────────────────────────────────────────────

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function cellsChangedIn(edits: Edit[]): number {
  let total = 0;
  for (const edit of edits) total += cellsChanged(edit);
  return total;
}

/**
 * Beam order for composing compound edits: fewest cells changed, then edit key.
 * The structural objective cannot enter here — a sequence has no verified edit
 * set yet, and {@link compareSolutions} is what ranks the solutions.
 */
function compareSequences(a: Edit[], b: Edit[]): number {
  const delta = cellsChangedIn(a) - cellsChangedIn(b);
  if (delta !== 0) return delta;
  return compareStrings(editsKey(a), editsKey(b));
}

/**
 * Final rank, in order:
 *
 * 1. **fewest one-letter words** (excluding the inherent first-row /
 *    first-column ones — see {@link shapeOf});
 * 2. **densest grid** (fewest definition cells);
 * 3. **fewest short words** (2–3 letters);
 * 4. **smallest edit** (fewest cells changed);
 * 5. **best theme quality** (`solutionQuality`);
 * 6. edit key, ascending.
 *
 * Total (edit keys are unique after dedupe) and clock-free, so the array order
 * is reproducible. Steps 1–3 are the *structural* objective — a grid is judged
 * on its density and word lengths, not only on how few cells the edit touched —
 * and they are a **preference, not a filter**: a solution that trades a
 * one-letter word for a smaller edit loses, but is still returned. Cells that no
 * Slot contains at all are rejected earlier, by the stranded-cell filter, so
 * they never reach this comparison.
 */
function compareSolutions(a: UnblockSolution, b: UnblockSolution): number {
  const oneLetter = a.shape.oneLetterWords - b.shape.oneLetterWords;
  if (oneLetter !== 0) return oneLetter;
  const definitions = a.shape.definitions - b.shape.definitions;
  if (definitions !== 0) return definitions;
  const shortWords = a.shape.shortWords - b.shape.shortWords;
  if (shortWords !== 0) return shortWords;
  const changed = cellsChangedIn(a.edits) - cellsChangedIn(b.edits);
  if (changed !== 0) return changed;
  if (a.quality !== b.quality) return b.quality - a.quality;
  return compareStrings(editsKey(a.edits), editsKey(b.edits));
}

// ─── Grid shape ─────────────────────────────────────────────────────────

/**
 * The structural profile of a grid: one-letter words, density (definition
 * count) and word lengths.
 *
 * Runs are derived from the cells directly (the same maximal-run rule
 * {@link slotsFromCells} uses for Slots, but keeping the length-1 runs that it
 * discards), so this is a pure geometry measurement — no `AC3Solver`, no
 * dictionary, no fill.
 *
 * **Inherent one-letter words.** A mots-fléchés grid is laid out with its first
 * row pushed right and its first column pushed down, so a horizontal 1-run in
 * row `0` and a vertical 1-run in column `0` are part of the grid's structure
 * rather than a defect an edit introduced. They are therefore **not** counted in
 * {@link GridShape.oneLetterWords}; every other 1-run is, in both directions (a
 * square isolated both ways is two one-letter words, matching the runs
 * `Grid.getWords` yields per direction).
 *
 * @param cells - `cells[y][x]`; never mutated.
 */
export function shapeOf(cells: GridCell[][]): GridShape {
  const rows = cells.length;
  const cols = cells[0]?.length ?? 0;
  let oneLetterWords = 0;
  let definitions = 0;
  let slots = 0;
  let shortWords = 0;
  let letters = 0;

  /** Account for one maximal white run of length `len`; `inherent` marks the excluded 1-runs. */
  const account = (len: number, inherent: boolean): void => {
    if (len === 1) {
      if (!inherent) oneLetterWords++;
      return;
    }
    slots++;
    letters += len;
    if (len <= 3) shortWords++;
  };

  // Horizontal runs: a 1-run in row 0 is the inherent one.
  for (let y = 0; y < rows; y++) {
    let run = 0;
    for (let x = 0; x <= cols; x++) {
      if (x === cols || cells[y][x].definition) {
        if (run > 0) account(run, y === 0);
        run = 0;
      } else run++;
    }
  }
  // Vertical runs: a 1-run in column 0 is the inherent one.
  for (let x = 0; x < cols; x++) {
    let run = 0;
    for (let y = 0; y <= rows; y++) {
      if (y === rows || cells[y][x].definition) {
        if (run > 0) account(run, x === 0);
        run = 0;
      } else run++;
    }
  }
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (cells[y][x].definition) definitions++;
    }
  }

  return { oneLetterWords, definitions, shortWords, slots, letters };
}

// ─── Shared grid helpers ────────────────────────────────────────────────

/** White squares that, turned into definitions, fix a too-long slot. */
function definitionCandidates(
  slot: WordSlot,
  validLengths: Set<number>
): { x: number; y: number }[] {
  const L = slot.length;
  const cells = slot.cells;
  const out: { x: number; y: number }[] = [];

  // Split: flip an interior square so the left run has `i` cells and the right
  // run `L - 1 - i` cells, both lengths that exist in the dictionary.
  for (let i = 1; i <= L - 2; i++) {
    if (validLengths.has(i) && validLengths.has(L - 1 - i)) {
      out.push(cells[i]);
    }
  }
  // Shorten by one: flip an end square, leaving a single run of length L - 1.
  if (validLengths.has(L - 1)) {
    out.push(cells[0]);
    out.push(cells[L - 1]);
  }
  return out;
}

/** Recompute word slots from a (possibly edited) cell grid. */
function slotsFromCells(cells: GridCell[][]): RawSlot[] {
  const slots: RawSlot[] = [];
  const rows = cells.length;
  const cols = cells[0]?.length ?? 0;

  const pushRun = (direction: Direction, run: { x: number; y: number }[]): void => {
    if (run.length > 1) slots.push({ direction, cells: run });
  };

  for (let y = 0; y < rows; y++) {
    let run: { x: number; y: number }[] = [];
    for (let x = 0; x <= cols; x++) {
      if (x === cols || cells[y][x].definition) {
        pushRun("horizontal", run);
        run = [];
      } else run.push({ x, y });
    }
  }
  for (let x = 0; x < cols; x++) {
    let run: { x: number; y: number }[] = [];
    for (let y = 0; y <= rows; y++) {
      if (y === rows || cells[y][x].definition) {
        pushRun("vertical", run);
        run = [];
      } else run.push({ x, y });
    }
  }
  return slots;
}

/**
 * White squares that belong to no Slot — i.e. length-1 runs.
 *
 * `unblocking.md` lists "orphan Letter cells" as a risk, and it is real: a
 * definition flip can cut a run down to one square, which `slotsFromCells`
 * does not treat as a Slot at all. The solver therefore happily "fills" the
 * rest of the grid while a single stranded letter sits there — valid under the
 * slot model, unusable as a crossword.
 *
 * So the pre-filter rejects an edit that *strands* a square. This is a
 * deliberate **UX constraint on the search space**, and it can remove edits
 * that are technically fillable; the alternative is proposing grids the user
 * cannot publish. Squares the input grid already stranded are not held against
 * a candidate (see `PlanContext.stranded`).
 */
function strandedCells(
  cells: GridCell[][],
  slots: readonly { cells: { x: number; y: number }[] }[]
): Set<string> {
  const covered = new Set<string>();
  for (const slot of slots) {
    for (const { x, y } of slot.cells) covered.add(`${x},${y}`);
  }
  const out = new Set<string>();
  for (let y = 0; y < cells.length; y++) {
    const row = cells[y];
    for (let x = 0; x < row.length; x++) {
      if (row[x].definition) continue;
      const key = `${x},${y}`;
      if (!covered.has(key)) out.add(key);
    }
  }
  return out;
}

/** True when the edited grid leaves a white square in no Slot that `known` did not. */
function strandsACell(
  cells: GridCell[][],
  slots: readonly { cells: { x: number; y: number }[] }[],
  known: Set<string>
): boolean {
  for (const key of strandedCells(cells, slots)) {
    if (!known.has(key)) return true;
  }
  return false;
}

function copyCells(cells: GridCell[][]): GridCell[][] {
  return cells.map((row) => row.map((c) => ({ ...c })));
}
