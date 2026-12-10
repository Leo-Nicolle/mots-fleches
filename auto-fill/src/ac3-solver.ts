import { BitSet, hasOverlap, popcountAnd } from "./bitset";
import { DictionaryIndex } from "./dictionary-index";

const A_CODE = 65;

// ─── Types ──────────────────────────────────────────────────────────────

export interface GridCell {
  x: number;
  y: number;
  definition: boolean;
  text: string;
}

export type Direction = "horizontal" | "vertical";

export interface WordSlot {
  id: number;
  direction: Direction;
  cells: { x: number; y: number }[];
  length: number;
  /** Pattern: uppercase letters for filled, '*' for empty. e.g. "A**R*" */
  pattern: string;
}

/** An undirected crossing between two slots at specific character positions. */
interface Crossing {
  slotA: number;
  slotB: number;
  posInA: number;
  posInB: number;
}

/** A directed arc: revise `target`'s domain against `source`'s. */
interface Arc {
  target: number;
  source: number;
  posTarget: number;
  posSource: number;
}

/** Per-cell info returned by the solver */
export interface CellInfo {
  x: number;
  y: number;
  /** Is this cell empty (fillable)? */
  empty: boolean;
  /** Letter → number of valid words using that letter at this cell */
  possibilities: Record<string, number>;
  /** Total count across all letters */
  total: number;
  /** Is this cell part of any horizontal slot? */
  inHorizontal: boolean;
  /** Is this cell part of any vertical slot? */
  inVertical: boolean;
}

export interface SolverResult {
  /** Per-slot: the remaining valid words (as BitSet indices) */
  domains: Map<number, BitSet>;
  /** Per-cell info with letter possibilities */
  cells: CellInfo[][];
  /** Word slots extracted from the grid */
  slots: WordSlot[];
  /** Slot IDs with empty domain (unsolvable) */
  deadSlots: number[];
  /** True if any slot is dead */
  hasDeadEnd: boolean;
  /** Squares that must change for the grid to become solvable (see {@link BlockedCell}). */
  blockedCells: BlockedCell[];
}

export interface ScoredWord {
  word: string;
  /** Log-product of cross-support counts. Higher = more freedom. */
  score: number;
}

/** Result of a local word placement via {@link AC3Solver.setWord}. */
export interface SetWordResult {
  /** True when some slot's domain became empty after propagation. */
  hasDeadEnd: boolean;
  /** Slot ids whose domain changed during this placement. */
  changedSlots: number[];
  /** Sum of new domain sizes minus sum of old sizes over changed slots. */
  domainSizeDelta: number;
}

/** Cheap instrumentation, always on (integer increments are negligible). */
export interface SolverStats {
  buildGraphCalls: number;
  solveCalls: number;
  setWordCalls: number;
  reviseCalls: number;
  bitSetAllocs: number;
}

const emptyStats = (): SolverStats => ({
  buildGraphCalls: 0,
  solveCalls: 0,
  setWordCalls: 0,
  reviseCalls: 0,
  bitSetAllocs: 0,
});

/** Why a square blocks the grid from being completed. */
export type BlockReason = "length" | "pattern" | "clash";

/**
 * A square (grid cell) that prevents the grid from being filled, plus why.
 * Produced by {@link AC3Solver.solve} to answer "which squares must change?".
 */
export interface BlockedCell {
  x: number;
  y: number;
  reason: BlockReason;
  /** Slot whose candidate-word set is empty because of this square. */
  slotId: number;
  /** For "clash": the other slot crossing at this square. */
  otherSlotId?: number;
  /** For "clash": letters the blocked slot still allowed here before it died. */
  letters?: string;
  /** For "clash": letters the other slot allows here. */
  otherLetters?: string;
}

/**
 * Internal record of the immediate reason a slot's domain became empty, so
 * {@link AC3Solver.computeBlockedCells} can surface root-cause squares (and
 * follow cascade chains) without re-deriving them from already-empty domains.
 */
