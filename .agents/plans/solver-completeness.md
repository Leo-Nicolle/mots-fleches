# Deep search when it matters: approximate interactive, exact for unblocking

Status: **implemented** (phases 1–6; phase 7 not adopted on measurement; phase 8 closed) ·
owner: none · feeds: [`unblocking.md`](./unblocking.md) · builds on:
`auto-fill/src/filler.ts` (bounded `Filler`), `auto-fill/src/anytime-filler.ts` (tiers),
`client/src/worker/` (worker infrastructure) · see **Implementation status** at the end of
this file

## The problem

Today every fill is **bounded**: `Filler.fill` tries at most `maxCandidates` words per
slot (`filler.ts:115`, default 60; `finishGrid`/`canPlace` pass 40) and aborts on
`shouldStop` (`filler.ts:290-292`; `canPlace` gives it 3 s, `theme.ts:381-387`). Both
are *incompleteness* knobs, not speed knobs: `suggest()` already scans and sorts the
whole domain, and the cap only limits which sorted candidates get *tried*
(`ac3-solver.ts:668-695`). The cost of the cap is nodes, not per-node work.

The consequence is that a fill can be reported **unsolvable** when it is merely
*unproven*: bounded search misses a complete fill, and the failure looks identical to a
true dead end (`filler.ts:214-218` collapses both). And, separately, a grid can be
AC-3-clean yet unfillable (cyclic crossing contradictions — see the worked 3×3
example below), in which case there is no AC-3 diagnosis at all, only a search.

## The decision

Rather than make everything exact (exponential in the worst case, and `canPlace` runs
on every click), split into **two regimes** and be explicit about it:

| Regime | Where | Search | Promise |
|---|---|---|---|
| **Approximate** (interactive) | `resolveTheme`, `nextPlacement`, `canPlace`, `finishGrid`, `deepenGrid` | bounded ladder, unchanged | "here is a fill / a next word / a best-so-far"; never "impossible" |
| **Deep** (decision) | every candidate in the unblocking search gate; an explicit "prove it" action | complete search, budgeted, in a worker | solved, **proven** dead (`exhausted`), or explicitly `budget` |

The general path stays approximate by design — that is fine because it makes no
correctness claim. Only the unblocking flow (and an explicit proof request) may say
"this grid cannot be filled", and that answer comes from the deep tier, not the click
path.

## 1. The status contract (do this first)

Every fill result must carry its epistemic status, so nothing downstream can present a
budget cutoff as a verdict:

```ts
type FillStatus =
  | { status: "solved"; placements: Placement[] }
  | { status: "unsolved";
      placements: [];
      deadSlots: number[];
      blockedCells: BlockedCell[];
      reason: "dead-end" | "exhausted" | "budget" };
```

- `dead-end` — a slot's domain emptied at some node: the edit/search did not unblock
  it (or introduced a new block).
- `exhausted` — the search tree was fully explored **within the configured cap and
  ordering**: no truncation and no early stop ⇒ a proof; otherwise a proof *relative to
  the cap* (name the cap in the field/docs so it is never overclaimed).
- `budget` — interrupted; **inconclusive**, keep as an informative "maybe" only.

For the click path, `canPlace` becomes tri-state (`solved | unsolved | unknown`) so the
UI can say "couldn't verify in time" instead of "this word kills the grid". Tests use a
**deterministic node budget** (`maxNodes`) rather than wall-clock, so results are
reproducible; wall-clock budgets stay for interactive use only.

## 2. The deep tier

A complete-search configuration of the existing engine — no new solver algorithms:

- **Widening ladder** (`anytime-filler.ts` already has the skeleton, `DEFAULT_TIERS`):
  start narrow, grow the per-slot cap tier by tier; when a tier reaches the complete
  setting (`maxCandidates: Infinity`, no `shouldStop`), later runs can *prove*
  (`exhausted`). Report which tier produced the verdict.
- **Budget, not abort**: the deep tier is bounded by a node budget (`maxNodes`) or an
  interrupt, and reports `budget` when cut — the only word that means "don't know".
- **Transposition sizing**: the 4096-entry FIFO (`filler.ts:125`) was sized for small
  searches; a deep tier needs `maxTranspositions` scaled with the expected tree
  (depth × branching), or dead subtrees are re-explored.
- **Optional after measurement**: restarts with randomized value order, and
  `lookahead` on/off per grid — both are sound; measure before adopting.
- **Proof semantics, stated once in the API docs**: `exhausted` is absolute only when
  the search was truly unbounded (no cap truncation, no `shouldStop`); otherwise say
  "proven unsolvable up to N candidates/ordering".

