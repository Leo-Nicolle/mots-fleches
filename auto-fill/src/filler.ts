import { AC3Solver } from "./ac3-solver";
import { solutionQuality } from "./scoring";
import type { DictionaryIndex } from "./dictionary-index";
import type { Direction, GridCell, ScoredWord, WordSlot } from "./ac3-solver";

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
  /** Max candidates tried per slot before backtracking. Lower = faster, may miss solutions. */
  maxCandidates?: number;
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

export type FillResult =
  | { status: "solved"; placements: Placement[] }
  | { status: "unsolved"; placements: Placement[]; deadSlots: number[] };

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
 * graph and deep-copying the grid at every node. Uses MRV + degree ordering
 * and a dead-end transposition table.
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
    const priority = options.priority;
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

    const rank = (words: ScoredWord[]): ScoredWord[] => {
      if (!priority) return words;
      return words.slice().sort((a, b) => {
        const pa = priority.get(a.word) ?? 0;
        const pb = priority.get(b.word) ?? 0;
        if (pa !== pb) return pb - pa;
        return b.score - a.score;
      });
    };

    const solver = new AC3Solver(this.dict);
    solver.buildGraph(cells, rawSlots);
    const initial = solver.solve();
    const slots = initial.slots;
    if (initial.hasDeadEnd) {
      return { status: "unsolved", placements: [], deadSlots: initial.deadSlots };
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
    let deadSlotsSeen: number[] = [];

    let best: { placements: Placement[]; quality: number } | null = null;
    let nodes = 0;
    let solutions = 0;
    let lastProgressAt = 0;

    const recordSolution = (): void => {
      solutions++;
      const quality = solutionQuality(placements, scores, priority);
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
      if (best) return { status: "solved", placements: best.placements };
      return { status: "unsolved", placements: [], deadSlots: deadSlotsSeen };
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

      // MRV, tie-broken by degree (more crossings first).
      const target = incomplete.reduce((a, b) => {
        const da = solver.getDomainSize(a.id);
        const db = solver.getDomainSize(b.id);
        if (da !== db) return da <= db ? a : b;
        const ca = solver.getCrossingCount(a.id);
        const cb = solver.getCrossingCount(b.id);
        return ca >= cb ? a : b;
      });

      let candidates = rank(solver.suggest(target.id, maxCandidates));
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
    if (first.kind === "done") {
      if (anytime) {
        recordSolution();
        return finish();
      }
      return { status: "solved", placements: [] };
    }
    if (first.kind === "dead") {
      return { status: "unsolved", placements: [], deadSlots: first.deadSlots };
    }

    const stack: Frame[] = [first.frame];

    while (stack.length > 0) {
      if (shouldStop()) {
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
        return { status: "solved", placements: placements.slice() };
      }
      if (s.kind === "dead") {
        if (deadSlotsSeen.length === 0) deadSlotsSeen = s.deadSlots;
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
