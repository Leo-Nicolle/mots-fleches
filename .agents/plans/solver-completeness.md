# Deep search when it matters: approximate interactive, exact for unblocking

Status: proposal · owner: none · feeds: [`unblocking.md`](./unblocking.md) · builds on:
`auto-fill/src/filler.ts` (bounded `Filler`), `auto-fill/src/anytime-filler.ts` (tiers),
`client/src/worker/` (worker infrastructure)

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