## 3. Where deep is used — and where not

- **Deep only:** `exploreUnblocks`' candidate gate (`unblocking.md`), and one explicit
  "prove the grid is unfillable" action for diagnosis.
- **AC-3-clean-but-unfillable:** when `solve()` reports no blocked cells, there is
  nothing to seed an edit from (`blockedCells` is empty by construction —
  `ac3-solver.ts:753`). The unblocking flow therefore runs the deep tier once on the
  original grid: if it reports `exhausted`, the search's `deadSlots` become the seed
  (marked `provenance: "search"`). Without this, the search-verified tier skips exactly
  the case it exists for. Worked example: a 3×3 block with F, G, A typed in has AC-3
  domains `top={ILE,IPE,PLA}, bottom={SAI,TAO}, right={AGI,EGO}, …` — every crossing has
  a compatible pair, yet an exhaustive search proves no fill exists.
- **Never deep:** `resolveTheme`/`nextPlacement`/`canPlace` — they run while the user is
  typing or clicking; they keep the bounded ladder and only ever say "unknown".

## 4. Search quality before throughput

Before spending cores, make each node count. Cheap, sound, high-ROI:

- ordering: MRV + degree is in place; add the cheap per-crossing support lookahead
  already used by `suggest`, and (optional) a dead-end-first tiebreak;
- restarts with randomized equal-score ordering — standard for irregular backtracking,
  often a bigger win than a 4× core multiplier;
- transposition-table sizing (§2).

Measure the deep tier's node counts on real French grids *before* choosing the worker
pool size — the pool multiplies nodes/sec, it does not shrink the tree.

## 5. Parallelism: a worker pool for the deep tier only

Two genuinely parallel roles, and one that stays out of scope:

- **Fan-out per candidate edit (primary).** Every candidate in `exploreUnblocks` is an
  independent subproblem; run them on a pool with one deep search each and merge
  deterministically (fixed sort by edit key). N workers × per-edit budget = N× deeper
  searches at the same latency, which is exactly what turns "budget → maybe" into
  "exhausted → proof".
- **Split-root proof (secondary).** Split the root slot's candidates across workers;
  each proves its subtree dead or finds a solution. A grid is *proven* unsolvable only
  if every worker reports `exhausted` (each within its own budget) — that is how a
  complete verdict becomes interactive-latency-plausible.
- **Not parallel:** the click path (`canPlace`) and the theme candidate list: too small
  to amortize worker messaging.

Costs to manage, not to ignore:

- **Memory ×N.** Each worker builds its own `DictionaryIndex` from ~461k words
  (`workers/theme.ts:26-35`); 4 workers already pay this. Cap the pool, or share
  read-only letter tables via `SharedArrayBuffer` — COOP/COEP is already configured
  (`nginx-proxy.conf:28-29`, `client/vite.config.ts:27-28`, and the
  `crossOriginIsolated` path in `worker/index.ts:61-71`), but verify dev and prod agree.
- **Determinism.** Merge order and tiebreaks fixed; node budgets, not clocks, for the
  proofs used in tests.
- **Mobile.** Core count varies; pool size = min(4, hardwareConcurrency − 1) initially,
  and the deep tier must remain correct at size 1.

## 6. WebGPU

Not in this plan. The bottleneck is search-tree size, not bitset arithmetic (see
`solver-performance.md` §G); uploads/sync would dominate. Keep the existing trigger:
only if profiling shows `revise` dominating after the heap of cheap wins.

## Phases

1. **Contract** — `FillResult.reason`, tri-state `canPlace`, deterministic `maxNodes`
   for tests, docs for proof scope. (Also unblocks `unblocking.md` phase 1.)
2. **Deep tier** — complete-search configuration + ladder + transposition sizing;
   unit tests assert `dead-end` vs `exhausted` vs `budget` on crafted grids, including
   the AC-3-clean-unsolvable example.
3. **Wire the unblocking gate** — `exploreUnblocks` candidates run through the deep
   tier, with the AC-3-clean seeding described in §3 (see `unblocking.md` phases 2–4).
4. **Measure** — node counts and wall-clock of deep searches on real grids (and on the
   real dictionary), so the pool size and per-edit budget are chosen from data.
5. **Fan-out pool** — per-candidate deep searches across workers; deterministic merge;
   pool-disabled path still correct.
6. **Split-root proof mode** — "prove this grid cannot be filled" across workers; only
   for the explicit proof action and for the unblocking gate's diagnosis step.
7. **Quality tweaks** — restarts / lookahead / ordering, only if phase 4 shows the tree
   (not the cores) is the limiter.
8. **WebGPU** — only with the §6 trigger met; otherwise close this line.

