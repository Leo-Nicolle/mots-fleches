# Making the fill solver faster

Status: proposal · owner: none · feeds: [`autocomplete.md`](./autocomplete.md)

## Measure first

`auto-fill/src/benchmark.ts` measures `DictionaryIndex` build, `AC3Solver.solve`,
`AC3Solver.suggest`, and `BitSet` micro-ops — but **not** the things that now
actually run in production: `Filler.fill`, and the per-candidate
`placementScore` / `canPlace` loops in `client/src/worker/utils/theme.ts`.

Step 0 of any optimization: add a profile harness over a real locale dictionary
(`client/public/fr-fr.zip` → `dico.txt`) and real grids that records, for a full
`resolveTheme` and a `canPlace` call:

- time in `buildGraph`, `solve`, `suggest`, `getDomainSize`, `forEachBit`;
- number of AC-3 passes per `resolveTheme` (currently **up to 200** — one per
  theme candidate — plus the analysis pass) and per click (one full `Filler.fill`);
- allocations (each `placementScore`/`canPlace` rebuilds the graph and copies the
  grid via `toCells`).

Do not optimize before this exists.

## The dominant inefficiency today

`resolveTheme` and `canPlace` are written for correctness, not reuse:

- `placementScore` = simulate a word → **full AC-3 from scratch** → sum domains.
- `canPlace` = simulate a word → **full `Filler.fill`** (bounded 3s).
- These run once *per candidate* (and once per click), each re-running
  propagation over the whole grid when only one slot changed.

So the highest-ROI work is not "make bitset ops faster" — it is "stop recomputing
the whole grid for every candidate".

## Optimizations, ranked by expected ROI

### A. Incremental AC-3 (do first)

When one slot's word changes, only the slots reachable from it need re-revision.
Keep the constraint graph + domains, and re-enqueue only the affected arcs
instead of calling `buildGraph` + `solve` from zero. This collapses the 200
per-candidate passes into ~1 propagation.

- Surface: `AC3Solver` gains `setWord(slotId, word)` / `revert()` that updates the
  domain and re-runs AC-3 locally.
- `placementScore` and `canPlace` then share one solver instance and one graph.

### B. Transposition table (biggest win for backtracking)

The backtracking search re-explores the same partial fill states many times. A
transposition table keyed by the *pattern* (the current fill string — the old
heatmap engine already hashes grids this way: `getHash` → `cachedResult`, LRU 250
in `client/src/worker/utils/heatmap.ts`) stores, per state:

- dead-end flag (never re-explore a proven-dead subtree);
- best placement found / best solution quality from that state.

This is a cache the user explicitly asked about, and it converts `Filler` from
exponential re-search toward memoized search.

### C. Batched candidate scoring

Compute `placementScore` for all theme candidates in **one** propagation pass,
not N passes. With (A) this is nearly free: place each candidate on a scratch
copy of the *changed* slots, read the resulting domain sizes, revert. The 200
passes become one pass plus 200 cheap deltas.

### D. Better ordering heuristics

- Variable ordering: MRV is already used; add a **degree** tiebreak (more
  crossings first), which reduces the branching factor early.
- Value ordering: freedom is used; add theme relevance as a tiebreak and a small
  **lookahead** (reject a candidate if it empties a neighbor's domain), which the
  full `canPlace` already does per-word — move that insight into the search.

### E. WebAssembly (pragmatic 2–10×, easier than WebGPU)

The solver core (`BitSet` + `AC3Solver` + `Filler`) is pure integer computation
with no DOM. Port it to Rust/C and compile to WASM with SIMD. This is more
portable, more predictable, and much simpler to ship than WebGPU, and it removes
JS GC/`forEachBit` overhead. Keep the JS API (`DictionaryIndex`/`Filler`) as the
binding layer so `theme.ts` barely changes.

### F. Web Workers — search parallelism (the realistic "heavy parallelisation")

Backtracking is irregular, but *branch-level* parallelism is easy: split the root
slot's candidates across N workers, each runs the same bounded fill on its
subtree, and the coordinator keeps the best solution (branch-and-bound with a
shared incumbent). The theme worker already exists in
`client/src/worker/index.ts`; fan out to N `theme` workers.

- This scales with CPU cores and needs no GPU.
- Combine with (B): share the transposition table via a `SharedArrayBuffer` or
  keep per-worker tables and merge best-solutions (simpler, lower sync cost).

### G. WebGPU (do last, with a trigger condition)

The user proposed heavy GPU parallelisation. Assess it honestly:

- `BitSet` AND/OR/popcount are already µs-scale (`benchmark.ts`). The bottleneck
  is **search-tree size**, not bitset arithmetic.
- Shipping the dictionary bitsets to the GPU and back costs multi-MB transfers
  that will dominate small-grid solves.
- WebGPU is a good fit *only* if profiling shows AC-3 `revise` (which does
  `popcountAnd` + `hasOverlap` over many arcs) is >~40% of time — then batch all
  arcs into one GPU dispatch. Otherwise it is premature.

Trigger: after A–F, re-profile; if `revise` dominates, prototype a compute shader
for the arc batch and measure end-to-end including upload.

### H. Dictionary index compression

`letterAt[length][pos][26]` is memory-heavy. A per-position sorted word-list or a
compressed `BitSet` (run-length / hybrid) improves cache locality for `getWords` /
`suggest`. Lower priority unless profiling shows index lookups are hot.

## Caching summary (the explicit ask)

| What | Key | Invalidate | Win |
|---|---|---|---|
| AC-3 domains | grid pattern hash | any cell change | (A) |
| Transposition | fill-state pattern | never (immutable states) | (B) |
| Candidate scores | (pattern, word, slot) | any change | (C) |
| Dictionary index | locale | locale change | one-time build |

Reuse the existing LRU approach from `heatmap.ts` (size ~250–1000) for the small
caches; the transposition table needs its own sizing because it can grow with
search depth.

## Recommended roadmap

1. Profile harness over real dictionary + grids (Step 0).
2. (A) incremental AC-3 + (C) batched scoring — removes the 200× pass waste.
3. (D) ordering heuristics + (B) transposition table — makes backtracking far
   more reliable per unit time.
4. (F) Web Workers search parallelism — scale across cores for "deepen" mode.
5. (E) WASM core — flat speedup of the remaining hot loops.
6. (G) WebGPU — only if profiling after 2–5 still shows `revise` as the hotspot.

This ordering front-loads the changes that also make `autocomplete.md`'s
"deeper = more reliable" goal cheap, which is the whole point.