type DeathCause =
  | { kind: "length" }
  | { kind: "pattern" }
  | {
      kind: "clash";
      /** Position of the shared square within the dead slot. */
      posSelf: number;
      /** Position of the shared square within the other slot. */
      posOther: number;
      otherSlotId: number;
      /** True when the other slot was already empty (a cascade, not a clash). */
      sourceWasEmpty: boolean;
      /** Letters the dead slot still allowed at the square, just before it died. */
      letters?: string;
      /** Letters the other slot allowed at the square at that moment. */
      otherLetters?: string;
    };

// ─── Solver ─────────────────────────────────────────────────────────────

export class AC3Solver {
  private dict: DictionaryIndex;
  private slots: WordSlot[] = [];
  private crossings: Crossing[] = [];
  /** crossingsOf[slotId] = all crossings involving that slot */
  private crossingsOf: Map<number, Crossing[]> = new Map();
  /** Last solve result — domains kept for suggest() */
  private domains: Map<number, BitSet> = new Map();

  /** Why each slot's domain became empty during the last solve (see DeathCause). */
  private deathCause: Map<number, DeathCause> = new Map();

  /** Instrumentation counters (see SolverStats). */
  public stats: SolverStats = emptyStats();

  /**
   * Transaction stack for setWord()/revert(): each entry records the ORIGINAL
   * domain and pattern of every slot mutated during one local propagation, so
   * revert() can restore them exactly. A stack (rather than a single slot)
   * supports the Filler's nested backtracking, where several placements are
   * committed before the first is rolled back.
   */
  private checkpoints: {
    domains: Map<number, BitSet>;
    patterns: Map<number, string>;
    changedSlots: number[];
  }[] = [];
  /** Reused scratch buffers for `revise`, one per word length. */
  private scratchByLen: Map<number, BitSet> = new Map();

  /** Below this source-domain size, revise walks the live bits (sparse path). */
  private static readonly SPARSE_REVISE = 128;

  constructor(dict: DictionaryIndex) {
    this.dict = dict;
  }

  resetStats(): void {
    this.stats = emptyStats();
  }

  /**
   * Build the constraint graph from a grid.
   *
   * @param cells - cells[y][x] with {definition, text, x, y}
   * @param rawSlots - word slots from the grid, each with direction and cell coords.
   *   Typically from grid.getWords('horizontal').concat(grid.getWords('vertical'))
   *   mapped to { direction, cells: [{x,y}, ...] }.
   */
  buildGraph(
    cells: GridCell[][],
    rawSlots: { direction: Direction; cells: { x: number; y: number }[] }[]
  ): void {
    this.stats.buildGraphCalls++;
    // Build WordSlot objects
    this.slots = rawSlots
      .filter((s) => s.cells.length > 1)
      .map((s, id) => ({
        id,
        direction: s.direction,
        cells: s.cells,
        length: s.cells.length,
        pattern: s.cells
          .map(({ x, y }) => {
            const text = cells[y]?.[x]?.text ?? "";
            return text.length > 0 ? text.toUpperCase() : "*";
          })
          .join(""),
      }));

    // Find crossings: cells shared by two slots
    const cellToSlotPos = new Map<string, { slotId: number; pos: number }>();
    this.crossings = [];
    this.crossingsOf = new Map();

    for (const slot of this.slots) {
      this.crossingsOf.set(slot.id, []);
    }

    for (const slot of this.slots) {
      for (let pos = 0; pos < slot.cells.length; pos++) {
        const { x, y } = slot.cells[pos];
        const key = `${x},${y}`;
        const existing = cellToSlotPos.get(key);
        if (existing) {
          // Found a crossing
          const crossing: Crossing = {
            slotA: existing.slotId,
            slotB: slot.id,
            posInA: existing.pos,
            posInB: pos,
          };
          this.crossings.push(crossing);
          this.crossingsOf.get(existing.slotId)!.push(crossing);
          this.crossingsOf.get(slot.id)!.push(crossing);
        } else {
          cellToSlotPos.set(key, { slotId: slot.id, pos });
        }
      }
    }
  }

