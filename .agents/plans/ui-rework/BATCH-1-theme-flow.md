# Batch 1 — "Par thème" rebuilt as 3 sub-steps (Thème › Suggestions › Compléter)

STATUS.md item #3. This is the flagship remaining editor feature.

## Current state

- `client/src/components/steps/FillStep.vue` renders `<Theme ref="themeRef" .../>` when `fillMode === 'theme'`
  (lines 22-23). It imports `Theme from "../sidebars/Theme.vue"`.
- `client/src/components/sidebars/Theme.vue` (513 lines) is the existing "Par thème" UI with an internal
  `mode: 'step' | 'deepen'` switch. It is **only** imported by FillStep — safe to rewrite in place.
- `client/src/components/Editor.vue` owns `fillMode = ref<'heatmap'|'theme'>` and forwards events from FillStep:
  `@analysis` → `onThemeAnalysis` (sets `themeHeat`), `@recommend` → `onRecommend` (sets `recommendedSlot`).
- Worker API (`client/src/worker/utils/theme.ts`, `client/src/worker/index.ts`):
  - `workerController.nextPlacement(theme: string, grid, topN=50, skipped: number[])` → `StepResult`
  - `workerController.verifyPlace(theme, grid, word, start, direction)` → `PlaceResult`
  - `workerController.deepenGrid(theme, grid, topN, budget)` → streams `DeepenSolution`, returns `DeepenResult`
  - `StepResult` = `{ slot: SlotInfo|null, candidates: StepCandidate[], slots, heat, deadSlots, hasDeadEnd, themeExhausted }`
  - `StepCandidate` = `{ word, possibilities, relevance, safe }`
  - `SlotInfo` = `{ id, direction, pattern, length, start, cells, empty, domainSize, dead }`

## Design reference (read these first)

- `plans/ui-rework/MotsFlex-handoff/MotsFlex-handoff/ecrans/ThemeTheme.html`
- `plans/ui-rework/MotsFlex-handoff/MotsFlex-handoff/ecrans/ThemeSuggestions.html`
- `plans/ui-rework/MotsFlex-handoff/MotsFlex-handoff/ecrans/ThemeCompleter.html`
- `plans/ui-rework/HANDOFF.md` — "Fil du thème" component row + tokens + principles.

## What to build

Replace the `mode: step|deepen` switch in `Theme.vue` with a **3-sub-step flow** driven by a
`themeStep: 'theme' | 'suggestions' | 'complete'` ref. Keep the worker wiring (`nextPlacement` /
`verifyPlace` / `deepenGrid` / `grid.suggest` preview) — do **not** rewrite the solver.

### 0. Fil du thème (shared, shown in all three sub-steps)
3 segments: `Thème › Suggestions › Compléter`. Each segment = number circle (18px), name (13.5px),
subtitle (11.5px, ellipsis): Thème→theme words joined; Suggestions→"N placés"; Compléter→"N restants".
States:
- **active**: bg `#FBE3EF`, border `#9E1E63`, filled magenta number circle.
- **franchie** (crossed): pale circle `#FBE3EF`/`#9E1E63` with a magenta check (svg path `M2 6.5l2.5 2.5L10 3.5`).
- **idle**: transparent bg, white circle with `#D6C2B5` border.
Segments are clickable (navigate between sub-steps). Use a real `<ol>` + `<a>/<button>`.

### 1. Thème sub-step (`ThemeTheme.html`)
- Label "Mots du thème" (16px/700). Chip box: min-height 104px, border 2px `--mf-primary`, radius 12,
  padding 12. The theme is a list of **chips** (32px pill, bg `#FBE3EF`, border `#9E1E63`, text `#9E1E63`,
  each with a 22px `×` remove button) + an inline text input "ajouter un mot…" (flex:1, min 120px, border 0,
  transparent bg). Enter adds a chip; internally join chips with a space to form the `theme` string used by
  the worker. Persist chips in local state (default empty).
- Note: "**N** mots du dictionnaire s'y rattachent · **M** tiennent dans cette grille" (numbers in
  JetBrains Mono, M in magenta). Derive from worker data if available; otherwise fall back to a sensible
  derived count or hide the line (do NOT invent fake numbers — mark the TODO).
