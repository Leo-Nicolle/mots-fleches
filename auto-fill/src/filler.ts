import { AC3Solver } from "./ac3-solver";
import { knowabilityTax, type Knowability } from "./knowability";
import { solutionQuality } from "./scoring";
import type { DictionaryIndex } from "./dictionary-index";
import type { BlockedCell, Direction, GridCell, ScoredWord, WordSlot } from "./ac3-solver";

/** A word slot as expected by {@link AC3Solver.buildGraph}. */
export interface RawSlot {
  direction: Direction;
  cells: { x: number; y: number }[];
}

/** A single committed word placement, in the order it was placed. */
export interface Placement {
  slotId: number;
  word: string;
  direction: Direction;
  cells: { x: number; y: number }[];
}

export interface FillOptions {
  /** Optional per-word priority (e.g. theme relevance). Higher = preferred. */
  priority?: Map<string, number>;
  /**
   * Optional per-word knowability (zipf). A *soft tax* added to each word's
   * freedom score, so common words are tried first and the rare tail stays
   * reachable as an escape — never a filter. See {@link knowabilityTax}.
   */
  knowability?: Knowability;
  /** Weight of the knowability tax. Default 0 (off); 0.5 is the measured value. */
  knowabilityWeight?: number;
  /**
   * Which slot to fill next.
   *
   * - `"mrv"` (default) — fill the most-constrained slot first (fewest
   *   remaining words), tie-broken by degree. This is the classic CSP ordering
   *   that keeps the search tree small, and the only ordering the
   *   proof/verification paths should use.
   * - `"longest-first"` — fill the longest slots first (placing the big words
   *   early and deferring the short 2-3 letter fillers), then fall back to MRV
   *   within the same length. It can grow the search tree, so use it where the
   *   *order* of the committed placements matters to the user (e.g. theme
   *   filling), not where only a verdict matters.
   */
  variableOrder?: "mrv" | "longest-first";
  /** Max candidates tried per slot before backtracking. Lower = faster, may miss solutions. */
  maxCandidates?: number;
  /**
   * Deterministic node budget: the search stops with reason `"budget"` once
   * this many placement commits have been counted. Preferred over wall clock
   * wherever a result must be reproducible (tests, proofs). Default `Infinity`.
   *
   * A budget of `0` (or less) means "don't search": the free root probe still
   * runs, so a root `dead-end` — read off the propagated Domains, costing no
   * commits — is still reported, but everything that needs an arrangement
   * explored is `budget`, including the case where the grid is already
   * complete. Nothing is proven for free.
   */
  maxNodes?: number;
  /** Called after each placement (for progress UI). */
  onPlacement?: (placements: Placement[]) => void;
  /** Called when a dead end forces backtracking. */
  onBacktrack?: (deadSlots: number[], placements: Placement[]) => void;
  /** Return true to abort the search early. */
  shouldStop?: () => boolean;
  /**
   * Reject candidates that dead-end a neighbor via a full local propagation
   * (`setWord`/`revert`). This is the deep version of the "small lookahead"
   * heuristic (optimization D); `suggest` already performs the cheap per-crossing
   * support check, so this is opt-in for hard grids where deep dead-ends are
   * common. Default false — on easy grids it costs more than it saves.
   */
  lookahead?: boolean;
  /** Use a transposition table of dead-end states (optimization B). Default true. */
  transposition?: boolean;
  /** Max transposition-table entries (FIFO eviction). Default 4096. */
  maxTranspositions?: number;
  /**
   * Anytime mode. When set, the search does NOT stop at the first solution:
   * it keeps backtracking and calls this for every *new best* complete
   * solution, then returns the best one found. Quality is ranked by
   * {@link solutionQuality}.
   */
  onSolution?: (placements: Placement[], quality: number) => void;
  /**
   * Fills the user has already seen (anytime mode only): never returned again,
   * and their words are tried after the others, so the next fill is really
   * another one instead of the same one with its last letter changed. With this
   * set, an `"exhausted"` only means "no *other* fill".
   */
  avoid?: Placement[][];
  /**
   * Periodic progress callback, throttled to at most one call per
   * `progressIntervalMs` (default 100ms → ≤ 10 Hz) so postMessage-style
   * consumers are not flooded.
   */
  onProgress?: (progress: FillProgress) => void;
  progressIntervalMs?: number;
}