  /**
   * Run AC-3 propagation. Returns per-slot domains and per-cell info.
   *
   * @param bailCheck - optional function called periodically; return true to abort early
   */
  solve(bailCheck?: () => boolean): SolverResult {
    this.stats.solveCalls++;
    const { slots, crossings } = this;

    // 1. Initialize domains from patterns
    const domains = new Map<number, BitSet>();
    this.deathCause = new Map();
    for (const slot of slots) {
      const domain = this.dict.getMatchingWords(slot.length, slot.pattern) ?? new BitSet(0);
      domains.set(slot.id, domain);
      if (domain.isEmpty()) {
        this.deathCause.set(
          slot.id,
          this.dict.counts.has(slot.length) ? { kind: "pattern" } : { kind: "length" }
        );
      }
    }

    // 2. Build the full AC-3 queue (two directed arcs per crossing)
    const queue: Arc[] = [];
    const inQueue = new Set<string>();
    for (const c of crossings) {
      enqueueArc(queue, inQueue, {
        target: c.slotA,
        source: c.slotB,
        posTarget: c.posInA,
        posSource: c.posInB,
      });
      enqueueArc(queue, inQueue, {
        target: c.slotB,
        source: c.slotA,
        posTarget: c.posInB,
        posSource: c.posInA,
      });
    }

    this.propagate(domains, queue, inQueue, bailCheck);
    this.domains = domains;

    // 4. Build per-cell info
    const deadSlots: number[] = [];
    for (const slot of slots) {
      if (domains.get(slot.id)!.isEmpty()) {
        deadSlots.push(slot.id);
      }
    }

    const cells = this.buildCellInfo(domains);

    return {
      domains,
      cells,
      slots,
      deadSlots,
      hasDeadEnd: deadSlots.length > 0,
      blockedCells: this.computeBlockedCells(),
    };
  }

  /**
   * Place a full word into a slot and propagate locally (incremental AC-3).
   *
   * Mutates the current domains in place and starts a transaction that
   * {@link revert} can roll back. The caller is expected to call `revert()`
   * afterwards to restore the previous domains (this is what keeps batched
   * scoring cheap: one graph + N small local propagations instead of N full
   * builds).
   */
  setWord(slotId: number, word: string): SetWordResult {
    this.stats.setWordCalls++;
    const slot = this.slots[slotId];
    if (!slot || word.length !== slot.length) {
      return { hasDeadEnd: true, changedSlots: [], domainSizeDelta: 0 };
    }

    const checkpoint = {
      domains: new Map<number, BitSet>(),
      patterns: new Map<number, string>(),
      changedSlots: [] as number[],
    };
    this.checkpoints.push(checkpoint);

    // Record the original domain + pattern of the changed slot.
    this.remember(checkpoint, slotId);
    if (!checkpoint.patterns.has(slotId)) {
      checkpoint.patterns.set(slotId, slot.pattern);
    }
    slot.pattern = word;

    const singleton =
      this.dict.getMatchingWords(slot.length, word) ?? new BitSet(0);
    this.domains.set(slotId, singleton);

    // Re-revise only arcs leaving the changed slot.
    const queue: Arc[] = [];
    const inQueue = new Set<string>();
    for (const crossing of this.crossingsOf.get(slotId) ?? []) {
      const other = crossing.slotA === slotId ? crossing.slotB : crossing.slotA;
      const posOther = crossing.slotA === slotId ? crossing.posInB : crossing.posInA;
      const posTarget = crossing.slotA === slotId ? crossing.posInA : crossing.posInB;
      enqueueArc(queue, inQueue, {
        target: other,
        source: slotId,
        posTarget: posOther,
        posSource: posTarget,
      });
    }

    this.propagate(this.domains, queue, inQueue);

    // Compute the domain-size delta over the slots that changed.
    let delta = 0;
    let hasDeadEnd = false;
    for (const id of checkpoint.changedSlots) {
      const before = checkpoint.domains.get(id)!.popcount();
      const after = this.domains.get(id)?.popcount() ?? 0;
      delta += after - before;
      if (after === 0) hasDeadEnd = true;
    }

    return {
      hasDeadEnd,
      changedSlots: checkpoint.changedSlots.slice(),
      domainSizeDelta: delta,
    };
  }

