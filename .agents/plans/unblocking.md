# Unblocking: exploration, solutions, and proposals (search-verified)

Status: proposal · owner: none · builds on: `auto-fill/src/unblock.ts` (AC-3 tier) · deep tier: [`solver-completeness.md`](./solver-completeness.md) · feeds (phase 7): `client/src/worker/utils/theme.ts`

## Where we are (the AC-3 tier only)

Today `proposeUnblocks` in `auto-fill/src/unblock.ts` is a **diagnose → suggest →
verify-with-AC-3** pipeline:

1. `AC3Solver.solve().blockedCells` reports the blocking squares and a reason
   (`length` / `pattern` / `clash`), following cascade chains back to a root cause.
2. `proposeUnblocks` maps each reason to a single primitive edit:
   - `pattern` / `clash` → `clear-word` (remove one crossing word's letters);
   - `length` → `move-definition` (flip one Letter cell into a Definition cell to
     shorten or split a too-long word).
3. An edit is accepted only if, re-solved with AC-3, it **strictly shrinks** the
   set of blocking squares without adding new ones.

That is cheap and correct for the two cases the user named (too-long words, letter
clashes). But it has three hard limits, and this plan removes them:

- **AC-3 is incomplete.** A grid can be AC-3-clean yet still have no complete fill
  (the backtracking `Filler` fails). A proposal "verified" by AC-3 can therefore be
  wrong — it fixes the visible clash but the grid still won't fill.
- **The edit space is one-cell.** Single clear, single flip. No merges, no true
  "move", no compound fixes where two cells must change together.
- **No notion of a *solution* or a *best*.** Proposals are unranked, carry no proof,
  and don't show the resulting fill, so the user can't tell "this unblocks it" from
  "this might help".

## Goal

A full-search-verified unblocking engine in `auto-fill` that:

1. **Explores** the space of grid edits — clear words, add/remove/move Definition
   cells, and their compounds — seeded from the diagnosis.
2. **Verifies** each candidate with the real backtracking search (`Filler` /
   `AnytimeFiller`), not just AC-3, and classifies the outcome as *solved*,
   *provably dead*, or *inconclusive*.
3. **Proposes** the surviving edits as ranked **solutions**, each with its resulting
   complete fill attached as evidence.

## New vocabulary (add to `GLOSSARY.md` when implemented)

- **Edit** — a minimal change to the grid: clear a Slot's letters, or flip one Cell
  between Letter and Definition.
- **Solution** — an Edit (or short sequence of Edits) whose result has a *verified*
  complete fill.
- **Proposal** — a Solution surfaced to the user, with its evidence and ranking.
- **Proof** — the classification of a failed search: *dead-end* (a Slot's Domain
  emptied) vs *exhausted* (search space fully explored within bounds) vs *budget*
  (interrupted before either). Only the first two are conclusions.

## The edit space (exploration)

Primitive edits, all expressible as `(cells) → cells`:

| Edit | Effect | Fixes |
|---|---|---|
| `clear-slot(slotId)` | empty a Slot's letters | `pattern`, `clash` |
| `set-definition(x,y)` | Letter cell → Definition cell | `length` (split/shorten), `clash` (break the crossing) |
| `clear-definition(x,y)` | Definition cell → Letter cell | `length` (merge/lengthen a too-short run) |
| `move-definition(from,to)` | `clear-definition(from)` + `set-definition(to)` | `length`, preserving the Definition-cell count |

Candidate generation is **seeded by `blockedCells`** (never blind search over the
whole grid):

- `length` — every interior cell of the dead Slot whose split yields two
  dictionary-valid lengths (already in `definitionCandidates`), plus its end cells
  (shorten), plus Definition cells adjacent to its ends (merge).
- `pattern` — `clear-slot(slotId)`; optionally a `set-definition` at the offending
  fixed cells (drop the bad letters without clearing the whole word).
- `clash` — `clear-slot(slotId)`, `clear-slot(otherSlotId)`, and
  `set-definition` at the shared cell (remove the crossing entirely).
- `move-definition` — pair each `set-definition` candidate with nearby Definition
  cells as the `from`, so the count is preserved.

Layering: **single edits first**, then compound (k>1) edits built by composing the
survivors, bounded by `maxEdits` and a beam width. This covers "two cells must move
together", which single-cell proposals cannot express.

## Verification: full search, not just AC-3

Keep AC-3 as a **cheap pre-filter** (the existing `proposeUnblocks` gate), then add
a **full-search gate** that decides whether the edit is a real solution. The gate runs
the **deep tier** from [`solver-completeness.md`](./solver-completeness.md) — complete,
budgeted, and honest about `dead-end` / `exhausted` / `budget`:

```
candidate edit ──AC-3 filter──▶ (discard if blocking squares don't shrink)
                              ──deep tier (solver-completeness.md)──▶ outcome
```

`Filler.fill` already returns `solved | unsolved`, but today both "search space
exhausted" and "`shouldStop` fired" collapse into one `unsolved`. Split them:

```ts
type FillResult =
  | { status: "solved"; placements: Placement[] }
  | { status: "unsolved";
      placements: [];
      deadSlots: number[];
      blockedCells: BlockedCell[];
      reason: "dead-end" | "exhausted" | "budget" };
```

- `solved` → the edit is a **Solution**; keep `placements` as evidence.
- `dead-end` → a Slot's Domain emptied; the edit did not unblock (or introduced a
  new block).
