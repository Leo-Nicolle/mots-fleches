# Batch 2 — Small fixes (step-bar counts, tooltip scrollbar, card thumbnail)

STATUS.md item #10. Three targeted fixes, no design changes.

## 1. Step-bar counts in Flèches / Définitions
`layouts/EditorLayout.vue` renders `info[s].count`; `components/Editor.vue` `stepInfo` builds:
- `arrows: { count: t("editor.count.arrows", { done: p.arrows, total: p.totalSlots }) }`
- `definitions: { count: t("editor.count.definitions", { done: p.definitions, total: p.totalSlots }) }`

Issue: `p.totalSlots` counts **every** word (both directions), while `arrows`/`definitions` only count slots
with exactly one feeding arrow. On grids with two-way splits this makes the totals inconsistent. Decide the
intended denominator (slots fed by exactly one arrow vs all slots) and make the count self-consistent — e.g.
introduce `feedsSlots` (slots with exactly one arrow) in `js/gridProgress.ts` and use it as the total in both
step-bar counts, or align `missingArrows`/`extraArrows` into the display. Add/adjust a unit test in
`client/test/unit/gridProgress.test.ts`.

## 2. Horizontal scrollbar under the grid when the letter tooltip is wide
The letter tooltip (grid hover) overflows the grid frame and triggers a scrollbar on
`.editor-main`/`.editor-canvas`. Give the tooltip `position: absolute` (out of flow) or `pointer-events: none`
+ `overflow: visible` on the right container, so it never widens the scroll area. Locate the tooltip in
`components/svg-renderer/GridHighlight.vue` (or `Grid.vue`).

## 3. Grid thumbnail on list cards is cropped
The card thumbnail (`Book.vue` / `GridLayout.vue` / `components/GridPaper.vue`) crops the grid. Fix the
thumbnail to scale the grid to fit its box (`preserveAspectRatio`, a scale factor, or `object-fit` on the svg),
with a small padding, so the whole grid is visible.

## Acceptance
`cd client && npm run test2` green (including the updated/extended `gridProgress.test.ts`),
`npm run build:client` green, no NEW `type-check` errors. No visual/colour changes anywhere else.

## Report back
Files changed, the fix chosen for each of the three, any test updates, and the three commands' pass/fail.
