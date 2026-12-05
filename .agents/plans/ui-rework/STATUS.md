# UI rework: status

The design comes from the canvas "MotsFlex — refonte de l'éditeur"
(claude.ai artifact `4fba394d-ea07-43f1-b10b-c10b52ab2223`, 11 artboards). It covers the
"Mes grilles" list and an editor built as 5 steps: **Remplir › Flèches › Définitions ›
Vérifier › Exporter**.

Branch: `autohyphen`. Nothing is committed yet.

## Decisions

- **Scope:** the full workflow, not just a restyle. Arrows, clues, checking and export each get their own editor step.
- **Panel side:** the editor panel moves to the **right** (372px). List pages have no side panel; they use a centred column up to 1200px wide.
- **Colours and fonts:** teal primary `#17645F`, ink `#2B0B17`, paper `#FBF5EE`. Archivo for the UI, JetBrains Mono for numbers, coordinates and keys.
- **Print style untouched:** the UI theme never changes the printed grid. The user's `GridStyle` (lines, `#ccc` clue cells, Roboto, arrows) is left alone; only the layers drawn on top of the grid in the editor use the UI colours.

## Done

### Phase 1: theme
- `client/src/theme/tokens.ts`: colours, overlay colours, fonts, radii.
- `client/src/theme/tokens.css`:
  - `--mf-*` CSS variables;
  - base styles for `body`, links, the focus ring, `kbd`, the scrollbar;
  - `.mf-btn` buttons and the dark-header controls (`.mf-hbtn`, `.mf-hpill`, `.mf-hstatus`).
- `client/src/theme/naive.ts`: the naive-ui `themeOverrides`, applied through `<n-config-provider>` in `App.vue`.
- `client/src/theme/heat.ts`: `heatBucket()` sorts a cell into one of the legend's four bands (≥ 200 / 50–200 / < 50 / none).
- `index.html`: loads Archivo, JetBrains Mono, Roboto and Roboto Condensed; `theme-color` is now `#2B0B17`.
- The naive-ui green `#18a058` fallbacks in `Groups.vue` and `UploadModal.vue` now use the theme variables.

### Phase 2: site header and list pages
- **`layouts/Main.vue`:**
  - new 56px dark header with logo, nav pills, a "more links" menu, save status, language and account buttons;
  - the left panel still works for the pages that use it.
- **`layouts/GridLayout.vue`, rewritten:**
  - heading and subtitle, a create button, a toolbar (`#filters` slot plus actions), the card grid;
  - delete now acts on the selected cards.
- **`views/Book.vue`:**
  - filter chips (Toutes / En cours / Prêtes / Bloquées) with counts;
  - each card shows the grid size, a status badge, the step it is at with progress, and a progress bar;
  - clicking a card opens the grid at that step.
- **`Books.vue` / `Styles.vue`:** moved to the new layout. Styles / Solutions became chips.

### Phase 3: editor layout
- **`layouts/EditorLayout.vue`:**
  - dark header: back link, title with grid size, save status, collaborators and where they are, Aide, Exporter;
  - **step bar** with live counts and a warning badge;
  - the grid in the centre and the panel on the right; on phones the panel opens as a drawer.
- **Route:** `/grid/:id/:style/:step?`. Opening a grid without a step goes to the first unfinished one (`resumeStep`).
- **`components/Editor.vue`, rewritten around the steps:**
  - the overlay follows the step: heatmap or theme in Remplir, problem highlights in Vérifier, none elsewhere;
  - under the grid: a legend, keyboard hints and a − / % / + zoom control;
  - the existing telemetry events are kept, plus a new `editor-step` event.
- **Grid overlays:**
  - heatmap uses the 4 legend colours;
  - theme heat is magenta, and the recommended word gets a 3px teal outline;
  - check highlights use the new colours (and an `unknown` colour was added);
  - `GridInput` colours come from the theme;
  - the grid frame is `isolation: isolate` with a white background, so the check highlights (`z-index: -1`) stay visible.
- **Collaborator colours** (`useCollab.ts`) now use the theme palette.

### Phase 4: step panels (`client/src/components/steps/`)
- **`FillStep.vue`:**
  - "À la main / Par thème" switch;
  - current word with large letter boxes and an "imposé par X" line, shown only when the crossing word is complete;
  - option chips: crossings (accurate method), sort order, direction;
  - word list: hover previews the word on the grid, click places it, "Voir N de plus" shows more;
  - **empty grid:** three ways to start (theme, longest word, fill everything);
  - **stuck word:** opens `BlockedSlot`;
  - "Compléter le reste" switches to the theme panel and starts its whole-grid solver (`Theme.vue` now exposes `startCompletion()`).
