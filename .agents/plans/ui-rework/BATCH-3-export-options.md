# Batch 3 — Export options (A4 paysage / A5 / sur mesure, index des mots, repères de coupe)

STATUS.md item #4. Reference: `plans/ui-rework/MotsFlex-handoff/MotsFlex-handoff/ecrans/Exporter.html`.

## Current state
`client/src/components/steps/ExportStep.vue` (125 lines) currently has:
- a "Grille vide / Solutions" segmented switch,
- an advanced `ExportOptionsForm` (`components/forms/ExportOptions.vue`),
- a read-only "format from style" note,
- an `ExportButton` (print/PDF) + SVG button.

## Design target (Exporter.html panel)
1. **Status box** (already exists as `callout--warn`, keep): "N points ne sont pas réglés" + detail + "Revoir les points".
2. **Contenu** fieldset (checkboxes, `accent-color: --mf-primary`):
   - Grille vide
   - Page solutions
   - **Index des mots** — new; label shows "N mots" count.
   - **Repères de coupe** — new.
3. **Format** fieldset (radio group): **A4 portrait** (210 × 297 mm) / **A4 paysage** / **A5** (148 × 210 mm) /
   **Sur mesure** (reveals custom width/height fields). Default A4 portrait.
4. Preview: the main area shows a **two-page preview on a `#EFE6DC` desk** — page 1 = grid, page 2 = solutions,
   with captions "Page 1 · grille vide" / "Page 2 · solutions" (or matching chosen content). The existing
   `@preview` emit already draws one page in the centre; extend to show a paper sheet per selected content page.
5. Footer: "Télécharger le PDF" (primary) + "SVG".

## Implementation guidance
- Extend `ExportOptions` in `client/src/types.ts` with `paper: 'a4' | 'a4-landscape' | 'a5' | 'custom'`,
  `index: boolean`, `cutMarks: boolean` (+ `paperWidth`/`paperHeight` for custom). Keep defaults A4 portrait,
  index off, cutMarks off. Do **not** break the existing `defaultExportOptions` consumers.
- Wire the new format into the print/PDF export query and the SVG download; if the print pipeline reads the
  paper size from `GridStyle` only, plumb the chosen format through the export route/query and update the
  print renderer accordingly (investigate `client/src/views/print/**` and the `book-export` route).
- "Index des mots" should reuse the existing `WordsIndex.vue` / index printing path if one exists.
- "Repères de coupe" are the corner crop marks already seen in the design's page preview (`border-left/top`
  14px at corners); render them in the print output when enabled.
- Keep the SVG download working and emitting the same `postEvent` telemetry.
- i18n keys under `export.*` in fr/en/es; French wording from Exporter.html is the reference.
- Acceptance: `cd client && npm run test2` green, `npm run build:client` green, no NEW `type-check` errors.

## Report back
Files changed, `ExportOptions`/type changes, how format/index/cutMarks flow into print, i18n keys added,
and the three acceptance commands' pass/fail.
