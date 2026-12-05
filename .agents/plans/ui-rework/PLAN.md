# UI rework — execution plan (agent loop)

Loop: **plan (orchestrator) → coder → reviewer → fix → repeat**. One batch at a time.
Each batch ends only when the reviewer signs off and the build/tests stay green.

Source of truth:
- `plans/ui-rework/HANDOFF.md` (spec + tokens + components + principles)
- `plans/ui-rework/MotsFlex-handoff/MotsFlex-handoff/ecrans/*.html` (pixel reference)
- `plans/ui-rework/STATUS.md` (what is done vs left)

## Batches (priority order)

| # | Batch | STATUS item | Files touched (expected) |
|---|---|---|---|
| 1 | **Par thème → Thème › Suggestions › Compléter** | #3 | `components/steps/FillStep.vue`, `components/sidebars/Theme.vue` (rewrite), `i18n/*`, maybe `worker/utils/theme.ts` |
| 2 | Small fixes | #10 | `layouts/EditorLayout.vue` (step-bar counts), `steps/ArrowsStep.vue`, `DefinitionsStep.vue`, `Grid.vue` (thumbnail crop), tooltip scrollbar |
| 3 | Export options (A4 paysage/A5/custom, cut marks, index des mots) | #4 | `steps/ExportStep.vue`, `forms/ExportOptionsForm.vue`, `types.ts` |
| 4 | Restyle remaining pages (auth, Profile, Groups, Plans, Payment, Words, Fonts, Changelog, Home) | #8 | `views/**`, `views/auth/**`, `views/plans/**` |
| 5 | Keyboard: ↑/↓ suggestions, Entrée place, ⌘ Entrée completer | #7 | `steps/FillStep.vue`, `Theme.vue`, `js/shortcuts.ts` |
| 6 | "Bloquée" status on the grid record (not just localStorage) | #6 | `js/gridProgress.ts`, database schema/records |
| 7 | Remove dead code (ModeControl, DefinitionEditor, ArrowHandles, autofill mode, Suggestion) | #9 | delete files |
| 8 | Verify print unchanged + e2e walkthrough | #1 #2 | `test/**` |

## Loop mechanics

1. Orchestrator writes a batch brief under `plans/ui-rework/` (what, where, acceptance criteria).
2. **Coder** (subagent) implements the brief, runs its own quick checks, reports what changed.
3. **Reviewer** (subagent) verifies against the design HTML + acceptance criteria, runs
   `cd client && npm run test2` and `npm run build:client`, and reports issues with file/line.
4. Orchestrator routes issues back to the coder; loop until clean, then commit-worthy and on to the next batch.

## Non-negotiable principles (from HANDOFF)

- Author grid is never repainted: editor colours are translucent veils or a separate preview layer.
- One panel, one task, no scrolling.
- French solver numbers ("N suites", "laisse 2 croisements ouverts").
- Keyboard first on repeated gestures; real `<button>/<a>/<input>` + labels, targets ≥ 28px (grid) / 44px elsewhere.
- Print output untouched.