- **`BlockedSlot.vue`** (shared with Vérifier):
  - letters still playable under each box;
  - the crossing words that fix letters;
  - three ways out: let the solver continue, reopen a crossing word, turn the cell into a clue cell.
- **`ArrowsStep.vue`:**
  - "Tout droit / Coudée / Aucune" for each side (two right-hand exits on a split cell);
  - an option is disabled when no word starts in that direction;
  - shows the word the arrow leads to, as letter chips;
  - "N mots sans flèche" box with a "Proposer les N flèches" button, which only adds arrows that have a single possible place;
  - warning when a word gets several arrows.
- **`DefinitionsStep.vue`:**
  - ↑/↓ to move between clues, a "Définition i / n" counter;
  - labelled text box writing to the right part of the cell text (parts are separated by `\n\n`);
  - character and line counts, a "Séparer" toggle (`spaceV`), a cell preview;
  - dictionary suggestions (reuses `Definition.vue`);
  - list of all clues, where empty ones are marked "à écrire".
- **`CheckStep.vue`:**
  - impossible words come first and are shown as blocking, using `BlockedSlot`;
  - the `Grid.check` problems follow, grouped, and a click jumps to the right step and cell;
  - unknown words can be added to the dictionary;
  - an "Exporter quand même" button is always there.
- **`ExportStep.vue`:**
  - an "N points ne sont pas réglés" box with a link back to Vérifier;
  - "Grille vide / Solutions" switch and advanced options (`ExportOptionsForm`);
  - the paper format comes from the print style, shown read-only;
  - Imprimer (print the book with grid, solutions and index, then save as PDF) and SVG download;
  - the preview is drawn in the centre of the page.

### Helper modules (with tests)
- **`js/gridProgress.ts`:**
  - `computeProgress`, `resumeStep`, `gridStatus`, `gridSlots`, `slotFeeds`;
  - `rememberBlocked` / `isRememberedBlocked`, stored in localStorage.
  - It follows the same word and arrow rules as `Grid.check`, but needs no dictionary, so list pages can use it.
- **`js/slots.ts`:** `cellName` (e.g. "G0"), `slotIndex`, `slotPattern`, `crossingBounds`, `playableLetters`, `deadCells`, `deadSlots`.
- **`js/arrows.ts`:** `exitsOf`, `fedSlot`, `slotsWithoutArrow`, `proposeArrows`, `applyArrows`.
- **Tests:** `test/unit/gridProgress.test.ts`, `heat.test.ts`, `slots.test.ts`.

### Translations
New keys in `fr-fr`, `en-en` and `es-es`: `list.*`, `steps.*`, `editor.*`, `fill.*`, `arrows.*`, `definitions.*`, `check.*`, `export.*`, plus `nav.main`, `nav.more`, `buttons.select` and `collab.present`.

## Checked
- `npm run test2`: 35/35 tests pass.
- `npm run build`: succeeds.
- Manual run on a 10×10 grid in local mode, every step:
  - list page and its cards;
  - Remplir: empty grid, clue cell, letter cell, placing a word;
  - Flèches: setting an arrow, "Proposer les flèches";
  - Définitions: typing a clue;
  - Vérifier: overlays and legend;
  - Exporter.
- Type-check (`vue-tsc`): the files added for the redesign are clean. Two errors remain in `Editor.vue` (worker event types); the same code had them in the old editor.

## Left to do