  /** Roll back the most recent {@link setWord}, restoring prior domains. */
  revert(): void {
    const checkpoint = this.checkpoints.pop();
    if (!checkpoint) return;
    for (const id of checkpoint.changedSlots) {
      this.domains.set(id, checkpoint.domains.get(id)!);
      const pattern = checkpoint.patterns.get(id);
      if (pattern !== undefined) this.slots[id].pattern = pattern;
    }
  }

  /**
   * Record a slot's current domain before its first mutation in a transaction.
   * For the slot whose word is being set, `setWord` REPLACES the domain entry
   * (it is never mutated in place), so we keep the original object by reference
   * instead of cloning it.
   */
  private remember(
    checkpoint: { domains: Map<number, BitSet>; changedSlots: number[] },
    id: number
  ): void {
    if (!checkpoint.domains.has(id)) {
      checkpoint.domains.set(id, this.domains.get(id)!);
      checkpoint.changedSlots.push(id);
    }
  }

  /** AC-3 main loop shared by {@link solve} and {@link setWord}. */
  private propagate(
    domains: Map<number, BitSet>,
    queue: Arc[],
    inQueue: Set<string>,
    bailCheck?: () => boolean
  ): void {
    const { crossingsOf } = this;
    while (queue.length > 0) {
      if (bailCheck?.()) break;

      const arc = queue.pop()!;
      inQueue.delete(arcKey(arc));

      // Snapshot the target's domain before its first mutation so the
      // enclosing transaction (if any) can roll it back. Only keep it if the
      // revision actually shrank the domain.
      const top = this.checkpoints.length
        ? this.checkpoints[this.checkpoints.length - 1]
        : null;
      const checkpointing = top !== null && !top.domains.has(arc.target);
      const before = checkpointing ? domains.get(arc.target)!.clone() : null;

      const changed = this.revise(domains, arc);
      if (!changed) continue;
      if (before) {
        top!.domains.set(arc.target, before);
        top!.changedSlots.push(arc.target);
      }

      const domTarget = domains.get(arc.target)!;
      if (domTarget.isEmpty()) {
        // Dead end — continue so other arcs can detect cascading dead ends.
      }

      for (const crossing of crossingsOf.get(arc.target)!) {
        const otherSlot =
          crossing.slotA === arc.target ? crossing.slotB : crossing.slotA;
        if (otherSlot === arc.source) continue; // skip the triggering arc

        const posOther =
          crossing.slotA === arc.target ? crossing.posInB : crossing.posInA;
        const posTarget =
          crossing.slotA === arc.target ? crossing.posInA : crossing.posInB;

        enqueueArc(queue, inQueue, {
          target: otherSlot,
          source: arc.target,
          posTarget: posOther,
          posSource: posTarget,
        });
      }
    }
  }

