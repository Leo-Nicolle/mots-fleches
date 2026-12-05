# Implementation spec — solver-completeness.md (orchestrator-owned)

This file is the single contract every agent implements against. If code and this spec
disagree, the spec wins; if the spec is wrong, report back — do not silently deviate.

Plan being implemented: `.agents/plans/solver-completeness.md` (read it first), with
`.agents/plans/unblocking.md` for the unblocking vocabulary.

Sanity baseline (measured before any work, at repo root):

- `cd auto-fill && npx vitest run` → 7 files / 63 tests pass.
- `cd auto-fill && npx tsc --noEmit` → clean.
- `cd client && npx vue-tsc --noEmit` → **93 pre-existing errors**, none of them in
  `client/src/worker/utils/theme.ts`, `client/src/worker/workers/theme.ts`,
  `client/src/worker/index.ts` or `client/src/components/sidebars/Theme.vue`.
  Those four files must stay error-free and the total must not grow.

## Non-negotiable semantics (proof honesty)

- `dead-end` — the **root** state is inconsistent: a Domain emptied before/at the first
  branching step. A print that the grid (or edit) cannot be filled as-is.
- `exhausted` — the search tree was fully explored under the configured caps **and**
  ordering: no `shouldStop`/time/node interruption, and no per-slot candidate cap
  truncation. This is a proof only *relative to the recorded bounds*.
  **Amendment v3 (supersedes v2, final):** `proof` is computed **only** for an unsolved
  result whose `reason === "exhausted"`: `"absolute"` iff `!bounds.truncated`,
  otherwise `"relative"` (proven unsolvable only up to the candidate cap — say so in the
  copy). `proof` is `null` for `solved`, `dead-end` and `budget`. Rationale: by the
  precedence rule a non-`budget` verdict means no node/clock/`shouldStop` cut ever fired,
  so a finite *allowance* in `bounds.maxNodes` is irrelevant; only actual candidate-list
  truncation weakens the proof. (v2's `maxNodes === Infinity` clause made the default
  ladder report "relative" for genuinely complete searches — an honesty inversion that
  also breaks split-root's `proven` semantics.) `FillBounds.maxNodes` documents itself as
  "allowance applied, not necessarily consumed".
- `budget` — interrupted (`shouldStop`, wall clock, or `maxNodes`). **Inconclusive.**
  Never map `budget` to "unsolvable" anywhere, including UI copy.
- Precedence: root dead-end → `dead-end`; else stopped → `budget`; else tree fully
  explored → `exhausted`. Deep-branch dead ends are branch pruning, not verdicts; they
  may still be reported in `deadSlots` as a witness.
- Tests that assert a proof use deterministic node budgets (`maxNodes`), never wall clock.
  Wall-clock budgets are allowed for interactive paths only.

## Phase 1 — status contract (`auto-fill/src/filler.ts`)

```ts
export type FillReason = "dead-end" | "exhausted" | "budget";

export interface FillBounds {
  /** Per-slot candidate cap actually applied (Infinity = complete). */
  maxCandidates: number;
  /** Node budget actually applied (Infinity = no node cap). */
  maxNodes: number;
  /** True when the candidate cap cut at least one slot's candidate list. */
  truncated: boolean;
}

export type FillResult =
  | { status: "solved"; placements: Placement[]; nodes: number; bounds: FillBounds }
  | {
      status: "unsolved";
      placements: [];
      deadSlots: number[];
      blockedCells: BlockedCell[];
      reason: FillReason;
      nodes: number;
      bounds: FillBounds;
    };
```

- `FillOptions` gains `maxNodes?: number` (default `Infinity`), documented as the
  deterministic budget. Keep `shouldStop`, `maxCandidates`, everything else as today.
- Detect cap truncation cheaply: request `maxCandidates === Infinity ? Infinity : maxCandidates + 1`
  candidates from `solver.suggest`, set `bounds.truncated = true` when more words came
  back than `maxCandidates`, then slice. (`suggest` sorts the whole domain anyway, so this
  costs nothing measurable.) Note `suggest` already drops words with zero crossing support;
  those are genuinely dead at that node and do not count as truncation.
- `nodes` = placement commits, as already counted.
- Root verdict: the existing `initial.hasDeadEnd` early return and the first
  `step()` returning `kind: "dead"` are both root inconsistency → `reason: "dead-end"`.
  Everything else that ends without a solution is `exhausted` — in particular a search
  that explores every root candidate, prunes each one inside `setWord`, and therefore
  commits **zero** nodes is still `exhausted`, never `dead-end` (verified fixture:
  `auto-fill/tests/helpers/grids.ts::gridAc3CleanButUnfillable`).
- **`deadSlots` witness (amended):** also record the slots whose Domain becomes empty
  during a pruned `setWord` (the `res.hasDeadEnd` path in the candidate loop), not only
  the ones reported by `step()`. Dedupe, keep first-occurrence order (deterministic),
  and keep the list stable across runs. Rationale: on AC-3-clean-but-unfillable grids the
  exhaustive search currently reports `deadSlots: []`, which would leave phase 3's
  "seed from the search witness" fallback with nothing to seed.
- Keep the public shape otherwise identical so `AnytimeFiller` / client compile.

Also in phase 1 (`auto-fill/src/anytime-filler.ts`):

- `AnytimeResult` gains `reason: FillReason` (last tier's reason) and `nodes: number`
  (sum over tiers), plus `verdict: { tier: number; maxCandidates: number } | null`
  (`null` when the whole search was cut before any tier reached a verdict).
  `verdict` answers "which tier produced the verdict" and must be the tier whose fill
  returned `exhausted`/`dead-end`; a `solved` result gets the tier that found it.

**Tri-state click path** (`client/src/worker/utils/theme.ts`):

```ts
export interface PlaceResult {
  /** solved = a full fill exists; unsolved = proven dead within bounds;
   *  unknown = bounded search was cut before a verdict. */
  status: "solved" | "unsolved" | "unknown";
  deadSlots: number[];
}
```

`canPlace` keeps its bounded ladder (40 candidates + 3 s wall clock) and maps the fill
result (amended after verification): `solved`→`solved`; `unsolved`+`reason:"dead-end"`
→`unsolved` (root inconsistency, cap-independent); `unsolved`+`reason:"exhausted"` with
`bounds.truncated === false`→`unsolved`; `unsolved`+`reason:"exhausted"` with
`bounds.truncated === true`→`unknown` (relative proof only — more honest than the
original blanket mapping, and it matches the v3 proof rule); `unsolved`+`reason:"budget"`
→`unknown`. Update the single call site
(`client/src/components/sidebars/Theme.vue:455`) and its copy so `unknown` renders as
"couldn't verify in time" (i18n keys — reuse the existing locale files' mechanism, add a
key in every locale the repo ships for that component) and never as "this word breaks the
grid". grep for `place-result` consumers before changing the shape.

## Phase 2 — deep tier (`auto-fill/src/deep-filler.ts`, new)

```ts
export const DEEP_TIERS: readonly number[]; // [40, 160, 640, Infinity]

export interface DeepOptions {
  priority?: Map<string, number>;
  maxNodes?: number;        // whole-search deterministic node budget, default Infinity
  timeBudgetMs?: number;    // interactive cut; hitting it → reason "budget"
  shouldStop?: () => boolean;
  lookahead?: boolean;
  transposition?: boolean;
  maxTranspositions?: number; // default from defaultTranspositionSize(slotCount)
  onProgress?: (p: FillProgress) => void;
  progressIntervalMs?: number;
  /** Ladder to use; default DEEP_TIERS. Tests may pass e.g. [Infinity]. */
  tiers?: readonly number[];
}

export interface DeepResult {
  status: "solved" | "unsolved";
  placements: Placement[];
  deadSlots: number[];
  blockedCells: BlockedCell[];
  /** null when solved. */
  reason: FillReason | null;
  /** Non-null only for reason "exhausted". */
  proof: "absolute" | "relative" | null;
  nodes: number;
  bounds: FillBounds;                          // bounds of the tier that produced the verdict
  tier: { index: number; maxCandidates: number };
}

export function defaultTranspositionSize(slotCount: number): number;
export class DeepFiller {
  constructor(dict: DictionaryIndex);
  search(cells: GridCell[][], rawSlots: RawSlot[], options?: DeepOptions): DeepResult;
}
```

Behaviour:

- Widening ladder: run tiers in order. A tier that returns `solved` ends the ladder
  (deep tier optimises for a verdict, not for quality). A tier that returns `dead-end`
  ends the ladder too (it is a root inconsistency, independent of the candidate cap).
  A tier that returns `exhausted` with `bounds.truncated === false` is a verdict and ends
  the ladder. Only `truncated` exhaustion and `budget` escalate to the next tier with the
  remaining node/time budget.
- Node-budget allocation: narrow tiers must not be able to eat the whole budget that the
  final complete tier needs. Split the remaining budget geometrically (document the rule
  you pick; e.g. narrow tier k gets `min(remaining, max(2_000, remaining >> (tiersLeft)))`)
  and always give the last/complete tier everything left.
- Deadlines/`shouldStop` are shared across tiers; a cut reports `budget` with the tier
  that was cut.
- `defaultTranspositionSize(slotCount)`: scale with the expected tree
  (slots × tier branching), clamped to a memory-sane ceiling, documented in a comment
  (the current fixed 4096-entry FIFO in `filler.ts` is the floor).
- Do not add new solver algorithms: this is a configuration + orchestration layer over
  `Filler`.
- Export from `auto-fill/src/index.ts`: `DeepFiller`, `DEEP_TIERS`,
  `defaultTranspositionSize`, types `DeepOptions`, `DeepResult`, and the new
  `FillReason`/`FillBounds`.

## Phase 3 — deep gate for the unblocking flow (`auto-fill/src/unblock.ts` + new module)

Keep `proposeUnblocks` and its `UnblockProposal` type exactly as they are (AC-3 tier,
`verify: "ac3"`). Add:

```ts
export type Edit =
  | { type: "clear-slot"; slotId: number; cells: { x: number; y: number }[] }
  | { type: "set-definition"; cell: { x: number; y: number } }
  | { type: "clear-definition"; cell: { x: number; y: number } }
  | { type: "move-definition"; from: { x: number; y: number }; to: { x: number; y: number } };

export interface UnblockSolution {
  edits: Edit[];                       // 1..maxEdits
  placements: Placement[];             // verified complete fill (evidence)
  quality: number;                     // solutionQuality(...) — 0 when no priority
  removedBlocks: { x: number; y: number }[];  // blocking squares the edit clears
  proof: "solved";
  /** Where the edit was seeded from: AC-3 diagnosis or the deep search's witness. */
  provenance: "ac3" | "search";
}

export interface ExploreOptions {
  priority?: Map<string, number>;
  maxEdits?: number;            // default 1
  beamWidth?: number;           // default 8 (only used when maxEdits > 1)
  maxNodesPerEdit?: number;     // deterministic per-candidate node budget, default 50_000
  timeBudgetMs?: number;        // whole-exploration budget, default none
  shouldStop?: () => boolean;
  verify?: "ac3" | "search";    // default "search"
  tiers?: readonly number[];    // forwarded to the deep tier (tests use [Infinity])
  onSolution?: (s: UnblockSolution) => void;
}

export function exploreUnblocks(
  dict: DictionaryIndex,
  cells: GridCell[][],
  rawSlots: RawSlot[],
  options?: ExploreOptions
): UnblockSolution[];
```

Rules:

1. Diagnose with `AC3Solver.solve()`. If `blockedCells` is non-empty, seed primitive
   edits from the diagnoses (clear-slot for pattern/clash, set-definition at the
   split/shorten candidates for length — reuse `definitionCandidates`; plus
   clear-definition/move-definition where they apply).
2. **AC-3-clean-but-unfillable fallback (§3 of the plan):** when the solve reports no
   blocked cells, run the deep tier **once on the original grid**. `solved` → return `[]`;
   `exhausted` → seed primitive edits from its `deadSlots` with `provenance: "search"`;
   `budget` → return `[]` (honest maybe, nothing to seed).
3. Verification: an edit is a Solution only when the deep tier returns `solved` **on the
   edited grid** (edits applied to a copy, slots recomputed like `unblock.ts` already
   does). `verify: "ac3"` keeps the cheap AC-3 gate (strictly fewer blocking squares, no
   new ones) and reports quality/placements only when a fill is found cheaply; keep it
   documented as non-verified (lower ranking tier, never labelled as proof).
4. Rank: fewest cells changed, then `quality` desc, then stable edit-key order.
   Dedupe by edit key (`type:arg,arg` strings). `onSolution` streams as solutions land.
5. `maxEdits > 1`: compose level-k survivors into level-k+1 sequences bounded by
   `beamWidth` and the budgets; no solution may repeat a primitive edit type/cell already
   in the sequence.
6. Deterministic: same inputs (and `maxNodesPerEdit`) must produce the same array order.

## Phase 4 — measurement harness (`auto-fill/bench/`)

Add `auto-fill/bench/deep.ts` (runnable with `npx tsx bench/deep.ts`) that loads the real
French dictionary the same way `tests/solver-reliability.test.ts` does
(`client/public/fr-fr.zip` → `dico.txt`), builds a handful of real grids, and reports per
grid: nodes, wall clock, tier that produced the verdict, verdict (`solved` / `exhausted`
absolute|relative / `budget`), and (when unsolved at a bounded budget) how the node count
scales as `maxNodes` doubles. Also add a small `tests/deep.bench.ts` vitest bench if it
stays fast (< 10 s) — otherwise keep measurement in `bench/deep.ts` only.
Write the measured numbers into `auto-fill/bench/DEEP-RESULTS.md` (new file, short table +
the pool-size conclusion it implies). Do **not** edit `.agents/plans/*.md`.

## Phase 5 + 6 — fan-out and split-root proof (library, `auto-fill/src/split-root.ts`)

Library-level, sync, deterministic, no browser dependencies:

```ts
export interface SplitRootJob {
  word: string;
  /** Grid with `word` written into the root slot. */
  cells: GridCell[][];
  rawSlots: RawSlot[];
}

export interface SplitRootPlan {
  rootSlotId: number;          // MRV-minimal domain among incomplete slots
  jobs: SplitRootJob[];
  /** Root-domain words deliberately not split into a job (0 = complete split). */
  omitted: number;
}

export interface SplitRootVerdict {
  status: "solved" | "unsolved";
  placements: Placement[];
  /** True only when every job was proven dead under complete bounds. */
  proven: boolean;
  reason: FillReason | null;
  proof: "absolute" | "relative" | null;
  nodes: number;
  jobs: { word: string; reason: FillReason; nodes: number; proven: boolean }[];
}

export function planSplitRoot(
  dict: DictionaryIndex,
  cells: GridCell[][],
  rawSlots: RawSlot[],
  options?: { rootSlotId?: number; maxJobs?: number }
): SplitRootPlan;

/** Merge per-job results in plan.jobs order (deterministic; pool order irrelevant). */
export function mergeSplitRoot(plan: SplitRootPlan, results: DeepResult[]): SplitRootVerdict;

/** Reference sequential implementation (pool size 1): plan + run + merge. */
export function proveUnfillable(
  dict: DictionaryIndex,
  cells: GridCell[][],
  rawSlots: RawSlot[],
  options?: DeepOptions & { rootSlotId?: number; maxJobs?: number }
): SplitRootVerdict;
```

Rules: a job is **conclusive** when it reports `exhausted` with `bounds.truncated === false`
**or** a root `dead-end` (a job's root dead-end is candidate-cap independent, so it is a
real proof of that subtree — on the AC-3-clean-unfillable fixture every root word
dead-ends at the root, which is exactly the case split-root exists for). A grid is
`proven` unsolvable only if **every** job is conclusive **and** `omitted === 0` **and**
no job was `budget`.
Per v3, `proof: "absolute"` iff every job's `!bounds.truncated` (a job's node *allowance*
that was never consumed does not weaken the proof); `"relative"` iff at least one job's
verdict rests on a truncated candidate list (then `proven` is `false`). Any `budget` job ⇒ `status: "unsolved"`,
`proven: false`, `proof: null`. A `solved` job ⇒ `status: "solved"` with its placements
(deterministic tiebreak: the first solved job in plan order).
Merge must be order-independent with respect to worker completion order (results are
given in plan order; sort tiebreaks fixed). A partial plan (`omitted > 0`) or missing job
results is **not** an interruption but the aggregate vocabulary has no "incomplete"
value, so it reports `reason: "budget"` with `proven: false`, `proof: null` — documented
in JSDoc as "inconclusive/incomplete", never as a cut.

**Plan-level verdicts (added so an already-decided grid costs no jobs):** `SplitRootPlan`
carries an optional `kind?: "split" | "dead" | "complete"` (absent ⇒ `"split"`), and
`planSplitRoot` always sets it from its own AC-3 solve:

- `"dead"` — the AC-3 solve reports a dead slot, i.e. the root state itself is
  inconsistent. `mergeSplitRoot` then returns
  `{status:"unsolved", proven:true, reason:"dead-end", proof:"absolute", nodes:0, jobs:[]}`
  (stray results ignored). **This is an explicit, documented exception to the v3
  "`proof` is only for `exhausted`" rule:** split-root's `proof` describes the strength of
  *the split's* conclusion, and a root dead-end is absolute (AC-3 only removes unsupported
  values, so an emptied Domain means no fill can exist).
