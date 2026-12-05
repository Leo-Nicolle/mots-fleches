# Définitions step — UX fix plan

Scope: `client/src/components/steps/DefinitionsStep.vue` and what it touches.

## Problems found (review of the rework)

| # | Problem | Cause |
|---|---|---|
| P1 | The ↑/↓ buttons look like a "vertical / horizontal" toggle: you can't tell what they do or which one is "selected". | They only go to the previous/next clue. Icon-only, no label, no state. |
| P2 | The "Toutes les définitions" block sometimes overlaps the rest of the panel. | Layout/height bug in the panel (to reproduce in the browser). |
| P3 | A cell with two clues (top/bottom) has only one text box; you can't see or edit both halves at once. | One textarea bound to one `\n\n` paragraph. |
| P4 | "Séparer" toggles `spaceV`, which is not the top/bottom split (the split is the `\n\n` in `cell.text`, see `isSplited`). | Mismatched control. |
| P5 | The preview doesn't match the grid: different font, line positions, no arrows, no split line. | It is an HTML `<div>` with hard-coded CSS. The grid uses SVG in `svg-renderer/Grid.vue` (`lines()`). |
| P6 | The "auto line wrap" option (`editing.autoLayoutDefinitions`) can no longer be switched. | Its button was in the deleted `sidebars/Buttons.vue`. |
| P7 | Clicking a dictionary suggestion appends to the whole cell text, so in a split cell it lands in the wrong half. | `Definition.vue#onSetDefinition`. |

## Target UX

```
┌ DÉFINITIONS · 7/12 ─────────────────────────────┐
│ Définitions                                     │
│ [‹ Précédente]   Définition 3 / 12   [Suivante ›] │   ← labelled pager (P1)
├─────────────────────────────────────────────────┤
│ Case G0                     ┌────────────┐      │
│                             │  CAPITALE  │ ←highlighted half
│                             │ DE FRANCE →│      │   ← real SVG cell, scaled (P5)
│                             │────────────│      │
│                             │   FLEUVE   │      │
│                             │    ↓       │      │
│                             └────────────┘      │
│ ┌ ▸ Haut  → horizontal  P A R I S ──────────┐   │   ← one field per clue (P3)
│ │ capitale de france                        │   │      active one = teal border
│ └───────────────────────────────────────────┘   │
│ ┌   Bas   ↓ vertical    S E I N E ──────────┐   │
│ │ fleuve                                    │   │
│ └───────────────────────────────────────────┘   │
│ 18 car. · 2 lignes   [✓ Retour à la ligne auto] │   ← restored (P6)
├─────────────────────────────────────────────────┤
│ Suggestions pour PARIS (fills the active field) │   (P7)
├─────────────────────────────────────────────────┤
│ ▾ Toutes les définitions (4 à écrire)           │   ← own scroll area, no overlap (P2)
│   G0 → PARIS   capitale de france               │
│      ↓ SEINE   fleuve                           │
└─────────────────────────────────────────────────┘
```

1. **Pager (P1).** Replace the ↑/↓ icon buttons with text buttons "‹ Précédente" / "Suivante ›" around the "Définition i / n" counter. Keyboard: the existing `nextDefinition` / `prevDefinition` shortcuts (`js/shortcuts`) work inside the fields. No direction icon on these buttons.
2. **Direction shown, not toggled (P1).** Each clue field has a header showing its half (Haut/Bas, only for a split cell), the actual arrow icon (`getD(dir)` from `js/paths`, straight or bent, as on the grid), the direction in words, and the target word as letter chips. The active field has a teal border and `aria-current="true"`. Focusing a field makes it the active clue and emits `focus(cell, dir)` so the grid highlight follows.
3. **One field per clue (P3, P4).** The number of fields is the number of clues fed by the cell (the arrows that have a word). A cell with two clues always shows two fields (Haut = paragraph 0, Bas = paragraph 1). Typing in Bas when the text has no `\n\n` creates the split; emptying Bas removes it. Remove the "Séparer" (`spaceV`) chip from this step, unless investigation shows `spaceV` is what users mean by "split". If so, keep it under its correct name.
4. **WYSIWYG preview (P5).** Move the line-placement maths out of `svg-renderer/Grid.vue#lines()` into a shared pure function (e.g. `definitionLines(cell, style)` in `svg-renderer/utils.ts`, returning lines with positions relative to the cell). Grid.vue and a new `DefinitionCellPreview.vue` both use it. The preview is an SVG with the same `viewBox` as one cell: background, text with the same font/size/weight/colour, the arrows, and the split line. It is scaled with CSS (about 3×). The half of the active clue is highlighted with a UI overlay that is not part of the print. Clicking a half selects that clue. The printed grid must stay pixel-identical.
5. **Auto-wrap (P6).** A toggle chip "Retour à la ligne auto", reactive and bound to `preferences` `editing.autoLayoutDefinitions`. Switching it on re-lays out the current cell's text right away. Reuse the existing i18n strings if they are still there (`tooltips.autoLayout`); otherwise add fr/en/es keys.
6. **Suggestions (P7).** Picking a suggestion writes to the active clue's paragraph (replaces it if empty, otherwise appends on a new line), not to the whole cell. Keep `Definition.vue` working for any other caller (an emit or an optional prop).
7. **All clues list (P2).** Reproduce the overlap first. Fix it at the root (panel flex/overflow, not z-index hacks). The list sits after the editor in normal flow, can be collapsed (`<details open>`), and rows are grouped per cell so both halves of a split cell are visible together.

## Done when
- Unit tests cover the shared `definitionLines` and the paragraph read/write helpers (split create/remove).
- `npm run test2` passes; `npm run test` (print images) still passes, which shows the print is unchanged.
- `npm run build` passes; no new `vue-tsc` errors in touched files.
- Checked in the real app (screenshots): single-clue cell, split cell, auto-wrap on/off, preview identical to the grid cell, no overlap at a short window height.