  /**
   * Revise arc: prune target's domain to only words whose letter at posTarget
   * is supported by at least one word in source's domain at posSource.
   * Returns true if target's domain was reduced.
   *
   * Uses two paths:
   *  - **Sparse source** (small live domain, the common case during
   *    incremental `setWord`): collect the supported letters from the source's
   *    set bits, then build the target support mask from only those letters.
   *  - **Dense source** (large live domain, typical of a fresh `solve`): the
   *    classic 26-letter full-width scan.
   * Both reuse a per-length scratch `BitSet` so no allocation happens per arc.
   */
  private revise(
    domains: Map<number, BitSet>,
    arc: Arc
  ): boolean {
    this.stats.reviseCalls++;
    const domTarget = domains.get(arc.target)!;
    const domSource = domains.get(arc.source)!;

    if (domTarget.isEmpty()) return false;

    const lenTarget = this.slots[arc.target].length;
    const lenSource = this.slots[arc.source].length;
    const laTarget = this.dict.letterAt.get(lenTarget);
    const laSource = this.dict.letterAt.get(lenSource);
    if (!laTarget || !laSource) return false;

    const posTarget = arc.posTarget;
    const posSource = arc.posSource;
    const sourceWasEmpty = domSource.isEmpty();

    let supported = this.scratchByLen.get(lenTarget);
    if (!supported) {
      supported = new BitSet(this.dict.counts.get(lenTarget) ?? 0);
      this.scratchByLen.set(lenTarget, supported);
    }
    supported.clearAll();

    if (domSource.popcount() <= AC3Solver.SPARSE_REVISE) {
      if (sourceWasEmpty) {
        const had = !domTarget.isEmpty();
        domTarget.data.fill(0);
        if (had) this.recordClash(arc, true);
        return had;
      }
      // Collect the (few) letters present at posSource.
      const wordsSource = this.dict.wordsByLength.get(lenSource)!;
      let letters = 0;
      domSource.forEachBit((wordIdx) => {
        if (wordIdx < wordsSource.length) {
          letters |= 1 << (wordsSource[wordIdx].charCodeAt(posSource) - A_CODE);
        }
      });
      for (let c = 0; c < 26; c++) {
        if (letters & (1 << c)) supported.orWith(laTarget[posTarget][c]);
      }
    } else {
      for (let c = 0; c < 26; c++) {
        if (hasOverlap(domSource, laSource[posSource][c])) {
          supported.orWith(laTarget[posTarget][c]);
        }
      }
    }

    // About to empty the target: keep both sides' letters at the square as
    // propagation left them, which is what actually made them disagree.
    const dying = !this.deathCause.has(arc.target) && !hasOverlap(domTarget, supported);
    const clashLetters = dying
      ? {
          letters: lettersAt(domTarget, laTarget, posTarget),
          otherLetters: lettersAt(domSource, laSource, posSource),
        }
      : undefined;

    const changed = domTarget.andWith(supported);
    if (changed && domTarget.isEmpty()) this.recordClash(arc, false, clashLetters);
    return changed;
  }

  /** Record the immediate cause when a slot's domain first becomes empty. */
  private recordClash(
    arc: Arc,
    sourceWasEmpty: boolean,
    clashLetters?: { letters: string; otherLetters: string }
  ): void {
    if (this.deathCause.has(arc.target)) return;
    this.deathCause.set(arc.target, {
      kind: "clash",
      posSelf: arc.posTarget,
      posOther: arc.posSource,
      otherSlotId: arc.source,
      sourceWasEmpty,
      ...clashLetters,
    });
  }