## Risks / open questions

- **Exponential worst case** — completeness is not a constant-time promise; deep tiers
  are budgeted and always report `budget` when cut. The product promise is "verified or
  honestly unknown", never "fast proof".
- **Proof honesty** — `exhausted` means different things with and without a cap; the
  result type and UI copy must say which. Never map `budget` to "unsolvable".
- **Determinism** — clock budgets make the result set timing-dependent; proofs used for
  tests and for "unsolvable" claims run on node budgets or unbounded search.
- **Worker memory** — the dictionary is ~461k words per worker; measure before growing
  the pool, prefer the SAB path only if dev/prod headers match.
- **Proof of the *whole* grid across workers** — split-root proves "no solution under
  this root candidate ordering"; that is a genuine proof of unsolvability provided each
  worker's subtree search is itself complete (no cap truncation), which is the same
  honesty rule as §2.
- **UI copy** — "couldn't verify in time" (unknown) and "no fill exists" (proven) are
  different messages and must not be conflated by the client (phase 7 of
  `unblocking.md`, or the theme UI).

---

## Implementation status (landed)

Phases 1–6 are implemented and verified; phase 7 was not adopted because the phase-4
measurement does not support it, and phase 8 is closed without a trigger. Test counts:
**173** library tests (13 files) and **117** client unit tests (20 files); the library
suite runs in ~5 s and is deterministic (two identical runs).

