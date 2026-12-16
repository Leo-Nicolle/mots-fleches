# Deep tier on real French grids — measured

Phase 4 of `.agents/plans/solver-completeness.md` ("measure before choosing the
worker-pool size and the per-edit budget"). Contract:
`.agents/tmp/solver-completeness-spec.md`. Harness: `auto-fill/bench/deep.ts`.

## Reproduce

```bash
cd auto-fill
./node_modules/.bin/esbuild bench/deep.ts --bundle --platform=node \
    --format=esm --outfile=bench/.deep.mjs && node bench/.deep.mjs
rm -f bench/.deep.mjs          # scratch artifact, not tracked
```

(`tsx` is unavailable here and `/tmp` is not writable, so the script is bundled
to a scratch `.mjs` first — the same recipe `bench/profile.ts` uses.) Runtime
≈ 6 min; `DEEP_QUICK=1` runs only the grid+verdict tables.

**Machine** (`host:` line of the output): linux/x64, **14 CPUs**, node v22.22.1.
The box was *loaded* during the run (load average ≈ 13 on 14 cores), so every
wall-clock number below is inflated and noisy — two consecutive runs of the same
case differed by up to ~2× (e.g. `easy-empty-complete` 336 ms vs 243 ms,
`hard-two-words` 254 vs 299 nodes), so the nodes/s column is a **lower bound**.

Determinism, precisely: a run that *reaches a verdict* returns the same node
count every time (39 / 0 / 126 / 156 / 4 / 1 nodes were identical across runs —
those are the reproducible numbers). A run that ends `budget` because the
**wall-clock cap** fired reports however many nodes the machine managed, so its
node count is a property of the host, not of the tree — which is exactly why the
spec forbids clock budgets for proofs.

**Dictionary**: the real one — `client/public/fr-fr.zip` → `dico.txt`, loaded
the way `tests/solver-reliability.test.ts` does: **460 430 words**, 1.1 s to
index. Per-worker cost ≈ **56 MB heap + 69 MB typed arrays ≈ 125 MB** (section 7
of the output).

## Grids used (and where they come from)

`client/public/debug-db-8.json` — a database dump that ships with the client,
58 real published French mots-fléchés grids: "Mots Flex 2" n°01–n°51 (13×10),
"Médor" 10×13 and 10×15, one hand-made 26×20, two 10×10 scratch grids. Every
grid is a definition-cell layout — `definition: true` cells interrupt the runs —
so slots are 2–13 letters (one 20-letter outlier on the 26×20 grid) and the
definitions sit between them, exactly like the product's grids. Most grids carry
their **published solution** in `cell.text`.

| case | grid | layout | how the letters were produced | purpose |
|---|---|---|---|---|
| `easy-empty` | Mots Flex 2 – n°17 | 13×10, 41 slots | nothing typed | easy/solvable, default ladder |
| `easy-empty-complete` | same | same | same | ladder rung 0 vs complete tier |
| `published-solution` | same | same | the published solution (3 of its 41 words are **not** in `fr-fr.zip`) | dead-end verdict, 0 nodes |
| `hard-published-15` | same | same | 15% of the published letters typed (seeded) | AC-3-clean, real backtracking, solvable |
| `hard-two-words` | same | same | 2 crossing-consistent dictionary words placed (DEVRAS, MOB) | AC-3-clean, wide open domains, no verdict reachable |
| `large-26x20-empty` | Léo | 26×20, 159 slots | nothing typed | biggest real grid |
| `large-26x20-25pct` | Léo | same | 25% of a known-good fill typed (seeded) — fillable by construction | tight domains, huge tree |
| `ac3clean-unfillable` | Nouvelle Grille | 10×10, 35 slots | 4 consistent words placed (RI, XI, EBE, RAMIN) | **AC-3 clean, no fill exists** |
| `ac3clean-relative-cap` | same | same | same, on a 1-candidate tier | truncated exhaustion ⇒ *relative* proof |

All constructions are seeded (mulberry32) and therefore reproducible. The
"typed letters" prefills are the realistic user-typing scenario; the AC-3-clean
unfillable grid was found by placing random crossing-consistent words until
AC-3 stayed clean and the deep tier refuted the grid.

## 1. Verdicts

| case | status | reason | proof | tier | nodes | ms | nodes/s | deadSlots |
|---|---|---|---|---|---|---|---|---|
| `easy-empty` | solved | — | — | 0@40 | 39 | 294 | 133 | 0 |
| `easy-empty-complete` | solved | — | — | 0@∞ | 39 | 336 | 116 | 0 |
| `published-solution` | unsolved | `dead-end` | null | 0@40 | 0 | 30 | — | 41 |
| `hard-published-15` | solved | — | — | 0@∞ | 126 | 5760 | 21.9 | 0 |
| `hard-two-words` | unsolved | `budget` (cut) | null | 0@∞ | 254 | 45 005 | 5.6 | 41 |
| `large-26x20-empty` | solved | — | — | 0@∞ | 156 | 941 | 166 | 0 |
| `large-26x20-25pct` | unsolved | `budget` (cut) | null | 0@∞ | 3 881 | 45 004 | 86 | 159 |
| `ac3clean-unfillable` | unsolved | `exhausted` | **absolute** | 0@∞ | **4** | 262 | 15 | 35 |
| `ac3clean-relative-cap` | unsolved | `exhausted` | **relative** | 0@1 | 1 | 105 | 9.5 | 35 |

Two rows were **cut short** by the harness's wall-clock safety cap (45 s) and
are reported as `budget` — never as proofs, per the spec.

The last two rows are the ones the plan asks for (§3): a grid whose AC-3 domains
are all non-empty and yet no complete fill exists, **with the real dictionary**.
Its proof costs 4 nodes. On a 1-candidate tier the same grid is `exhausted` with
`proof: "relative"` and `bounds.truncated` set — the status contract behaves as
specified.

## 2. Scale study (`tiers: [Infinity]`, complete tier only)

Wide domains — `hard-two-words` (mean slot domain 5 444):

| maxNodes | status | nodes reached | ms | nodes/s | ended by |
|---|---|---|---|---|---|
| 1e3 | unsolved | 109 | 20 007 | 5.4 | wall cap |
| 1e4 | unsolved | 100 | 20 043 | 5.0 | wall cap |
| 1e5 | unsolved | 100 | 20 046 | 5.0 | wall cap |
| 1e6 | unsolved | 127 | 20 002 | 6.3 | wall cap |

**The node budget is never reached**: at ~5 nodes/s the 20 s cap buys ~100 nodes,
so 1e3 already needs 3 minutes and 1e6 needs 55 *hours*. Every run here is cut
short — none is a measurement of the tree.

Tight domains — `large-26x20-25pct` (mean slot domain 416):

| maxNodes | status | nodes reached | ms | nodes/s | ended by |
|---|---|---|---|---|---|
| 1e3 | unsolved | 1 000 | 7 554 | 132 | **node budget** |
| 1e4 | unsolved | 2 899 | 20 005 | 145 | wall cap |
| 1e5 | unsolved | 2 329 | 20 004 | 116 | wall cap |
| 1e6 | unsolved | 1 651 | 20 003 | 83 | wall cap |

Here the budget *is* reachable: ~130 nodes/s, so 1e4 nodes ≈ 75 s, 1e5 ≈ 13 min,
1e6 ≈ 2 h. (The falling node counts across rows are machine load, not a trend —
this grid is not solved by any of these budgets.)

## 3. Quality tweaks (§4 "measure before adopting")

On `hard-published-15`, which **solves**, so nodes-to-solve is comparable:

| setting | status | nodes | ms | nodes/s |
|---|---|---|---|---|
| baseline (`maxTranspositions` 32 768) | solved | **126** | 5 534 | 22.8 |
| `lookahead: true` | solved | **126** | 6 664 | 18.9 |
| `maxTranspositions` 4 096 (old `Filler` default) | solved | **126** | 5 264 | 23.9 |
| `maxTranspositions` 131 072 (above the ceiling) | solved | **126** | 8 732 | 14.4 |
| `transposition: false` | solved | **210** | 13 619 | 15.4 |

## 4. Fixed cost, and the per-edit cost of a real gate workload

* Setup breakdown on the easy 13×10: `buildGraph` **0.2 ms**, the initial AC-3
  `solve()` **62 ms**, whole deep search ~324 ms. So ~20 % of a short search is
  paid before the first node — and that 62 ms is exactly what an unblocking-gate
  candidate edit pays per attempt when its domains are still wide.
* Cheapest possible verdict: `published-solution` dead-ends at the root in
  **30 ms, 0 nodes** (setup only, domains are singletons after the prefill).
* Per-edit workload (41 "clear this word, refill" edits on a solved 13×10 — what
  the phase-5 fan-out would actually run): **nodes min 1 / median 4 / p90 6 /
  max 9; ms min 34 / median 38 / p90 49 / max 64**; all 41 solved; 1.6 s
  sequentially. Search is a rounding error next to the per-edit setup.

## Conclusions

**(a) How many nodes/second does the deep tier do?** It is *domain-width bound*,
not constant: **116–166 nodes/s** end-to-end on real 13×10 grids with
wide-but-easy domains (39 nodes in 220–340 ms, of which ~62 ms is setup — so the
marginal rate is ≈150 nodes/s); **≈ 130 nodes/s** on the 26×20 tight-domain grid;
**21.9 nodes/s** as soon as a real 13×10 needs genuine backtracking; **5.0–6.3
nodes/s** on the pathological wide-domain case. The reason is structural:
`suggest()` scores and sorts the **whole** domain at every node, so per-node cost
grows with the domain, and the failing `setWord` propagations — often the
expensive part — are not even counted as nodes. So: **~5–160 nodes/s, an order of
magnitude either side of ~50/s.** (Floor: the low end was measured on a loaded
host, so the true rate is somewhat higher; ceiling: node counts are exact, the
rates are not.)

**(b) How large is the search tree on real grids?** Solving is essentially
greedy: 39 node-commits to fill a 41-slot 13×10 and 156 for a 159-slot 26×20 —
the tree is the slot count, not a tree at all. Proofs are cheap **only when the
grid is tightly constrained**: the real-dictionary AC-3-clean-but-unfillable grid
refutes in **4 nodes**. The moment domains are wide open (`hard-two-words`:
AC-3 clean, 3 slots of size 1, rest wide), no verdict appears in 254 nodes /
45 s and the budget study shows the node budget cannot even be *reached*. So a
proof on a genuinely open 13×10 needs ≫ 1e4 nodes — i.e. ≥ 1 min at 130 n/s and
≥ 30 min at 5 n/s — while an interactive (per-edit) budget can afford roughly
1e2–1e3 nodes. **The honest statement is: solving is always affordable; proving
is affordable exactly when AC-3 already did most of the work.**

**(c) What does a pool of `min(4, hardwareConcurrency − 1)` buy?** It multiplies
nodes/s and, more importantly here, the *setup* throughput: 41 candidate edits
take 1.6 s sequentially, so 4 workers ≈ 0.4 s for the whole gate — that is the
real win, because per-edit cost is dominated by the fixed 30–40 ms, not by
search. It buys much less than the plan hoped for a *single* deep proof: 4× on
5 nodes/s is 20 nodes/s, and a 1e5-node proof would still take 80 min. Memory
cost: **~125 MB per worker** (56 MB heap + 69 MB typed arrays), so 4 workers ≈
0.5 GB *on top of* the UI — fine on desktop, questionable on mobile.
**Recommendation: 2 workers by default, 4 only where `hardwareConcurrency ≥ 8`
and the gate has ≥ ~100 candidate edits; treat the dictionary copy, not the
thread, as the scarce resource.**

**(d) Are the quality tweaks justified by these numbers?** Only one is:
**the transposition table pays for itself** — turning it off costs +67 % nodes and
2.5× wall clock on the solvable case. **Resizing it beyond the current default is
not justified**: 4 096 and 32 768 give the identical 126 nodes, and 131 072 is
*slower* (14.4 vs 22.8 nodes/s). **`lookahead: true` is not justified as a
default**: identical node count, ~20 % slower per node. **Restarts** are not
measured — the option does not exist in the engine, so there is no number for it;
based on (b) the likely target is per-node cost, which restarts do not change.
The plan's §4 premise ("the pool multiplies nodes/sec, it does not shrink the
tree") holds, but the bigger lever it missed is that on real grids **per-node
cost and per-search setup dominate**, so the cheapest wins are (i) reusing the
already-built `AC3Solver` across candidate edits of the same base grid and
(ii) not ranking the whole domain at every node — neither of which is phase 4,
but both are cheaper than any pool.

### Where this contradicts the plan

* §2/§4 assume proofs are the expensive case that a wider pool could rescue.
  Measured: the tree is tiny on every real grid that *is* solvable, and the
  unfillable-but-AC-3-clean case is refuted in 4 nodes. The expensive case is a
  grid with wide open domains, where the tree is not reachable at all — the pool
  buys a constant factor on a number that is already too small.
* §2 assumes the 4096-entry transposition table is too small for a deep tier.
  Measured: sizing has no effect on a real grid up to 32 768, and 131 072 is
  slower. The deep default is harmless, but it is not a win.
* §4 offers `lookahead` as a high-ROI quality tweak. Measured on the only
  solvable-but-nontrivial real grid available: it changes nothing but the clock.
* The per-search fixed cost (initial AC-3 over 460k words: 62 ms with wide
  domains) is nowhere in the plan and is the dominant interactive cost of the
  unblocking gate; it is also the strongest argument *for* a pool, and for
  reusing one solver per base grid instead of one per edit.