export interface FillProgress {
  /** Number of placements currently committed (search depth). */
  depth: number;
  /** Placement commits explored so far. */
  nodes: number;
  /** Complete solutions found so far. */
  solutions: number;
  /** Best solution quality found so far, or null when none yet. */
  best: number | null;
}

/**
 * Why a search ended without a complete fill (see {@link FillResult}).
 *
 * - `dead-end` — the **root** state is inconsistent: a Slot's Domain emptied
 *   before (or at) the first branching step. The grid (or the edit) cannot be
 *   filled as-is.
 * - `exhausted` — the search tree was fully explored and pruned under the
 *   recorded {@link FillBounds}: no interruption and no candidate-cap
 *   truncation. An *absolute* proof that no fill exists when nothing was
 *   truncated; only *relative* when a cap really cut a slot's candidate list
 *   (then it proves "no fill up to N candidates"). A configured cap that never
 *   bound (e.g. `maxCandidates: 40` over domains of 12 words) does not weaken
 *   it, and neither does a node allowance that was simply never consumed.
 * - `budget` — interrupted (`shouldStop` or `maxNodes`). **Inconclusive**: an
 *   informative "maybe", never "unsolvable".
 */
export type FillReason = "dead-end" | "exhausted" | "budget";

/**
 * The bounds a search actually ran under — the scope of any claim made about an
 * `"exhausted"` result.
 *
 * By the precedence rule a non-`budget` verdict already means no node, clock or
 * `shouldStop` cut fired, so an `"exhausted"` result is an *absolute* proof
 * exactly when `truncated === false`; otherwise it proves only "no fill up to
 * this candidate cap". A `"budget"` result proves nothing at all.
 */
export interface FillBounds {
  /** Per-slot candidate cap actually applied (`Infinity` = complete). */
  maxCandidates: number;
  /**
   * Node allowance applied to the search, **not necessarily consumed** — an
   * `"exhausted"` result finished well inside it, so it does not weaken the
   * proof (`Infinity` = no node cap).
   */
  maxNodes: number;
  /** True when the candidate cap cut at least one slot's candidate list. */
  truncated: boolean;
}

export type FillResult =
  | {
      status: "solved";
      placements: Placement[];
      /** Placement commits spent finding the fill. */
      nodes: number;
      /** Caps the search ran under. */
      bounds: FillBounds;
    }
  | {
      status: "unsolved";
      placements: [];
      /**
       * Slots that emptied their Domain during the search, in first-occurrence
       * order. For `dead-end` they are the root inconsistency; for `exhausted`
       * they are a *witness* (the first slots that died, whether at the root's
       * candidate pruning or deeper), usable as a seed for edits — not a
       * verdict of their own.
       */
      deadSlots: number[];
      /** Squares that must change for the grid to become solvable. */
      blockedCells: BlockedCell[];
      /** Why the search ended: a verdict, or a cut (see {@link FillReason}). */
      reason: FillReason;
      /** Placement commits spent before giving up. */
      nodes: number;
      /** Caps the search ran under — the scope of `reason`. */
      bounds: FillBounds;
    };

interface Frame {
  target: WordSlot;
  candidates: ScoredWord[];
  nextIdx: number;
  /** Hash of the fill state this frame represents (for dead-end memoization). */
  stateHash: string;
}

/** Cells overwritten by a placement, so they can be restored on backtrack. */
interface Written {
  x: number;
  y: number;
  prev: string;
}

/**
 * Completes a grid via constraint propagation (AC-3) + backtracking search.
 *
 * Keeps ONE solver instance and ONE graph, and advances/rolls back with
 * incremental `setWord`/`revert` (optimization A) instead of rebuilding the
 * graph and deep-copying the grid at every node. Uses MRV + degree ordering by
 * default (`variableOrder: "longest-first"` opts into longest-first) and a
 * dead-end transposition table.
 *
 * The search is bounded by `maxCandidates` (per slot) and `maxNodes` (whole
 * search). Every result reports the bounds it ran under and why it ended, so a
 * truncated search is never mistaken for a verdict — see {@link FillResult} and
 * {@link FillReason} for what each outcome is allowed to claim.
 */
