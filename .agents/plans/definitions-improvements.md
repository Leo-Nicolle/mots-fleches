# Definitions improvements: coverage, reuse, inflection, and the three other locales

Status: phase A done (2026-12-05), phases B and C pending · owner: none · detail: [`plans/definitions/DEFINITIONS-COVERAGE.md`](../../plans/definitions/DEFINITIONS-COVERAGE.md),
clue curation spec: [`plans/definitions/CLUE-CURATION.md`](../../plans/definitions/CLUE-CURATION.md)
· notes: [`.agents/notes/definition-inflection.md`](../notes/definition-inflection.md),
[`.agents/notes/rust-pos-tagger.md`](../notes/rust-pos-tagger.md)

## Goal

Every dictionary word should have a definition, without shipping one clue-list per
inflected form. Reuse the lemma's definition (via Morphalou lemmatization), store
the map of `form → lemma + morpho`, and — for French — re-inflect the lemma's clue
to agree with the answer (*définition accordée*). Do the same for Spanish and
English. Along the way: keep the source data faithful (accents, word spaces) and
dedupe the clue lists.

## Current state (done)

Runtime resolution and inflection are built and working end-to-end. The approach
**reverted from the earlier "merge onto lemma" idea**: `definitions.txt` is now
**per-form** again (a form's own clues are already in its own inflection), and
coverage comes from a runtime lemma fallback, not a build-time merge.

- **`scripts/build-definitions.mjs`** — emits only `morphalou-map.txt` (TSV
  `FORM→LEMMA+CATEGORIE+GENRE+NOMBRE+MODE+TEMPS+PERSONNE`, one line per candidate
  lemma that has clues, 445k lines / 26.9 MB). `definitions.txt` passes through
  unchanged. 71.6% of the 440k forms resolve via own clue or a defined lemma.
- **Runtime resolution** (`client/src/worker/utils/definition-search.ts`):
  `getDefinitions` does **form-first** (own clues) then **lemma fallback** (the
  lemma's clues, re-inflected to the form's morpho, under a note
  `"féminin pluriel de L"`).
- **Inflection (définition accordée)** — reverse map (`lemma → surface forms`) +
  a closed-class table (`il→elle→ils→elles`, `un→une→des`, `le→la→les`,
  `mon→ma→mes`, …) + subject/verb conjugation to 3rd person + number.
- **Rust/WASM POS tagger** (`nlu/`) — an averaged-perceptron UPOS tagger (port of
  spaCy's tagger), trained on `UD_French-GSD`, **96.79%** test accuracy. 71 KB
  wasm + 8.9 MB model in `client/public/fr-upos.{wasm,bin}`. It disambiguates
  homonyms during inflection (`vit` = VERB not noun, `habite` = VERB not
  adjective) and replaced the hand-rolled category-guessing heuristics.

Known limitations (need data, not code — see Phase A):
- masculine↔feminine **noun** pairs (`habitant→habitante`) are separate lemmas in
  Morphalou;
- accent-stripped homonyms (`né` vs the negation `ne`) still collide where even
  the corpus cannot separate them — phase A re-accented what it could prove
  (`été`, `tête`, `matière`, participles) and left the coin flips alone;
- the source data itself is inconsistent (`DÉTIENS` next to `EMPECHER`), so the
  re-accented clue text is only as faithful as the corpus is.

## Phase A — Store the source faithfully (cleanup + re-accent + composed words) — **done**

One refactor, three outcomes. Principle: **store the source as-is, fold
(accent-/separator-strip) only for the grid-answer match key.**

Shipped (see `.agents/notes/definition-inflection.md` for the mechanics):

- **A1** — `definitions.txt` keys and clue text now carry accents
  (`AALÉNIEN`, `MATIÈRE TEXTILE VÉGÉTALE`, `ÉTÉ`), and `morphalou-map.txt`'s
  `FORM`/`LEMMA` are faithful (`DÉCHIFFRÉ`, `AIMÉE`). Accents come from the
  source where it already had them (12k keys), else from the FastText vocabulary
  ordered by frequency, else from `dico.txt`; an ambiguous key less than
  `--accent-ratio` (default 4×) ahead of its runner-up keeps the source spelling
  (`ne`/`né`, `abaisses`/`abaissés`). A participle line of the map always takes
  the accented ending, a finite verb form never does. Only the key is folded
  (`normalizeWord`), so the grid still matches bare letters.
- **A2** — composed answers keep their spaces end-to-end: `dico.txt` already had
  them (716 entries) but the fold dropped them. The dictionary now exposes the
  spaced form (`foldSpacing`, `buildSpacedForms`, `Dico.spaced`,
  `workerController.spaced`) and `Grid.setWord` writes a space as a **wall** on
  the preceding cell (`spaceH`/`spaceV`) instead of consuming one — the existing
  thicker-wall rendering. Wired into all placement paths (`Editor.onClick`,
  `Theme.commitWord` + undo restores the walls, the suggestion worker's
  auto-fill). A hyphen is a boundary like a space, so `WAGON-SALON` draws a wall
  too (an apostrophe does not: `L'ENVERS`); ligatures are not folded.
- **Ambiguous folds** — a bare answer often stands for several real words
  (`NE` = the negation and *né*; `COTE` = *cote*, *coté*, *côte*, *côté*;
  2 781 folds have 2–5 spelled readings). The resolver now returns **one result
  per reading** (each with its own title and clues) instead of merging them
  under a single title, so every reading's clues are found.
- **A3** — dedupe on the folded clue string, keeping the accented survivor:
  build time (124 284 source lines → 114 488 forms, 61 745 duplicate clues and
  9 796 folded-twin lines merged) and runtime (the assembled own + lemma list,
  across sources).

Suggestions now **show** the faithful spelling while the slot keeps the fold
(`ÉTÉ`, `ARC-EN-CIEL`, `À LA BONNE FRANQUETTE` in the fill/theme lists): a
`folded → spelled` map built once per locale load (~160 ms, 32 318 entries), no
new data file, ambiguous folds and one/two-letter answers left bare.

Also fixed on the way: `dico.txt` had ~1 100 entries glued by a missing comma
(`ABÂTARDI\nABÂTARDIR`) — the build now splits on newlines too and rewrites a
clean, deduped word list.

Remaining (data, not code): the `né`/`ne` homonym (Morphalou does not conjugate
`naître`, so a participle answer keeps the `NE` title while its clues are about
*né*), accents the corpus and dictionary both lack, and 104 ligature words
(`Œ`/`Æ` survive the fold — folding them would mean rebuilding the embeddings).

### Original sketch (kept for the reasoning)

#### A1. Re-accent the dictionary + definitions + map

Keep the source's accents in `dico.txt`, `definitions.txt` clue text, and the
`LEMMA`/surface forms of `morphalou-map.txt`. Only the **lookup key** stays
folded (grid cells hold bare letters; users type without diacritics).

- Fixes the `né`/`ne` tagger collision, and lets inflected clues render
  `déchiffrer`/`né`/`été` instead of `dechiffrer`/`ne`/`ete`.
- The existing `normalize`/`normalizeDictWord` (accent-strip) becomes the
  *fold*, applied at load; the raw form is kept for display and the reverse map.
- Caveat: the Lexique source is itself inconsistently accented (`DÉTIENS` next to
  `EMPECHER`); "with accents" = preserve what the source has, not re-add them.

#### A2. Composed words: recover spaces, draw the thicker wall

`dico.txt` was generated by stripping spaces from multi-word answers
(`À CONTRE-LUMIÈRE` → `ACONTRELUMIERE`). Store the spaces back and use them to
mark word boundaries on the grid.

- The grid **already** renders `spaceH`/`spaceV` as a thicker wall (`spaceSize`,
  style-configurable), collab-synced, with a manual `|`/`_` toggle. This is
  "auto-feed a latent feature", not new rendering.
- Change is in **placement** (`setWord` + fill/theme/autofill paths): write
  letters into cells, and for each space set `spaceH` (horizontal) / `spaceV`
  (vertical) on the boundary cell instead of consuming a cell.
- Scope: **spaces only** become walls. Hyphens (`ARC-EN-CIEL`) and apostrophes
  (`L'ENVERS`) stay folded with no wall (French convention).
- Words list needs both forms: keep the spaced source and fold on load, or a
  `folded → spaced` map.

#### A3. Dedupe the clue lists

Two layers, both cheap `Set` passes on the **accent-folded** clue string (keep the
accented survivor):

- **build time** — dedupe each form's clue list (`CRYPTER` appears twice for
  `CODER`). Restores the dedup the old lemma-merge build had.
- **runtime** — dedupe the assembled `own + inflected-lemma` list, since
  inflection re-creates collisions (two `CRYPTER` → two `cryptai`). Dedupe across
  the *whole* result, not per source.

Skip fuzzy "near-duplicate" collapsing (`bas rouges` ≈ `chiens bas rouges`) —
measured to be nearly useless anyway (content-word similarity catches 1 pair in
190 on the `NAÎTRE` block); the offline curation pass owns that problem, see
[`plans/definitions/CLUE-CURATION.md`](../../plans/definitions/CLUE-CURATION.md).

## Phase B — Spanish + English

The French machinery is locale-specific in three places; each needs a per-locale
equivalent. The Rust tagger is language-agnostic (just retrain), so that part is
cheap.

1. **B1. POS tagger** — retrain the `nlu/` perceptron on `UD_Spanish-GSD` (or
   `AnCora`) and `UD_English-EWT` (or `GUM`). No crate changes; emit
   `es-upos.{wasm,bin}` / `en-upos.{wasm,bin}`.
2. **B2. Morphology map** — extract `form → lemma + morpho` per language:
   - **Spanish**: a Morphalou equivalent (rich inflection, like French). Extract
     form→lemma+features from the UD Spanish treebank (CoNLL-U `FEATS` column), or
     use a Spanish lexicon (Freeling dictionary / spaCy `es_core_news` at build
     time). Needs a reverse map for re-inflection.
   - **English**: inflection is simple (plural `-s`, `-ed`, `-ing`). A small
     rule-based lemmatizer/inflector + closed-class table likely suffices; assess
     whether the lemma fallback is even needed (English dictionaries don't have the
     conjugation explosion, so coverage may already be high).
3. **B3. Closed-class tables + inflection rules** per language
   (`he→she→they`, `a/an/the`, `un/una/unos/unas`, …; Spanish verb agreement).
4. **B4. Locale-aware worker** — `definition-search.ts` currently hardcodes the
   French `FUNCTION_WORDS` table and expects `morphalou-map.txt`. Parameterize on
   the locale (which morphology file, which tables, which tagger model), loaded
   from the locale zip the way `morphalou-map.txt` is today.

Priority note: the inflection agreement matters most for French (strict
*définition accordée*); assess after B1 whether English needs full re-inflection
or just the lemma fallback + note.

## Phase C — Remaining from the original plan

1. **Part A UI** — `?` button on each candidate word in `FillStep.vue` (popover:
   own clue / "forme de LEMMA" + clues / "≈ nearest"); a one-line "meaning" under
   the matched word in `Definition.vue`.
2. **Part D checker** — in `CheckStep.vue`, assert the *user-typed* clue's head
   word is inflected like the answer (advisory warning), using the same
   genre/nombre/mode/temps/personne data that drives inflection.
3. **Clue curation + B3 residue** — DeepSeek batch over the ~54k lemmas with no
   clue (order by Lexique383 frequency; cache; idempotent), Wiktionary
   shortest-sense for the rare tail.
   **Curation first** (spec: [`plans/definitions/CLUE-CURATION.md`](../../plans/definitions/CLUE-CURATION.md)):
   phase A removed fold-duplicates, but the source still *piles* several words
   into one line (`NE` = 53 clues for *né*, the letter `N`, the adverb…) and
   *floods* one sense with paraphrases (`NAÎTRE` has 20 clues, of which a
   lexical near-duplicate test catches 1 pair in 190). 5 792 lines have > 12
   clues; 2 886 long lemmas reach 23 934 forms through the fallback. The pass
   keeps clues verbatim (indices, so nothing is invented), splits a pile into
   one line per spelled reading (the runtime already renders one block per
   line), caps at ~8 per reading, and is cached/idempotent. Same provider
   adapter as B3 and C4.
4. **Part C BYOK** — provider + key in settings; adapter reused by the batch and
   on-the-fly generation via `setUserDefinitions`.

## Where the code goes

- Build: `scripts/build-definitions.mjs` (done), + accent/composed-word handling.
- Rust tagger: `nlu/` (done), retrained per locale.
- Worker: `client/src/worker/index.ts` (locale fetch),
  `client/src/worker/utils/definition-search.ts` (resolution + inflection),
  `client/src/worker/utils/french-pos.ts` (tagger loader),
  `client/src/worker/workers/definition.ts`.
- Grid placement (spaces): `grid/src/Grid.ts` (`setWord`), fill/theme/autofill.
- UI: `client/src/components/steps/FillStep.vue`,
  `client/src/components/sidebars/Definition.vue`, new popover component;
  `client/src/components/steps/CheckStep.vue` (checker).

## Done when

- Accents and word spaces are preserved end-to-end; the grid draws a thicker wall
  at composed-word boundaries; clue lists are deduped.
- Spanish and English resolve and re-inflect like French (or, for English, are
  explicitly scoped down after measuring coverage).
- `?` shows a meaning for every candidate word; the definitions panel shows a
  short definition; the checker flags inflection mismatches as advisory warnings.
- `build-definitions.mjs` covers all missing forms via lemma reuse and logs the
  residue; B3 fills the rest.
- Unit tests for the lemma-map load, form→lemma resolution, accent-folding, and
  the tagger; existing `npm run test` / `npm run build` pass.
