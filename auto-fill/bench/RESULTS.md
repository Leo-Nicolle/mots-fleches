# Solver performance — implementation notes & measurements

Plan: `.agents/plans/solver-performance.md`. All timings from
`auto-fill/bench/profile.ts` over the real dictionaries in `client/public/`
(`dico.txt`), on deterministic grids (seed 12345). Run the matrix with
`scripts/perf-suite.sh`.

## What changed

- **Step 0 harness** — `auto-fill/bench/profile.ts` + `scripts/perf-suite.sh`.
  Measures `buildGraph` / `solve` / `suggest` / `getDomainSize` / `forEachBit`,
  `Filler.fill`, and both the old per-candidate scoring (naive full AC-3) and
  the new batched scoring.
- **(A) Incremental AC-3** — `AC3Solver.setWord` / `revert` run a *local*
  propagation and roll back only the domains that changed (transaction log).
- **(C) Batched scoring** — `scorePlacements` (new `auto-fill/src/scoring.ts`)
  scores N candidates with **one** graph + one initial pass + N cheap deltas.
  `resolveTheme` now uses it (and reuses its already-built solver) instead of
  one full AC-3 per candidate.
- **(B) Transposition table** — `Filler` memoizes proven-dead fill states
  (pattern hash, FIFO-bounded) so it never re-explores a dead subtree.
- **(D) Ordering** — MRV tie-breaks by **degree** (more crossings first);
  `suggest` already does the cheap per-crossing lookahead, and a deeper
  `setWord`-based lookahead is opt-in (`lookahead: true`).
- `Filler` keeps **one** solver/graph and advances/rolls back incrementally
  instead of rebuilding the graph + deep-copying the grid per node.
- **`revise` hot loop** — hybrid sparse/dense path with a per-length scratch
  `BitSet`: no per-arc allocation, and sparse sources (the incremental path)
  skip the 26 full-width scans.

## Before → after (empty grids, seed 12345)

| case | metric | before | after |
|---|---|---|---|
| 8×8 fr | `Filler.fill` | 1359 ms (solved) | **~180–260 ms (solved)** |
| 8×8 fr | per-candidate score | 83.9 ms × 98 | **~5 ms × 98** |
| 13×13 fr | per-candidate score | 264 ms × 102 | **~28 ms × 102** |
| 13×13 en | per-candidate score | 548 ms × 200 | **~16 ms × 200** |
| 13×13 fr | `Filler.fill` (3 s bound) | 11 placements | 31 placements |

The 200-pass `resolveTheme` waste is gone: candidate scoring now costs **1
buildGraph** instead of **200**, and `Filler.fill` no longer rebuilds the graph
per search node.

## Agent-loop feedback (and what changed)

A loop of performance-review agents ran the harness across locales × sizes ×
prefill and reported per-case numbers plus one concrete recommendation each.
Consensus finding: the incremental path was dominated by `AC3Solver.revise`
allocating a full-width `BitSet` and doing 26 full-width scans **per arc**.

Response: rewrote `revise` to a sparse/dense hybrid with a reused scratch
buffer (no allocation; sparse sources drive the mask from the few live letters).
An intermediate "iterate live domains" rewrite regressed large grids (string
`charCodeAt` over full domains), so the hybrid keeps the dense 26-scan path for
large domains and only walks live bits for small ones.

## Open items / next candidates (not yet done)

- `revise` memoization: cache the per-(slot, position) supported-letter mask
  keyed by a slot domain version, so an unchanged source skips the recompute
  and the cascade terminates earlier (biggest remaining lever for large grids).
- Checkpoint cloning in `propagate` could store only cleared-bit deltas instead
  of full domain clones.
- Empty 13×13/20×20 grids still don't complete inside the 3 s `canPlace` bound
  — expected for hard searches; (F) Web-Worker search parallelism and (E) WASM
  are the roadmap next steps.
- `resolveTheme` still computes `toCells(grid)` twice (cheap); could pass the
  cell array through.