- `exhausted` → every candidate within `maxCandidates` was tried and failed: a
  **proof of unsolvability relative to those bounds** (and absolute, when
  `maxCandidates` is unbounded and no `shouldStop` fired).
- `budget` → interrupted; **inconclusive**, keep as a low-confidence "maybe".

"Full search" means unbounded candidates + no time budget for the cases where we
must actually *prove* dead-end; bounded search is the default for interactive
proposal latency, and `AnytimeFiller` gives the deepening knob for "try harder".

**When the grid is AC-3-clean.** `blockedCells` is empty by construction when AC-3
finds no dead slot (`ac3-solver.ts:753`), so the diagnosis above has nothing to seed —
even though the grid may still be unfillable (cyclic crossing contradictions, e.g. a
3×3 block with F, G, A typed in whose per-crossing domains all look compatible). In
that case run the deep tier once on the original grid: a fill means `[]`, `exhausted`
seeds primitive edits from its `deadSlots` witness (mark the provenance `"search"`),
and `budget` stays an honest "maybe". Without this fallback the search-verified tier
silently skips exactly the case it exists for.

## Solutions and ranking

A **Solution** carries:

```ts
interface UnblockSolution {
  edits: Edit[];                    // 1..maxEdits primitive edits
  placements: Placement[];          // the verified complete fill (evidence/preview)
  quality: number;                  // solutionQuality(placements, scores, priority)
  removedBlocks: { x: number; y: number }[];  // which blocking squares this clears
  proof: "solved";                  // always solved at this tier
}
```

Rank by:

1. **Minimal edit** — fewest cells changed (`clear-slot` = the Slot's cells,
   `set`/`clear-definition` = 1, `move` = 2).
2. **Quality** — `solutionQuality` (theme relevance × freedom), so among equal-cost
   edits the more on-theme fill wins.
3. **Speed** — found at a shallower tier first (proxy for "simpler fix").

Dedupe by the edit set; group solutions that clear the same blocking squares so the
UI can collapse "clear word A" and "clear word B" into one "remove one of these
crossing words" row.

## Proposal surface

A **Proposal** = a Solution + presentation metadata (the client renders it; this
plan only defines the shape):

```ts
type UnblockProposal =
  | { type: "clear-word";   slotId: number; cells: {x,y}[];  placements; quality }
  | { type: "move-definition"; from?: {x,y}; to: {x,y}; slotId; newLengths; placements; quality };
```

- `clear-word` → highlight the word to remove.
- `move-definition` → highlight `to` (and `from` when it is a true move), and show
  the new word lengths, so "get new candidates" is legible.
- Both attach the resulting fill so the user can preview the post-edit grid before
  applying.

## API sketch