- `"complete"` — no incomplete Slot in a plan derived from the grid: the verdict is
  `{status:"solved", placements: plan.fill, proven:false, reason:null, proof:null}`.
  Because `mergeSplitRoot` never sees the grid, `planSplitRoot` must carry the existing
  fill as an optional `fill?: Placement[]` (one Placement per slot, slot-id order).
- `"split"` — today's per-job logic. An **empty** `"split"` plan (e.g. a bogus explicit
  `rootSlotId`, or `maxJobs: 0`) stays inconclusive: `reason:"budget"`, `proven:false`,
  `proof:null`. An explicit `rootSlotId` pointing at an existing already-complete slot
  yields a one-job `"split"` plan, never `"complete"`.

Invariant, asserted over every verdict: `proven === (proof === "absolute")`, and
`status:"solved"` ⇒ `proven === false`.

**Shardable pipeline (added so a worker pool can fan out, per the plan's phase 5):**
`auto-fill` also exports `planUnblockEdits(dict, cells, rawSlots, options?)`
→ `UnblockCandidate[]` (diagnosis + AC-3-clean seeding + primitive seeding + AC-3
pre-filter + dedupe, all deterministic, plain JSON), `verifyUnblockCandidate(dict, cells,
rawSlots, candidate, options?)` → `UnblockSolution | null` (one deep search, `null`
unless `solved`), and `rankUnblockSolutions(solutions)` (the same dedupe + total order
`exploreUnblocks` applies). `exploreUnblocks` is implemented on top of them, so
`planUnblockEdits` + per-candidate `verifyUnblockCandidate` + `rankUnblockSolutions` must
reproduce its output exactly — that is the pool-disabled correctness guarantee. Compound
edits (`maxEdits > 1`) depend on verification feedback, so the client fans out level-1
only and falls back to a single-worker full `exploreUnblocks` for compounds.

## Phase 5 — client deep-search worker pool (`client/src/worker/`)

- New worker `client/src/worker/workers/deep.ts` that loads the dictionary the same way
  `workers/theme.ts` does (the dictionary message already sent by `worker/index.ts`) and
  answers `{ id, type: "deep", data }` messages by running `DeepFiller` (and the
  split-root / explore entry points) on the posted grid, replying with a plain-JSON
  result (no class instances, no BitSets). Reuse `buildRawSlots`/`toCells` helpers from
  `utils/theme.ts` (extract/share them if needed rather than duplicating).
- Pool manager in `client/src/worker/index.ts` (amended after phase-4 measurement and
  verification): `cap = hardwareConcurrency >= 8 ? 4 : 2`,
  `poolSize = Math.min(cap, Math.max(1, (navigator.hardwareConcurrency || 2) - 1))`
  — measured memory is ~125 MB per worker (56 MB heap + 69 MB typed arrays) and the pool's
  real win is *setup* fan-out (30–40 ms of fixed AC-3 per candidate edit), not deep-search
  node rate, so a 4-worker pool on a 4-core laptop would spend ~0.5 GB for nothing.
  Lazily created, each worker fed the dictionary, jobs sent with a stable id, responses
  merged deterministically (by plan index, never by completion order). **Correct at
  size 1.** When `typeof Worker === "undefined"` the pool **rejects with a documented
  error** instead of running `DeepFiller` on the calling thread — the dictionary lives only
  in workers, so a main-thread fallback would need a second 125 MB copy and is not viable
  (this supersedes the original "fall back to the calling thread" line). Expose it as
  `WorkerController` methods (`proveUnfillable(...)`, `exploreUnblocks(...)`,
  `cancelDeep()`) that resolve the merged result; do not change the click path
  (`canPlace`). No UI beyond the tri-state copy of phase 1 — adding buttons/panels is out
  of scope for this plan (unblocking.md phase 7).
- Latency (amended): the pool passes both a node bound and an interactive clock bound
  (`timeBudgetMs`, default 4 000 ms per split job / 1 500 ms per candidate edit), because
  the measurement shows wall clock, not nodes, is the binding constraint at 5 nodes/s. A
  clock cut is reported as `reason: "budget"` — it can never manufacture a verdict, though
  it does make the *set* of inconclusive results timing-dependent, which the plan allows
  for interactive use. `timeBudgetMs: Infinity` opts out and leaves the deterministic node
  budgets as the only bound.
- Memory: do not create the pool eagerly on app start; create on first deep request, cap
  as above, and document the per-worker dictionary cost in a comment.

## Style / process rules for every agent

- Read each file before editing it; prefer minimal, surgical diffs; match surrounding
  style and comment density (auto-fill `src/` uses double quotes, no semicolon-free
  style drift; existing tests use both — match the file you edit).
- No new dependencies. No `any` in new public types (internal `any` allowed only where
  unavoidable and commented). `auto-fill/tsconfig.json` has `noUnusedLocals`,
  `noUnusedParameters`, `erasableSyntaxOnly`, `verbatimModuleSyntax` — new code must
  type-check under it.
- Update `auto-fill/src/index.ts` exports for every new public symbol.
- Add the new vocabulary to `GLOSSARY.md` (Edit, Solution, Proposal, Proof, Deep tier) —
  one agent owns that file to avoid conflicts (see assignments).
- Keep JSDoc on public API explaining *proof scope* (absolute vs relative vs budget).
- Run before reporting: `cd auto-fill && npx tsc --noEmit && npx vitest run`. For client
  work: `cd client && npx vue-tsc --noEmit 2>&1 | grep -c "error TS"` must stay `<= 93`
  and the four files listed above must be clean, plus `npx vite build --mode testing`
  succeeds if you touched worker bundles.
- Report back concisely: files changed, exported API, what you verified, anything the
  spec left ambiguous, and any deviation (with reason).