| # | Item | Notes |
|---|---|---|
| 1 | **Not yet checked:** `npm run test` (stored print images, `test/Grid-view.test.ts`) | Should show the print output is unchanged. |
| 2 | **Not yet checked:** `npm run test:e2e`; also add a spec that walks through `/grid/:id/:style/{fill,arrows,definitions,check,export}` | |
| 3 | ~~Rebuild **Par thème** as the design's 3 sub-steps (Thème › Suggestions › Compléter)~~ | **Done.** `sidebars/Theme.vue` rewritten: fil du thème nav, theme-word chips, recommended cell + candidate cards ("N suites"), and the deepen-based Compléter step. New `theme.*` keys (fr/en/es). |
| 4 | ~~Export options from the design~~ | **Done.** `ExportStep.vue` panel: Contenu (solutions / index / cut marks) + Format (A4 portrait / paysage / A5 / sur mesure). Format + index/solutions/cutMarks flow through the `book-export` query into `views/print/Book.vue` → `components/Book.vue` → `Paper.vue`. Defaults keep the old output (A4 portrait, index on, no cut marks). |
| 5 | Per-word reason and score bar in the Remplir word list ("laisse 2 croisements ouverts") | The worker would need to return this data; it doesn't today. |
| 6 | ~~"Bloquée" status: stored in localStorage only~~ | **Done.** Added a persisted `blocked` flag to the `Grid` record (`grid/src/Grid.ts` + `GridState`), `gridStatus` reads it (localStorage kept as legacy fallback), and the editor writes it back on the grid so it syncs across devices. |
| 7 | ~~Keyboard: ↑/↓ to move through suggestions, Entrée to place, ⌘ Entrée to "Compléter le reste"~~ | **Done (Par thème).** `Theme.vue` suggestions list handles ↑/↓ (preview), Entrée (place) and ⌘/Ctrl+Entrée ("Compléter le reste"). The "À la main" word list still uses native Tab/Enter. |
| 8 | Restyle the remaining pages: auth, Profile, Groups, Plans, Payment, Words, Fonts, Changelog, Home | **Partially done.** Auth (`Login.vue`, `Register.vue`); nav "Mots" in main bar + "Plus" menu deduped (`layouts/Main.vue`); `Changelog.vue` → "Nouveautés" timeline; `Profile.vue` → card layout; `Groups.vue` → subtitle + "Les groupes demandent un compte" empty state; `Fonts.vue` → title + subtitle; `Words.vue` → header + body tabs; `Home.vue` → hero + "Cinq étapes" cards + rewritten manual (fr/en/es); `views/plans/Plans.vue` → "Choisir une offre" title/subtitle + translated plan cards + "actuelle" badge (added missing `plans.*` keys). Remaining: Payment (Stripe checkout). |
| 9 | ~~Remove unused code~~ | **Done.** Deleted `sidebars/{ModeControl,DefinitionEditor,Suggestion,Autofill,Buttons}.vue` and `svg-renderer/ArrowHandles.vue` (all had zero importers), and dropped the `autofill` member from the `Mode` type. |
| 10 | ~~Small fixes~~ | **Done.** Step-bar Définitions total now uses `clueSlots` (slots fed by exactly one arrow) so it matches the in-panel clue counter; the letter tooltip is `position:absolute` (no more grid scrollbar); list-card thumbnails scale their SVG to fit (`max-width/max-height: 100%`). |
| 11 | Phone width | Only the drawer is in place; the layout wasn't tested on a phone. |

## Définitions UX fixes (plan: `DEFINITIONS-UX.md`)