```ts
// auto-fill/src/unblock.ts
export function exploreUnblocks(
  dict: DictionaryIndex,
  cells: GridCell[][],
  rawSlots: RawSlot[],
  options?: {
    priority?: Map<string, number>;  // theme bias for quality ranking
    maxEdits?: number;               // default 1; >1 enables compound edits
    timeBudgetMs?: number;           // whole-exploration budget (default none)
    perEditBudgetMs?: number;        // per-candidate search budget (default ~200ms)
    verify?: "ac3" | "search";       // "search" is the default and the point here
    onSolution?: (s: UnblockSolution) => void;  // anytime streaming
    shouldStop?: () => boolean;
  }
): UnblockSolution[];
```

The existing `proposeUnblocks` stays as `verify: "ac3"` (the cheap tier) and is
reused as the pre-filter inside `exploreUnblocks`.

## Exploration algorithm

1. **Diagnose** — `solve().blockedCells`; if clean, run one deep-tier fill: a fill
   means `[]`, `exhausted` seeds from its `deadSlots`, `budget` stays inconclusive.
2. **Seed** — generate primitive edits per the table above, from the blocked cells.
3. **AC-3 filter** — discard edits that don't strictly shrink `blockedCells`.
4. **Search gate** — run the deep tier (see `solver-completeness.md`) on each survivor
   with `perEditBudgetMs`; classify `solved` / `dead-end` / `exhausted` / `budget`.
   - `solved` → emit as a Solution.
   - AC-3-improving but search-failed → keep as a seed for the next edit level.
5. **Compound** — compose surviving level-k edits into level-k+1 sequences
   (beam width `b`), repeat, until `maxEdits` or the budget.
6. **Rank + dedupe** the collected Solutions.

One `DictionaryIndex` is shared across every candidate (built once); each candidate
gets a fresh search because the grid changed. Stream `onSolution` as results land,
exactly like `AnytimeFiller`.

## Phases

1. **Split the `FillResult`** — add `reason: "dead-end" | "exhausted" | "budget"` to
   `Filler.fill` so verification can tell proof from interruption; unit-test each
   (shared with `solver-completeness.md` phase 1).
2. **Deep gate** — `exploreUnblocks(…, { verify: "search" })` running the deep tier on
   each AC-3 survivor; keep `proposeUnblocks` as the AC-3 filter; add the AC-3-clean
   seeding fallback (see Verification).
3. **Full edit space** — add `clear-definition` (merge), `move-definition(from,to)`,
   and `set-definition` on clash cells; grow `definitionCandidates` accordingly.
4. **Compound edits + beam** — `maxEdits > 1`, composing survivors, with a beam
   width and total budget.
5. **Evidence + ranking** — attach `placements`/`quality`, rank minimal-edit-first,
   dedupe/group.
6. **Fan-out pool** — run per-candidate deep searches across the worker pool
   (`solver-completeness.md` phase 5); merge deterministically; the pool-disabled path
   stays correct.
7. **Client wiring** (separate agent) — call `exploreUnblocks` from the theme worker
   when `resolveTheme`/`canPlace` reports a block; render proposals with a preview
   and an "apply" that commits the edit + fill.

## Risks / open questions

- **Cost** — full search per candidate is the dominant expense; mitigated by the
  AC-3 pre-filter, shared `DictionaryIndex`, a per-edit budget, anytime streaming so
  the first proposals don't wait for the last, and — for the deep tier — the worker
  fan-out pool (`solver-completeness.md` phase 5).
- **Completeness of the edit space** — single-cell edits miss fixes that need two
  simultaneous moves; the beam/compound layer addresses it but is combinatorial, so
  the budget (not completeness) is the real guarantee. Say so in the UI.
- **Proof honesty** — `exhausted` is a proof only relative to `maxCandidates`;
  absolute proof requires unbounded search, which may not finish interactively.
  Never label a `budget` result as a proof.
- **Orphan Letter cells** — a flip can strand a single Letter cell (no Slot); it
  doesn't block the solver but is a UX defect. Either filter such edits or surface
  them in the proposal preview.
- **Determinism** — rank/order proposals by (edit size, quality) so the list is
  stable across runs and tests.
- **Search reuse** — `clear-slot` edits leave most Domains untouched; warm-starting
  AC-3 (reuse the pre-edit solver via `setWord`/`revert` where the edit is a slot
  change) could make the pre-filter near-free; defer until profiling shows it.