### Phase 1 — status contract
- `auto-fill/src/filler.ts`: `FillReason` (`dead-end | exhausted | budget`), `FillBounds`
  (`maxCandidates`, `maxNodes`, `truncated`), `FillResult` carrying `reason`/`nodes`/
  `bounds` on both branches, and `FillOptions.maxNodes` (`0` = don't search). Truncation is
  detected by asking `suggest` for `maxCandidates + 1` words; the precedence is root
  dead-end → `dead-end`, otherwise a cut → `budget`, otherwise full exploration →
  `exhausted`. The `deadSlots` witness also records slots emptied by a pruned `setWord`, so
  an AC-3-clean-but-unfillable grid yields a usable seed instead of `[]`.
- `auto-fill/src/anytime-filler.ts`: `AnytimeResult.reason` (`null` when solved), `nodes`,
  `bounds` (the caps the answer was read under) and `verdict`. Two invariants keep the
  ladder honest: **a conclusive rung outranks a later cut** (a `dead-end`, or an
  `exhausted` whose `bounds.truncated === false`, is reported with that rung's witness even
  if a wider rung later ran out of budget), and **`verdict !== null` ⇒ the run concluded**
  (a truncated exhaustion and a plain cut leave it `null`), so `reason` + `bounds.truncated`
  are enough to tell a proof from a maybe. `timeBudgetMs: 0` is a deterministic cut.
- `client/src/worker/utils/theme.ts`: `PlaceStatus`/`placeStatus` tri-state, truncation
  aware — a truncated exhaustion is `unknown`, not "impossible". `canPlace` stays the
  approximate tier (40 candidates, 3 s wall clock).
- `Theme.vue` + fr/en/es: a separate, muted "couldn't verify within the interactive limits"
  message; the dead-end copy is reserved for `"unsolved"`. `deepenGrid` now forwards
  `reason`, so a clock cut is no longer rendered as a dead end.

### Phase 2 — deep tier
`auto-fill/src/deep-filler.ts`: `DEEP_TIERS = [40, 160, 640, Infinity]`; a ladder that ends
on `solved`, on `dead-end` (cap-independent) or on an **untruncated** `exhausted`, and
escalates only a truncated exhaustion or a `budget` cut, giving each rung a geometric share
of the remaining node budget so a narrow probe cannot starve the complete rung. `proof` is
`"absolute"` iff `reason === "exhausted" && !bounds.truncated` (a cap that never bound, or
a node allowance never consumed, does not weaken a proof); `tier`/`bounds` name the rung
that produced the verdict. `defaultTranspositionSize` scales with slot count between the
`Filler`'s 4096-entry floor and a 32768 memory ceiling.

### Phase 3 — the deep gate
`auto-fill/src/unblock.ts`: AC-3 diagnosis → primitive seeds → AC-3 pre-filter (at least one
fewer blocking square, no new ones) → **deep gate** on the edited grid; only a `solved`
search becomes an `UnblockSolution`, carrying its fill, `quality`, `removedBlocks` and
`provenance` (`ac3` or `search`). AC-3-clean grids run the deep tier once on the original
grid and seed from its `deadSlots` witness (`provenance: "search"`) — on the plan's own
3×3 example that produces `set-definition(1,1)` with a verified fill. Edits that strand a
white square outside any Slot are rejected. The pipeline is also exported as
`planUnblockEdits` / `verifyUnblockCandidate` / `rankUnblockSolutions` so a worker pool can
shard candidates; `exploreUnblocks` is that pipeline plus compound (beam-composed) edits,
and the sharded path reproduces it byte-for-byte.

### Phase 4 — measurement
`auto-fill/bench/deep.ts` + `bench/DEEP-RESULTS.md`, real dictionary (460 430 words) and 58
real published grids from `client/public/debug-db-8.json`. Headline numbers: filling a
13×10 is greedy (39 node commits for 41 slots; 156 for a 26×20's 159), a real
AC-3-clean-but-unfillable 10×10 is refuted in **4 nodes**, per-node cost is domain-width
bound (5–160 nodes/s), so a proof on a wide-open grid is out of reach of any interactive
budget (10⁴ nodes ≈ 75 s, 10⁶ ≈ 2 h). The dominant interactive cost is the per-edit initial
AC-3 (30–40 ms; a 41-edit gate workload is 1.6 s sequentially), and one worker costs
≈125 MB.

### Phases 5 + 6 — pool and split-root proof
Library `auto-fill/src/split-root.ts`: `planSplitRoot` (MRV root slot, word-ascending jobs,
`maxJobs`/`omitted`, and plan verdicts `kind: "dead" | "complete" | "split"` so an AC-3-dead
or already-complete grid needs no jobs), per-job `DeepFiller`, `mergeSplitRoot` (proven only
when every job is conclusive, nothing was omitted and no job was cut; a solved verdict's
`placements` fill the **input** grid with the root word first, and name `winningJobIndex`/
`winningWord`) and `proveUnfillable` (stops at the first solved job).

Client: `deep-protocol.ts`, `deep-pool.ts`, `workers/deep.ts` and
`WorkerController.proveUnfillable/exploreUnblocks/cancelDeep`. The pool is created lazily,
sized `min(8+ cores ? 4 : 2, max(1, cores - 1))` (measured ≈125 MB/worker; the win is
fan-out over cheap edits, not a single proof), replays the dictionary on locale change, and
merges by plan index so completion order cannot change a verdict. The pool's defaults are
always finite (`maxNodes` 20 000 per job, `maxNodesPerEdit` 2 000, `timeBudgetMs` 4 000 per
job and 1 500 per edit — a clock cut is reported as `budget`, never as a verdict — and
`maxJobs` 512, whose `omitted > 0` makes any verdict honestly unproven); the library API
itself still accepts `Infinity`, documented there as "hangs instead of answering don't
know", so a caller opting out owns that choice. `cancelDeep()` terminates
the pool and rejects in-flight work, since a worker search is otherwise uninterruptible.

### Phase 7 — not adopted, and the measurement says that is right
`lookahead` is off by default (identical node counts, ~20 % slower per node); resizing the
transposition table above the default changes nothing (131 072 is slower), although keeping
it **on** matters (+67 % nodes when off); restarts were not implemented because the
measurement points at per-node cost and per-edit setup, which restarts do not change.

### Phase 8 — closed
No WebGPU trigger: the bottleneck is search-tree size and the per-node `suggest` ranking,
not bitset arithmetic.

### What this plan's text needs correcting
- §2's transposition-sizing premise is unsupported by the measurement: the sizing survives
  as a memory/no-regression bound, not as a speed win.
- §2/§5's "a wider pool rescues a hard proof" does not hold — on wide-domain grids the tree
  is out of reach at any pool size; the pool pays off on fan-out over many cheap edits.
- §4's `lookahead` is not a win, and the plan missed the dominant interactive cost: the
  per-edit initial AC-3. Reusing one `AC3Solver` per base grid is therefore the biggest
  remaining lever (`unblocking.md` "Search reuse").

### Deliberate deviations from the original wording
`proof` is decided by *actual* truncation rather than by the configured cap; a split job's
root `dead-end` is conclusive; `kind` plan verdicts short-circuit dead/complete grids; clocks
exist only in the client layer (library proofs use node budgets); the pool has no
main-thread fallback (the dictionary lives in workers) and sizes 2/4 rather than
`min(4, cores - 1)`; the tri-state mapping treats a truncated exhaustion as `unknown`.

### Left for later
`unblocking.md` phases 3–7 (proposal surface, compound-edit UI, client wiring) — this plan
only defines the shape; solver reuse/warm start per base grid; carrying theme `priority`
across `postMessage` (needs an entries array); browser E2E for the deep pool (unit-tested,
not yet consumed by any UI).