- "Quelques-uns qui tiennent" (13px `#6A4552`) + example word chips (mono 12.5px, bg `#FBF5EE`,
  border `#EADCD2`) + "+ N" remainder. Source = theme words that fit (from `nextPlacement`'s candidates/slots).
- Lock note: "…déjà placés, restent verrouillés quand vous élargissez le thème." with a small padlock svg.
- Primary CTA bottom (44px `--mf-primary`, full width): "Voir les suggestions" → `themeStep = 'suggestions'`.

### 2. Suggestions sub-step (`ThemeSuggestions.html`)
- **Case recommandée**: a row of 34px letter boxes (border 1.5px `#2B0B17`, mono 17px) for the recommended
  slot's cells; cells with an imposed letter get bg `#FBE3EF` and show the letter. To the right:
  slot name ("Colonne 7" / "Ligne 3" — reuse the `slotLabel` logic from FillStep) + "X imposé par WORD"
  (reuse FillStep's `imposers`/`completeCrossing` logic, which lives in `FillStep.vue` — factor it out or
  reimplement locally).
- Note: "La case la plus contrainte parmi celles où un mot du thème tient encore."
- **Candidate cards** (one `<button>` each): recommended = bg `#FBE3EF` border `#9E1E63`, others white
  border `#EADCD2`. Row: word (mono 17px/600 `#9E1E63`) + "N suites" (mono 12.5px — map to
  `candidate.possibilities`). Subtitle (12.5px `#6A4552`): relevance phrase ("très proche du thème /
  proche du thème / hors thème" from `candidate.relevance`, + "· +1 mot du thème à la suite" if derivable;
  else just the relevance label).
- "Hors thème, en dernier recours : SALUT, SEULE" link (only when there are safe non-theme candidates).
- **Hover/focus** on a candidate → watermark preview on the grid via `grid.suggest([word],[slot.start],
  [slot.direction])` (already done today). Active candidate = the first by default.
- Footer: "Placer {word}" (primary 44px) + "Passer" (secondary 44px). Placer → `verifyPlace` then commit
  (same as today's `place()`); Passer → mark slot skipped and request next.
- Keyboard (stretch, fold into batch 5 if it complicates): ↑/↓ move between candidates, Entrée places.

### 3. Compléter sub-step (`ThemeCompleter.html`)
Shown when the theme is set but `themeExhausted` (or the user clicks through). Also entered by FillStep's
"Compléter le reste" (`startCompletion()` → today switches to deepen mode; keep that entry point).
- Note box (bg `#FBF5EE`, border `#EADCD2`, radius 12, padding 16): "Plus aucun mot du thème ne tient" +
  "N mots du thème placés et verrouillés, **M emplacements** restants (K cases)." + locked word chips
  (28px pills with padlock, bg `#FBE3EF` border `#9E1E63` text `#9E1E63`).
- Filter chips (30px pills, pressed bg `#DDF1EE` border `--mf-primary` text `--mf-primary` with a check):
  "Éviter les mots rares", "Français courant". These are UI-only for now (no solver behaviour) — keep them
  as local state and pass through if the worker already accepts such flags (it doesn't → stub with a TODO).
- Primary CTA: "Compléter les N mots" (48px primary full width) → run `deepenGrid` (today's `startDeepen`).
- On hover/focus of the CTA → show the proposed solution's letters in pale on the grid (today's
  `previewBest` via `grid.suggest`). The design's "only letters common to ALL completions" is a refinement:
  if the worker can't provide the common-letter set, preview the best solution and note the limitation.
- Footer: "Élargir le thème" (magenta link → back to Thème sub-step) + "Finir à la main" (link →
  `fillMode='heatmap'`).

## Integration notes

- Keep `FillStep.vue`'s `themeRef`/`completeAll`/`startCompletion` entry points working. `completeAll`
  ("Compléter le reste") should land on the **Compléter** sub-step and start the deepen solver.
- Keep the events `@place @analysis @recommend` flowing to `Editor.vue` unchanged (do not break the
  heatmap / recommended-slot overlays).
- Keep `postEvent` telemetry calls (`theme-autocomplete`, `theme-place`, `theme-lock`, `theme-deepen`).
- Use existing CSS variables from `client/src/theme/tokens.css` and the styles already in
  `components/steps/steps.css`. Do not hardcode new hex values that already exist as tokens
  (`--mf-primary`, `--mf-magenta`, `--mf-magenta-strong`, `--mf-magenta-soft`, `--mf-info-soft`,
  `--mf-ink`, `--mf-paper`, `--mf-line-strong`, `--mf-veil-*`, `--mf-ok-soft`…). New literals only for the
  few handoff-specific veils if a token is missing (prefer adding a token + a note).
- **i18n**: add/rename keys under `theme.*` in `fr-fr.ts`, `en-en.ts`, `es-es.ts`. French is the reference
  wording (use the exact strings from the HTML screens); translate English and Spanish to match.
  Remove/replace now-unused keys (`step`, `deepen`, `regenerate`, `skip`, `lock`, `accept`, `acceptOne`,
  `findBetter`, `searchHarder`, …) only if nothing else uses them.
- Do **not** repaint the author grid; previews go through `grid.suggest` / the existing suggest overlay.

## Acceptance criteria

1. `cd client && npm run test2` → all tests still pass (35/35).
2. `npm run build:client` → succeeds.
3. `npm run type-check` → no NEW errors (2 pre-existing errors in `Editor.vue` worker-event types are allowed).
4. The three sub-steps match the three HTML screens in structure, colours, labels and states.
5. Entering a theme word, adding/removing chips, viewing suggestions, previewing on hover, placing,
   passing, and "Compléter le reste" all work on a real grid without runtime errors.
6. All three languages have the new keys (no missing-key runtime warnings).

## Report back

List every file changed, the i18n keys added/removed, any worker change, and anything you could not fully
implement (with reason). Run the acceptance commands yourself and paste their pass/fail.