- **P1 pager:** "‹ Précédente / Suivante ›" text buttons around "Définition i / n"; Ctrl+Entrée / Ctrl+Maj+Entrée in the fields (new `nextDefinition` / `prevDefinition` in `js/shortcuts.ts`).
- **P3/P4 one field per clue:** each field shows Haut/Bas, the real arrow icon, the direction and the word as letter chips. The active field has a teal border and `aria-current`. Writes go through `js/definitionText.ts` (`getParagraph` / `setParagraph` / `appendToParagraph`): typing in Bas creates the `\n\n` split, emptying Bas removes it. The "Séparer" (`spaceV`) chip is gone: `spaceV` only draws a word space on letter cells and draws nothing on a definition cell.
- **Clue ↔ paragraph mapping fixed:** new `clueParagraphIndex(arrows, i)` in `grid/src/Grid.ts`, used by `Grid.check`, `slotFeeds` and the step. Before, a lone bottom-arrow clue read paragraph 1, so it was always shown as "à écrire" and flagged `nodef`, and the bottom-right exit (index 1) read the top paragraph.
- **P5 WYSIWYG preview:** `svg-renderer/utils.ts` now has `definitionLines`, `definitionArrows`, `definitionSplit` and `definitionTextSize`. `Grid.vue` and the new `DefinitionCellPreview.vue` both use them. The preview has a clickable highlight per half. Grid.vue's SVG output is byte-identical to HEAD (checked with a temporary comparison test: 10 line cases, 2 styles, 2 option sets).
- **P6:** a "Retour à la ligne auto" chip, kept in sync with `editing.autoLayoutDefinitions` through the `preferences` `update` event. Turning it on re-lays out the current cell.
- **P7:** `Definition.vue` has an optional `paragraph` prop (suggestions go into the active clue) and now emits `update`, so picking a suggestion also saves.
- **P2 overlap:** the cause was `.definition { max-height: min(900px, calc(100vh - 200px)) }` in `Definition.vue` with visible overflow. At a 700px-high window the suggestions box was capped at 500px but its content was 558px, so it spilled over "Toutes les définitions". The cap is removed. Suggestions now have their own scroll box, and the clue list is a collapsible `<details open>` grouped by cell.
- Tests: `test/unit/definitionCell.test.ts`, updated `gridProgress.test.ts`, and grid `tests/Grid.test.ts` (`clueParagraphIndex`, check `nodef`). The grid package needs `npm run build` (done) because the client uses `grid/dist`.
- Note: `npm run test` does **not** run `test/Grid-view.test.ts`, because `vitest.config.ts` only includes `test/unit` and `test/forms`. That test is also stale: its fixtures come from an old renderer and it uses hash routes.
- **Follow-up: on-grid editing of a definition cell matches the print.** The cause: `GridInput.vue` covered the cell with one opaque `<textarea>` showing the raw text (blank line included) with its own line-height. When a cell was selected, its lines were drawn in different places and the split showed as a dashed line. Now there is one field per clue (paragraph). Each field covers its half, is placed with the shared `definitionLines` / `definitionSplit`, and has transparent glyphs, so the text you see is the SVG text Grid.vue draws. The field only shows the caret and the selection.
  - Typing a blank line creates the split and moves the caret to the bottom field. Backspace at the start of the bottom field joins the two clues.
  - Focus is now set after render (`watchPostEffect`).
  - The glyphs of a selected cell match the unselected ones; the only pixel differences left are the arrow handles and the tint.