  /**
   * Build per-cell letter possibility info from solved domains.
   */
  private buildCellInfo(
    domains: Map<number, BitSet>
  ): CellInfo[][] {
    // First pass: find grid bounds
    let maxX = 0;
    let maxY = 0;
    for (const slot of this.slots) {
      for (const { x, y } of slot.cells) {
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }

    // Init cell grid
    const cells: CellInfo[][] = [];
    for (let y = 0; y <= maxY; y++) {
      const row: CellInfo[] = [];
      for (let x = 0; x <= maxX; x++) {
        row.push({
          x,
          y,
          empty: false,
          possibilities: {},
          total: 0,
          inHorizontal: false,
          inVertical: false,
        });
      }
      cells.push(row);
    }

    // Fill from slots
    for (const slot of this.slots) {
      const domain = domains.get(slot.id)!;
      const la = this.dict.letterAt.get(slot.length);
      if (!la) continue;

      for (let pos = 0; pos < slot.cells.length; pos++) {
        const { x, y } = slot.cells[pos];
        const cell = cells[y][x];
        cell.empty = true;

        if (slot.direction === "horizontal") cell.inHorizontal = true;
        else cell.inVertical = true;

        // Count words per letter at this position
        for (let c = 0; c < 26; c++) {
          const count = popcountAnd(domain, la[pos][c]);
          if (count > 0) {
            const letter = String.fromCharCode(A_CODE + c);
            // At intersections, take the min of H and V counts
            if (cell.possibilities[letter] !== undefined) {
              cell.possibilities[letter] = Math.min(
                cell.possibilities[letter],
                count
              );
            } else {
              cell.possibilities[letter] = count;
            }
          }
        }
      }
    }

    // Compute totals
    for (const row of cells) {
      for (const cell of row) {
        cell.total = Object.values(cell.possibilities).reduce(
          (sum, v) => sum + v,
          0
        );
      }
    }

    return cells;
  }

  /**
   * Rank words for a given slot by "freedom score":
   * how many options they leave open at crossing slots.
   *
   * Must be called after solve().
   *
   * @param slotId - which slot to get suggestions for
   * @param maxResults - cap on returned words (default 100)
   */
  suggest(slotId: number, maxResults = 100): ScoredWord[] {
    const domain = this.domains.get(slotId);
    if (!domain || domain.isEmpty()) return [];

    const slot = this.slots[slotId];
    const crossings = this.crossingsOf.get(slotId) ?? [];

    // Precompute per-crossing, per-letter support counts in crossing slots
    const crossingData: {
      posInSlot: number;
      support: Float64Array; // support[charIdx] = popcount of supported words
    }[] = [];

    for (const crossing of crossings) {
      const isA = crossing.slotA === slotId;
      const otherSlotId = isA ? crossing.slotB : crossing.slotA;
      const posInSlot = isA ? crossing.posInA : crossing.posInB;
      const posInOther = isA ? crossing.posInB : crossing.posInA;

      const otherDomain = this.domains.get(otherSlotId)!;
      const otherLen = this.slots[otherSlotId].length;
      const la = this.dict.letterAt.get(otherLen);
      if (!la) continue;

      const support = new Float64Array(26);
      for (let c = 0; c < 26; c++) {
        support[c] = popcountAnd(otherDomain, la[posInOther][c]);
      }

      crossingData.push({ posInSlot, support });
    }

    // Score each candidate word
    const words = this.dict.wordsByLength.get(slot.length)!;
    const scored: ScoredWord[] = [];

    domain.forEachBit((wordIdx) => {
      if (wordIdx >= words.length) return;
      const word = words[wordIdx];
      let score = 0;
      let dead = false;

      for (const { posInSlot, support } of crossingData) {
        const charIdx = word.charCodeAt(posInSlot) - A_CODE;
        const s = support[charIdx];
        if (s === 0) {
          dead = true;
          break;
        }
        score += Math.log(s);
      }

      if (!dead) {
        scored.push({ word, score });
      }
    });

    // Sort descending by score, take top N
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, maxResults);
  }

  /**
   * Get words remaining in a slot's domain (unranked).
   * Must be called after solve().
   */
  getWords(slotId: number): string[] {
    const domain = this.domains.get(slotId);
    if (!domain) return [];
    const slot = this.slots[slotId];
    return this.dict.getWords(slot.length, domain);
  }

  /**
   * Get domain size for a slot.
   */
  getDomainSize(slotId: number): number {
    return this.domains.get(slotId)?.popcount() ?? 0;
  }

  /** Number of crossings involving a slot (its constraint-graph degree). */
  getCrossingCount(slotId: number): number {
    return this.crossingsOf.get(slotId)?.length ?? 0;
  }

  /** Slot ids whose current domain is empty. */
  getDeadSlots(): number[] {
    const out: number[] = [];
    for (const slot of this.slots) {
      if ((this.domains.get(slot.id)?.popcount() ?? 0) === 0) out.push(slot.id);
    }
    return out;
  }

  /** Sum of current domain sizes across all slots. */
  sumDomainSizes(): number {
    let total = 0;
    for (const slot of this.slots) {
      total += this.domains.get(slot.id)?.popcount() ?? 0;
    }
    return total;
  }

