# Theme UI: word list → suggestion mode → assisted complete

Status: proposal · owner: none · step 3 depends on: [`autocomplete.md`](./autocomplete.md)

## Goal

Make the theme feature a clear, three-step funnel instead of the current single
"type a theme, then click words" surface. Each step narrows the problem, and the
last step is the assisted solver from `autocomplete.md`.

```
1. Choose a list of words   →  2. Suggestion mode   →  3. Assisted complete
   (what's allowed)             (place words one        (solver + user finish
                                 by one)                 the grid together)
```

## Step 1 — Choose a list of words

Today the theme is a free-text string that is re-embedded on every resolve, and
the user has no say over *which* words are in play. Replace that with an explicit
**word palette**:

- Type a theme (`animaux sauvages`) → the worker returns the ranked candidate list
  (reuse `resolveTheme`'s `rankCandidates`/`embedQuery` in
  `client/src/worker/utils/theme.ts`).
- The user multi-selects the words they want (the "basket"). Selected words become
  the solver's **priority vocabulary** — exactly the `priority: Map<string, number>`
  that `Filler.fill` and `finishGrid` already accept via `buildPriority`.
- Add/remove/reorder, and a **confirm** that locks the list and advances to step 2.
- Persist the list per grid (and offer a reusable "palette" per locale) so it
  survives re-entry.

Why this is better: the solver no longer chases a fuzzy embedding on every step; it
optimizes over a small, user-curated set, which makes both suggestions and the
backtracking faster and more predictable.

## Step 2 — Suggestion mode

This is today's `Theme.vue`, but driven by the confirmed word list instead of the
raw theme query:

- Candidates come from the palette (plus the freedom/possibilities ordering from
  `resolveTheme`).
- Click = `canPlace` verify → commit (the hard no-dead-end gate already built).
- The constraint heatmap (`GridHighlight.vue`) shows which slot to fill next.
- A **"Propose next"** affordance: the solver highlights the most-constrained
  slot and scrolls its candidate list into view — the user picks, the solver
  guides.

The left panel shows a stepper header (`1 Words ✓ → 2 Suggest → 3 Complete`) so
the user always knows where they are and can go back.

## Step 3 — Assisted complete

The user stops placing words individually and hands the rest to the solver, but
*retains control at each step* — this is exactly `autocomplete.md`:

- **Complete the rest** starts the anytime solver; it fills step-by-step, each
  placement shown dimmed, with accept/regenerate/undo.
- **Find better** keeps deepening for a more on-theme result.
- **Accept all** is the escape hatch that commits the current best whole-grid
  solution (the old "finish grid" behavior).

This is the answer to the earlier "too radical" feedback: not all-or-nothing, but
a walk the user can pause, redirect, or accept at any moment.

## State machine

```
            confirm words         (nothing left to place)
  [Words] ───────────────▶ [Suggest] ──────────────────▶ [Complete] ──▶ done
      ▲                        ▲  │  back                    │  │
      └────────── back ────────┴──┘                          └──┘ undo
```

- `back` from Suggest returns to the palette without losing the grid.
- `back`/`undo` from Complete returns to Suggest with the last committed
  placement popped.

## Data model

- `ThemePalette = { id, locale, words: string[], locked: boolean }` — persisted
  per grid (`grid.themePalette` or a side table keyed by `grid.id`).
- The palette serializes to the `priority` map the worker already consumes, so no
  new solver surface is required for steps 2–3; only the UI/state is new.

## Where the code goes

- **Palette UI/state** — grow `client/src/components/sidebars/Theme.vue` into a
  small stepper component (or split `ThemeWords.vue` / `ThemeSuggest.vue` /
  `ThemeComplete.vue`).
- **Worker** — `resolveTheme` already returns the ranked list; add a
  `suggest-from-palette` variant that scores only palette words (cheaper, since
  the pool is tiny).
- **Complete** — reuse `canPlace`/`finishGrid`, then swap in the anytime solver
  from `autocomplete.md` when it lands.

## Phases

1. **Palette** — word multi-select + `priority`-map plumbing + persistence;
   `back` navigation.
2. **Suggest** — drive the existing candidate list from the palette; add
   "Propose next" + stepper header.
3. **Complete** — wire the anytime/stepwise solver from `autocomplete.md` as
   step 3, with accept/regenerate/undo.