- **Follow-up: auto line wrap is on by default** (`editing.autoLayoutDefinitions: true`). Stored preferences now carry `meta.version` (`PREFERENCES_VERSION = 2`). Preferences stored without a version get auto-wrap switched on once: the pref only exists on this unreleased branch, so a stored `false` was almost always the old default saved with the other preferences. After that, the user's choice is kept. Tests: `test/unit/preferences.test.ts`.
- **Follow-up: suggestions for the active clue only.** `Definition.vue` has a new optional `letters` prop, so it searches only the active field's word. It refreshes when the field, pager, preview half or list row changes. The worker answers in order and only the answer to the latest search is shown, so stale results can't come back. The worker listener is removed on unmount. The section title and the hint name the active word.
- **Follow-up: split position for large layouts.** `getLineCaseIndex` matches unanchored regexes, so layouts missing from `lineCases` borrowed another case. For example, 4 top lines + 1 bottom line used the 3 + 1 case, and the split sat on the 4th top line. A split with an empty half used case 0, which put the split at y = 0. New `splitLayout` in `grid/src/utils.ts` (used by `splitPosition` and `arrowPositions`):
  - layouts in the table keep their exact values;
  - larger ones put the split after the last top line (`top / 4`, at most 1), with the right arrows at the middle of each half;
  - an empty half counts as one line.
  - **Print changes only** for split cells with ≥ 4 top lines (split 0.75 → 1, right arrows 0.375/0.875 → 0.5/1) and split cells with an empty half (split 0 → the table value for that layout, plus the second right arrow). Every layout in the table is unchanged.
  - An Enter typed at the end of the top clue used to vanish ("top\n" + split can't be stored). Both editors now keep it in the field (`displayParagraph`) until the next character.
- **Batch 3: coherent clue text (data first, renderer close to HEAD).**
  - **Invariant, in the grid package:** a definition cell with two clues always holds the split right after its top clue, also while the bottom clue is empty (`"top\n\n"`). `coherentDefinitionText(text, arrows)` is applied by `Grid.setText`, which every writer goes through. `Grid.coherentDefinitions()` fixes older grids when the editor opens one (`views/editors/GridEditor.vue`). `setParagraph` no longer removes the split when the bottom clue is emptied. On the grid, Backspace at the start of the bottom field joins the clues only when the cell has a single clue.
  - A one-clue cell gets no split added. A split typed on the grid is kept, because that is how a second right-hand exit becomes available in Flèches.
  - **`clueParagraphIndex`:** the first set arrow (0 → 1 → 2) has the top paragraph, the others the bottom one. A lone clue is always the top paragraph.
  - **Arrow changes:** `remapDefinitionText(text, before, after)` is called by `Grid.setArrow`, so it covers ArrowsStep, `applyArrows` and the on-grid arrow handles.
    - Each surviving clue keeps its text, even when it moves between top and bottom.
    - A removed clue's text is erased; going from two clues to one leaves a single clue with no split.
    - A new clue starts empty, or takes text no clue owned (text written before any arrow).
    - Straight ↔ bent on the same exit keeps the text.
    - Tests cover every single-arrow change between all subsets of {0, 1, 2}, plus the three-clue cases.
  - **Preview:** `DefinitionCellPreview.vue` draws the cell with `Grid.vue` itself, on a 1 × 1 copy of the grid, cropped with a viewBox and scaled with CSS. Only the frame and the clickable halves are drawn separately, and they are never printed.
  - **Auto-wrap measuring:** while Roboto is loading, the canvas measures with a narrower fallback font ("capitale de" measures 58px instead of 67px at 13.5px), so a line could look like it fits. Now every writer calls `relayoutWhenFontReady`, which waits for `document.fonts.load` of the exact font and lays the cell out again. The font family is quoted in the canvas font string, and the width limit is the cell minus the grid line. Tests: `test/unit/definitionFont.test.ts`.
  - **Print vs. HEAD:** `Grid.vue`'s output is byte-identical for every layout in the table. The only differences come from `splitLayout`, and both are real renderer bugs:
    - Split cells with an empty half: HEAD's unanchored regex needs non-empty lines, so `"top\n\n"` was drawn as case 0 (split at y = 0, a single right arrow at mid-height). The coherent data relies on this fix.
    - Split cells with 4 or more top lines: they borrowed the 3 + 1 case, so the split sat on the 4th line. Now the split is at the bottom edge and the right arrows at 0.5 / 1.
    - For empty-half cells, `getOffsetY` now uses the same table case as the split. This only shows with custom line spacings.
- **Batch 4: list pages, dialogs, style editors, auth, Mots / Polices / Offres.**
  - **Shared:**
    - `MfDialog.vue` is the frame for every dialog.
    - New global classes in `tokens.css`: `.mf-field`, `.mf-input`, `.mf-select`, `.mf-textarea`, `.mf-badge`, `.mf-choice`, `.mf-tabs`, `.mf-empty`, `.mf-icon-btn`.
    - `GridLayout.vue` has a slot API: `toolbar`, `selection`, `empty`, `card-*`. Selection is by checkbox, with a dark selection bar.
  - **Mes grilles / livre (`views/Book.vue`):**
    - local-mode banner and status filters;
    - empty state with three ways to start (new grid, start from a theme via `?fill=theme`, import);
    - cards with a badge, the progress detail and a relative date;
    - on a book page: book settings (styles), numbered cards, drag-to-reorder that saves `book.grids`;
    - `?new=1` and `?import=1` open the matching dialogs.
  - **Dialogs:**
    - NewGrid: size presets.
    - Import: Fichiers / JSON tabs; replaces ImportGridModal.
    - Copy to a book: copy / reuse, plus move inside a book; also creates a new book.
    - Grid, book and style options.
    - Export: SVG preview.
    - Upload and Font.
  - **Livres:** stacked-sheet thumbnails and an add tile. `api.createBook`.
  - **Styles:** filters, badge and usage line (`js/styleUsage.ts`). The style editors share `StyleEditorLayout.vue`: settings on the left in collapsible sections with mono summaries, preview on one of your grids, zoom. The solutions page has an empty state when there is no grid.
  - **Mots / mots interdits:** `WordList.vue`, with search, length filter and suggestions for bans.
  - **Polices:** drop-zone empty state and sample glyphs.
  - **Auth:** forgot password, sent email, password reset. The shared styles moved to `layouts/NotLoggedin.vue`. **Offres:** confirm-selection summary card.
  - **i18n:**
    - Every new key is in fr, en and es.
    - en-en.ts had a duplicated `plans` block, which hid half of its keys; it is merged now.
    - Style labels renamed: "Taille des cases", "Épaisseur des traits", etc.
  - **Decisions:**
    - Grids have no update date, so lists say "triées par date de création".
    - "Déplacer" only exists inside a book, because Mes grilles lists every grid.
  - Tests: `test/unit/listHelpers.test.ts`.
  - Not reworked in this batch: Groupes, Profil, the Plans.vue cards, Payment.vue. Payment's `billing.*` keys were already missing before this branch.