  /**
   * Diagnose the squares that currently block completion, from the death
   * causes recorded by the last {@link solve}.
   *
   * - **length**: a slot has no dictionary word of its length (e.g. longer
   *   than every word in the dictionary).
   * - **pattern**: the slot's already-filled letters match no dictionary word
   *   (e.g. "WK" where no word has that pair).
   * - **clash**: two crossing slots cannot agree on the letter at the reported
   *   square (e.g. one side only allows "W", the other only "K").
   *
   * Cascade deaths (a slot emptied only because its neighbour died first) are
   * resolved to the neighbour's root cause instead of a misleading crossing.
   */
  private computeBlockedCells(): BlockedCell[] {
    const out: BlockedCell[] = [];
    const seen = new Set<string>();
    const memo = new Map<number, BlockedCell[]>();
    const visiting = new Set<number>();

    const add = (cell: BlockedCell): void => {
      const key = `${cell.x},${cell.y}:${cell.reason}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push(cell);
    };

    const resolve = (slotId: number): BlockedCell[] => {
      const cached = memo.get(slotId);
      if (cached) return cached;
      if (visiting.has(slotId)) return [];
      visiting.add(slotId);

      const cells: BlockedCell[] = [];
      const slot = this.slots[slotId];
      if (slot) {
        const cause = this.deathCause.get(slotId);
        if (cause?.kind === "length") {
          for (const { x, y } of slot.cells) {
            cells.push({ x, y, reason: "length", slotId });
          }
        } else if (cause?.kind === "pattern") {
          const fixed = slot.cells.filter((_, i) => slot.pattern[i] !== "*");
          for (const { x, y } of fixed.length > 0 ? fixed : slot.cells) {
            cells.push({ x, y, reason: "pattern", slotId });
          }
        } else if (cause?.kind === "clash") {
          if (cause.sourceWasEmpty) {
            cells.push(...resolve(cause.otherSlotId));
          } else {
            cells.push(this.clashCell(slot, cause));
          }
        }
      }

      visiting.delete(slotId);
      memo.set(slotId, cells);
      return cells;
    };

    for (const id of this.getDeadSlots()) {
      for (const cell of resolve(id)) add(cell);
    }
    return out;
  }

  /** Build the {@link BlockedCell} for a genuine crossing clash. */
  private clashCell(
    slot: WordSlot,
    cause: Extract<DeathCause, { kind: "clash" }>
  ): BlockedCell {
    const { x, y } = slot.cells[cause.posSelf];
    const other = this.slots[cause.otherSlotId];

    // Letters recorded when the slot died: what propagation actually left.
    if (cause.letters !== undefined && cause.otherLetters !== undefined) {
      return {
        x,
        y,
        reason: "clash",
        slotId: slot.id,
        otherSlotId: cause.otherSlotId,
        letters: cause.letters,
        otherLetters: cause.otherLetters,
      };
    }

    // Fallback: letters each side's own pattern allows at this square.
    const laSelf = this.dict.letterAt.get(slot.length);
    const baseSelf =
      this.dict.getMatchingWords(slot.length, slot.pattern) ?? new BitSet(0);
    const letters = laSelf ? lettersAt(baseSelf, laSelf, cause.posSelf) : "";

    let otherLetters = "";
    if (other) {
      const laOther = this.dict.letterAt.get(other.length);
      const baseOther =
        this.dict.getMatchingWords(other.length, other.pattern) ?? new BitSet(0);
      otherLetters = laOther ? lettersAt(baseOther, laOther, cause.posOther) : "";
    }

    return {
      x,
      y,
      reason: "clash",
      slotId: slot.id,
      otherSlotId: cause.otherSlotId,
      letters,
      otherLetters,
    };
  }
}

function enqueueArc(queue: Arc[], inQueue: Set<string>, arc: Arc): void {
  const key = arcKey(arc);
  if (!inQueue.has(key)) {
    inQueue.add(key);
    queue.push(arc);
  }
}

function arcKey(arc: Arc): string {
  return `${arc.target}->${arc.source}`;
}

/** Uppercase letters present at `pos` in a domain, sorted A→Z. */
function lettersAt(domain: BitSet, la: BitSet[][], pos: number): string {
  let out = "";
  for (let c = 0; c < 26; c++) {
    if (popcountAnd(domain, la[pos][c]) > 0) {
      out += String.fromCharCode(A_CODE + c);
    }
  }
  return out;
}