export class Filler {
  private dict: DictionaryIndex;

  constructor(dict: DictionaryIndex) {
    this.dict = dict;
  }

  fill(
    cells: GridCell[][],
    rawSlots: RawSlot[],
    options: FillOptions = {}
  ): FillResult {
    const maxCandidates = options.maxCandidates ?? 60;
    const maxNodes = options.maxNodes ?? Infinity;
    // The caps this search reports; `truncated` fills in once a slot's
    // candidate list is actually cut (see `step`).
    const bounds: FillBounds = { maxCandidates, maxNodes, truncated: false };
    /** True once the search is cut short, which makes any "no fill" result a `budget`. */
    let stopped = false;
    const priority = options.priority;
    const knowability = options.knowability;
    const knowabilityWeight = options.knowabilityWeight ?? 0;
    const variableOrder = options.variableOrder ?? "mrv";
    const shouldStop = options.shouldStop ?? (() => false);
    const onPlacement = options.onPlacement;
    const onBacktrack = options.onBacktrack;
    const onSolution = options.onSolution;
    const onProgress = options.onProgress;
    const progressIntervalMs = options.progressIntervalMs ?? 100;
    const lookahead = options.lookahead === true;
    const useTransposition = options.transposition !== false;
    const transCap = options.maxTranspositions ?? 4096;
    // Anytime mode: keep searching after the first solution to find a better one.
    const anytime = !!onSolution;
    const tax = !!knowability && knowabilityWeight !== 0;
    const avoid = (options.avoid ?? []).filter((fill) => fill.length > 0);
    const seenWords = new Set(avoid.flatMap((fill) => fill.map((p) => p.word)));

    /**
     * Order the candidates the search will actually try: theme relevance first,
     * then freedom with the knowability tax folded in.
     *
     * The tax is applied **after** `suggest`'s cap, on purpose: ranking the whole
     * domain before the cut makes the fill wander into harder regions (measured:
     * an open 7×7 goes from 0.9 s to 6.3 s for no better words), while reordering
     * the top `maxCandidates` moves the placed words up the zipf scale for the
     * cost of one sort. See `.agents/notes/word-knowability.md`.
     */
    const rank = (words: ScoredWord[]): ScoredWord[] => {
      if (!priority && !tax && !seenWords.size) return words;
      const bonus = tax
        ? words.map((w) => knowabilityTax(knowability, w.word, knowabilityWeight))
        : null;
      return words
        .map((w, i) => ({ w, blend: w.score + (bonus ? bonus[i] : 0) }))
        .sort((a, b) => {
          if (priority) {
            const pa = priority.get(a.w.word) ?? 0;
            const pb = priority.get(b.w.word) ?? 0;
            if (pa !== pb) return pb - pa;
          }
          const seen = Number(seenWords.has(a.w.word)) - Number(seenWords.has(b.w.word));
          if (seen) return seen;
          return b.blend - a.blend;
        })
        .map((e) => e.w);
    };

    const solver = new AC3Solver(this.dict);
    solver.buildGraph(cells, rawSlots);
    const initial = solver.solve();
    const slots = initial.slots;
    const blockedCells = initial.blockedCells;
    if (initial.hasDeadEnd) {
      // The root state is inconsistent: a verdict, not a cut.
      return {
        status: "unsolved",
        placements: [],
        deadSlots: initial.deadSlots,
        blockedCells,
        reason: "dead-end",
        nodes: 0,
        bounds,
      };
    }

    // Current letter grid (mutated in place; definition cells keep their text
    // as-is but are never treated as fillable).
    const text: string[][] = cells.map((row) => row.map((c) => c.text));

    const hash = (): string => {
      let h = "";
      for (let y = 0; y < cells.length; y++) {
        const row = cells[y];
        for (let x = 0; x < row.length; x++) {
          h += row[x].definition ? "#" : text[y][x] || " ";
        }
        h += "\n";
      }
      return h;
    };

    // Dead-end transposition table (FIFO-bounded).
    const transTable = new Map<string, "dead">();
    const transOrder: string[] = [];
    const recordDead = (h: string): void => {
      if (transTable.has(h)) return;
      transTable.set(h, "dead");
      transOrder.push(h);
      if (transOrder.length > transCap) {
        transTable.delete(transOrder.shift()!);
      }
    };

    const placements: Placement[] = [];
    /** Log-domain suggest score per committed placement (parallel to `placements`). */
    const scores: number[] = [];
    const undoStack: Written[][] = [];
    /**
     * Slots seen to empty their Domain, in first-occurrence order (deduped).
     * Recorded both from `step()`'s dead result and from candidates pruned
     * inside `setWord`, so an exhaustively-dead grid whose every root candidate
     * is pruned still reports a witness (see {@link FillResult.deadSlots}).
     */
    const deadSlotsSeen: number[] = [];
    const deadSlotsRecorded = new Set<number>();
    const noteDeadSlots = (ids: number[]): void => {
      for (const id of ids) {
        if (deadSlotsRecorded.has(id)) continue;
        deadSlotsRecorded.add(id);
        deadSlotsSeen.push(id);
      }
    };

    let best: { placements: Placement[]; quality: number } | null = null;
    let nodes = 0;
    let solutions = 0;
    let lastProgressAt = 0;

    /** The letters on the grid are those of a fill to avoid. */
    const alreadySeen = (): boolean =>
      avoid.some((fill) =>
        fill.every((p) => p.cells.every(({ x, y }, i) => text[y][x] === p.word[i]))
      );

    const recordSolution = (): void => {
      if (alreadySeen()) return;
      solutions++;
      const quality = solutionQuality(placements, scores, priority, knowability);
      if (!best || quality > best.quality) {
        best = { placements: placements.slice(), quality };
        onSolution?.(placements.slice(), quality);
      }
    };

    const emitProgress = (force = false): void => {
      if (!onProgress) return;
      const now = Date.now();
      if (!force && now - lastProgressAt < progressIntervalMs) return;
      lastProgressAt = now;
      onProgress({
        depth: placements.length,
        nodes,
        solutions,
        best: best?.quality ?? null,
      });
    };

    const finish = (): FillResult => {
      emitProgress(true);
      if (best) {
        return { status: "solved", placements: best.placements, nodes, bounds };
      }
      // Precedence: a cut is inconclusive; otherwise every branch of the tree
      // was explored and pruned, which is a proof *relative to* `bounds`.
      return {
        status: "unsolved",
        placements: [],
        deadSlots: deadSlotsSeen,
        blockedCells,
        reason: stopped ? "budget" : "exhausted",
        nodes,
        bounds,
      };
    };

    type Step =
      | { kind: "frame"; frame: Frame }
      | { kind: "done" }
      | { kind: "dead"; deadSlots: number[] };

    const step = (): Step => {
      const h = hash();
      if (useTransposition && transTable.has(h)) {
        return { kind: "dead", deadSlots: [] };
      }

      const incomplete = slots.filter(
        (slot) =>
          slot.cells.some(({ x, y }) => text[y][x] === "") &&
          solver.getDomainSize(slot.id) > 0
      );
      if (incomplete.length === 0) return { kind: "done" };

      // Variable ordering: `"longest-first"` fills the big words early and
      // defers the short fillers; `"mrv"` (default) fills the most-constrained
      // slot first. Both fall back to MRV within the same length, then degree.
      const target = incomplete.reduce((a, b) => {
        if (variableOrder === "longest-first" && a.length !== b.length) {
          return a.length > b.length ? a : b;
        }
        const da = solver.getDomainSize(a.id);
        const db = solver.getDomainSize(b.id);
        if (da !== db) return da <= db ? a : b;
        const ca = solver.getCrossingCount(a.id);
        const cb = solver.getCrossingCount(b.id);
        return ca >= cb ? a : b;
      });

      // Ask for one candidate beyond the cap: `suggest` ranks the whole domain
      // anyway, so the extra entry reveals whether the cap actually cut this
      // slot's list. A cap that never bound is not truncation, and a word
      // dropped by `suggest`'s zero-support check is genuinely dead here.
      const probe = maxCandidates === Infinity ? Infinity : maxCandidates + 1;
      const suggested = solver.suggest(target.id, probe);
      const cut = suggested.length > maxCandidates;
      if (cut) bounds.truncated = true;
      let candidates = rank(cut ? suggested.slice(0, maxCandidates) : suggested);
      if (lookahead) {
        const kept: ScoredWord[] = [];
        for (const c of candidates) {
          const res = solver.setWord(target.id, c.word);
          if (!res.hasDeadEnd) kept.push(c);
          solver.revert();
        }
        candidates = kept;
      }

      if (candidates.length === 0) {
        if (useTransposition) recordDead(h);
        return { kind: "dead", deadSlots: [target.id] };
      }

      return {
        kind: "frame",
        frame: { target, candidates, nextIdx: 0, stateHash: h },
      };
    };

    const first = step();
    // The root probe above costs no nodes, so a root inconsistency is still a
    // verdict under a zero budget — it was read off the propagated Domains, not
    // off an explored arrangement.
    if (first.kind === "dead") {
      // The root state is inconsistent: a verdict, not a cut.
      return {
        status: "unsolved",
        placements: [],
        deadSlots: first.deadSlots,
        blockedCells,
        reason: "dead-end",
        nodes,
        bounds,
      };
    }
    if (maxNodes <= 0) {
      // Zero budget = "don't search", not "search for free": not one
      // arrangement was explored, so nothing is proven — including the
      // already-complete grid below, which would otherwise be reported as
      // `solved` at 0 nodes and let a zero budget emit a solution.
      stopped = true;
      return finish();
    }
    if (first.kind === "done") {
      if (anytime) {
        recordSolution();
        return finish();
      }
      return { status: "solved", placements: [], nodes, bounds };
    }

    const stack: Frame[] = [first.frame];

    while (stack.length > 0) {
      if (nodes >= maxNodes || shouldStop()) {
        stopped = true;
        return finish();
      }

      const frame = stack[stack.length - 1];
      if (frame.nextIdx >= frame.candidates.length) {
        // Subtree exhausted — proven dead within maxCandidates.
        stack.pop();
        if (useTransposition) recordDead(frame.stateHash);
        // Undo the placement that created this frame.
        const writes = undoStack.pop();
        if (writes) {
          for (const { x, y, prev } of writes) text[y][x] = prev;
          solver.revert();
          placements.pop();
          scores.pop();
        }
        onBacktrack?.([], placements.slice());
        continue;
      }

      const cand = frame.candidates[frame.nextIdx++];
      const { word } = cand;
      const slot = frame.target;
      const res = solver.setWord(slot.id, word);
      if (res.hasDeadEnd) {
        // The Domains this propagation emptied are a witness for the result;
        // read them before `revert` restores the domains. Only changed slots
        // can have just emptied, so this stays O(changed), not O(slots).
        noteDeadSlots(
          res.changedSlots.filter((id) => solver.getDomainSize(id) === 0)
        );
        solver.revert();
        onBacktrack?.(solver.getDeadSlots(), placements.slice());
        continue;
      }

      // Commit: write letters and record what we overwrote.
      const writes: Written[] = [];
      slot.cells.forEach(({ x, y }, i) => {
        writes.push({ x, y, prev: text[y][x] });
        text[y][x] = word[i];
      });

      const placement: Placement = {
        slotId: slot.id,
        word,
        direction: slot.direction,
        cells: slot.cells.map((c) => ({ ...c })),
      };
      placements.push(placement);
      scores.push(cand.score);
      undoStack.push(writes);
      nodes++;
      onPlacement?.(placements.slice());
      emitProgress();

      const s = step();
      if (s.kind === "done") {
        if (anytime) {
          recordSolution();
          emitProgress();
          // Undo this placement and keep searching for a better solution.
          const writes0 = undoStack.pop();
          if (writes0) {
            for (const { x, y, prev } of writes0) text[y][x] = prev;
            solver.revert();
            placements.pop();
            scores.pop();
          }
          continue;
        }
        return { status: "solved", placements: placements.slice(), nodes, bounds };
      }
      if (s.kind === "dead") {
        noteDeadSlots(s.deadSlots);
        // Undo this placement (the child state is dead).
        const writes0 = undoStack.pop();
        if (writes0) {
          for (const { x, y, prev } of writes0) text[y][x] = prev;
          solver.revert();
          placements.pop();
          scores.pop();
        }
        onBacktrack?.(s.deadSlots, placements.slice());
        continue;
      }
      stack.push(s.frame);
    }

    return finish();
  }
}
