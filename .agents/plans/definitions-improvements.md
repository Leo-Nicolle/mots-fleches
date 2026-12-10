# Definitions improvements: coverage, reuse, inflection, and the three other locales

Status: **phases A and B done** (2026-12-05) — fr, es and en each ship a clue
list and a morphology map, and all three resolve in the worker; **French coverage
is complete** (residue generated, `fr-fr.zip` at 100.0 % of 440 282 forms);
**phase C continues** with curation, learning UI, checker and BYOK · owner: none
· attribution: [`../../ATTRIBUTION.md`](../../ATTRIBUTION.md)
· detail: [`definitions/DEFINITIONS-COVERAGE.md`](definitions/DEFINITIONS-COVERAGE.md)
· clue curation spec: [`definitions/CLUE-CURATION.md`](definitions/CLUE-CURATION.md)
· notes: [`.agents/notes/definition-inflection.md`](../notes/definition-inflection.md),
[`.agents/notes/locale-morphology.md`](../notes/locale-morphology.md),
[`.agents/notes/clue-sources.md`](../notes/clue-sources.md),
[`.agents/notes/clue-generation.md`](../notes/clue-generation.md),
[`.agents/notes/rust-pos-tagger.md`](../notes/rust-pos-tagger.md)

## Goal

Every dictionary word should have a definition, without shipping one clue-list per
inflected form. Reuse the lemma's definition (via Morphalou lemmatization), store
the map of `form → lemma + morpho`, and — for French — re-inflect the lemma's clue
to agree with the answer (*définition accordée*). Do the same for Spanish and
English. Along the way: keep the source data faithful (accents, word boundaries)
and dedupe the clue lists.

## Status at a glance

| area | state |
|---|---|
| faithful data: accents in `dico.txt` / `definitions.txt` / `morphalou-map.txt` | **done** (A1) |
| compound answers: word walls for spaces **and** hyphens in the grid | **done** (A2) |
| clue-list dedupe, build time and runtime | **done** (A3) |
| runtime resolution: own clues, lemma fallback, *définition accordée* | **done** |
| ambiguous folds: one definition block per spelled reading (`NE` / `NÉ`) | **done** (follow-up) |
| suggestions show the faithful spelling (`ÉTÉ`, `ARC-EN-CIEL`) | **done** (follow-up) |
| POS tagger per locale (`fr` 96.79 %, `es` 95.53 %, `en` 93.39 %) | **done** (B1) |
| morphology map per locale (Morphalou / FreeLing / Wikcionario) | **done** — fr 445 739, es 262 351, en 57 153 lines (B2) |
| closed-class tables + note wording per locale | **done** (B3) |
| locale-aware definition worker | **done** (B4) |
| clue data for es/en (was 0 bytes in both) | **both shipped**: es 76 660 lines, en 200 903 |
| forms resolvable | **fr 100.0 %** (was 71.7 %) · es 51.2 % · en 36.8 % |
| residue generation (`generate-clues.mjs` + `lib/llm.mjs`) | **done** — 124 580 clues merged, $2.90, 29 min; 121 forms left, 99 of them recoverable and 21 are `dico.txt` artifacts (C3) |
| clue curation (floods, piles, Spanish shortening) | **spec'd**, not built (C3) |
| learning UI (`?` popover), checker, BYOK | **checker done** (fr, advisory, plan part D) · `?` popover and BYOK **not started** (C1, C4) |
| attribution of the shipped data | **documented**, decisions open ([`ATTRIBUTION.md`](../../ATTRIBUTION.md)) |

## Current status (2026-12-05)

| | fr-fr | es-es | en-en |
|---|---|---|---|
| zip | 10.86 MB (was 8.24) | 3.62 MB | 8.98 MB |
| `definitions.txt` | 21.98 MB, 239 068 lines (114 488 source + 124 580 generated) — *source not recorded in the repo* | 3.46 MB, 76 660 lines — Wikcionario, first sense per lemma | 17.54 MB, 200 903 lines — xd crossword corpus |
| morphology file | `morphalou-map.txt` 27.0 MB, 445 739 lines — Morphalou 3.1 | `morpho-map.txt` 13.5 MB, 262 351 lines — FreeLing + Wikcionario | `morpho-map.txt` 2.36 MB, 57 153 lines — FreeLing |
| **forms resolvable** | **100.0 %** (440 161; 121 left, 99 recoverable) | **51.2 %** (233 844) | **36.8 %** (208 652) |
| clues re-inflected | yes | yes | no (`inflect: false`, see B3) |

Spanish and English were at **0 %** before this work: their `definitions.txt` was
a 0-byte entry, so no word of either locale resolved anything.

Verified end-to-end by loading the shipped zips in
`client/test/unit/definitions-locales.test.ts` (own clue, gerund, plural, verb
tense, and a word with nothing) and by inspecting `client/dist/` after a build;
the generated French lines were re-read through the same runtime rule
(239 068 lines, no new folded collisions, `unzip -t` clean).
Whole suites: client 215, scripts 84, grid 108, auto-fill 180; `vite build`
passes.

**What is left:** C3 curation (Spanish glosses over 60 characters — the gap from
51.2 % to the 63.9 % ceiling — plus the French paraphrase floods), C1/C4 (the
`?` popover, BYOK), and the two attribution decisions in
[`ATTRIBUTION.md`](../../ATTRIBUTION.md). **The checker (C2, plan part D) shipped
for French**: the check step now lists the clues whose head word is not inflected
like its answer (*définition accordée*, advisory — 2.2 % of the shipped clues on
a 4 054-pair sample; see
[`notes/definition-inflection.md`](../notes/definition-inflection.md#the-check-step-définition-accordée)).
The French residue is generated
(124 580 lines, $2.90 — [`notes/clue-generation.md`](../notes/clue-generation.md));
a repair run with `--max-len 48` recovers 99 of the 121 leftovers from text
already paid for, and the last 21 are `dico.txt` artifacts (`V1`, `J3`,
`INSTAR À L' _ DE`).

## Shipped: the data files (fr-fr)

Built by `scripts/build-definitions.mjs` — which now **rewrites** the files rather
than passing them through. `node scripts/build-definitions.mjs --rewrite
--write-zip` re-derives everything from `dico.txt` in ~50 s (≈100 s when the
1.2 GB FastText corpus is read as the accent source; `--freq off` skips it).

| file | shape | today |
|---|---|---|
| `dico.txt` | comma-separated word forms, **faithful** | 460 587 entries → 440 308 distinct folds (716 with a space, 5 682 with a hyphen); the ~1 100 entries glued by a missing comma are split |
| `definitions.txt` | `FORM,"clue1","clue2",…`, **per form**, faithful spelling | 114 488 lines, 14.0 MB; accented keys and clue text, fold-deduped |
| `morphalou-map.txt` | TSV `FORM→LEMMA+CATEGORIE+GENRE+NOMBRE+MODE+TEMPS+PERSONNE` | 445 739 lines, 27.0 MB; `FORM`/`LEMMA` carry the faithful spelling (`DÉCHIFFRÉ`, `AIMÉE`) |

**71.7 %** of the 440 308 forms resolve through their own clue or a defined lemma.
Only the **key** is folded (`normalizeWord`), so the grid still matches bare
letters.

Accent policy (see the notes for the full rule): the source spelling wins where it
already had one (12k keys, e.g. `NAÎTRE`, `CARRÉE` beside its folded twin
`CARREE`); otherwise the FastText vocabulary ordered by frequency, but only when
it beats the runner-up by `--accent-ratio` (default 4×), so a genuine coin flip
(`ne`/`né`, `abaisses`/`abaissés`, `cote`/`côté`) keeps the source spelling. A
participle line of the map always takes the accented ending (`ABAISSÉ`, `NÉ`,
`DÉCHIFFRÉ`, `COTÉE`), a finite verb form never does (`ABAISSE`, `DECHIFFRE`).

## Shipped: the runtime

- **`definition-search.ts`** — `getDefinitions` is **form-first** (own clues) then
  **lemma fallback** (the lemma's clues, re-inflected to the form's morpho, under
  a note `"féminin pluriel de CHATTE"`). A fold that covers several words returns
  **one block per spelled reading** — `NE` → `NE`, `NÉ`, and the `NAÎTRE`
  participle through the fallback; `COTE` → *cote*, *coté*, *côte*, *côté* (2 781
  keys have 2–5 readings) — and the assembled lines are deduped on their fold
  across all sources and readings.
- **Inflection (définition accordée)** — reverse map (`lemma → surface forms`,
  which must carry the *spelled* form: reading the fold back stripped accents off
  a re-inflected clue, fixed in phase B) + a closed-class table
  (`il→elle→ils→elles`, `un→une→des`, `le→la→les`, `mon→ma→mes`, …) + subject/verb
  conjugation to 3rd person + number. The table and the note wording come from the
  locale's **profile** (phase B), so the resolver itself is language-agnostic.
- **Rust/WASM POS tagger** (`nlu/`) — averaged-perceptron UPOS tagger (port of
  spaCy's), trained on `UD_French-GSD`, **96.79 %** test accuracy; one 71 KB kernel
  (`client/public/upos.wasm`, phase B: it is language-agnostic) + 8.9 MB models
  per locale (`{fr,es,en}-upos.bin`, git-ignored — rebuild them with `nlu/`;
  commit 7cf8e96 stopped tracking the models). It disambiguates homonyms during
  inflection (`vit` = VERB, `habite` = VERB) and replaced the hand-rolled
  heuristics. It now reads *accented* clue text, so it sees `déchiffré` and
  `né`.
- **Display** — suggestion lists show the faithful spelling while the slot keeps
  the fold: a `folded → spelled` map built once per locale load (32 296 entries,
  ~160 ms, no new data file; ambiguous folds and one/two-letter answers stay
  bare). The definitions panel already shows faithful titles
  (`À POSTERIORI`, `ÉTÉ`).

## Shipped: compound answers on the grid

`dico.txt` keeps the word boundaries the fold drops, and the grid draws them as
the existing thicker wall (`spaceH`/`spaceV`, `style.grid.spaceSize`, collab-
synced):

- **a space** (`À LA BONNE FRANQUETTE`, 716 entries) **and a hyphen**
  (`WAGON-SALON`, `ARC-EN-CIEL`, 5 682) are boundaries; an apostrophe is not
  (`L'ENVERS`, `AUJOURD'HUI` stay solid). 6 226 keys, 6 684 walls.
- `Grid.setWord` writes a space as a wall on the preceding cell instead of
  consuming one, and clears its own direction's walls as it writes.
- Wired into every placement path: `Editor.onClick`, `Theme.commitWord` (with undo
  restoring the walls), the suggestion worker's auto-fill. `Dico.spaced` /
  `workerController.spaced` return the walled form, or the bare fold when the word
  has no boundary, so `Grid.setWord` never sees an accent or a separator.

## Tests

| suite | tests | covers |
|---|---|---|
| `scripts/build-definitions.test.mjs` | 13 | the fr accent picker, folds, dico cleanup |
| `scripts/build-morphology.test.mjs` | 19 | UD/FreeLing → map (EAGLES + Penn decoders), one row per reading |
| `scripts/build-clues.test.mjs` | 11 | the clue extractor (first sense, kept lemmas, length cap) |
| `client/test/unit/definitions.test.ts` | 36 | the fold, spaced/display maps, resolution, accents kept on re-inflection, and the *définition accordée* checker (nouns, adjectives, verbs, the laid-out clue `CRITIQUE-\nRONT`, what it leaves alone) |
| `client/test/unit/definitions-locales.test.ts` | 21 | locale profiles, Spanish agreement (`el`/`él`), English scoped down, and **seven end-to-end reads of the shipped zips** |
| `client/test/unit/pos-tagger.test.ts` | 5 | loads the real `upos.wasm` with the es/en models and proves a language switch replaces the model (the one thing the `OnceLock` would silently break) |
| `client/test/forms/CheckStep.test.ts` | 5 | the checker's section: the row rendered and its action (apply the rewrite, or open the exact clue), the step bar's wording, silence when the grid is clean |
| `client/test/forms/DefinitionsStep.test.ts` | 2 | the definitions step opens the clue the check step names (`focusLine`), not the direction's first one |
| `client/test/forms/Definition.test.ts` | 2 | a clicked suggestion **replaces** the clue of the field being edited (and only its own paragraph) |
| `client/test/unit/definitions-locale.test.ts` | 13 | the real fr zip, including four reads of the checker on it; skips without it |
| `client/test/unit/gridProgress.test.ts` | 12 | the slots' progress, and the checker's pairs: a clue read as drawn, its paragraph, a two-arrow slot skipped, a stale answer dropped |
| `client/test/unit/definitionCell.test.ts` | 25 | the cell's two paragraphs (read, write, split) and `replaceHeadWord` (case, a word the layout split, punctuation) |
| `scripts/generate-clues.test.mjs` | 23 | the residue is the runtime's unresolvable set, clue validation, the cache, an idempotent merge |
| `scripts/llm.test.mjs` | 13 | the DeepSeek adapter against a fake `fetch`: thinking off, retries, fatal 401, JSON salvage |
| `grid/tests/Grid.test.ts` | +9 | composed-word placement |

Whole suites: **client 260, grid 108, auto-fill 180, scripts 84**; `vite build`
passes, and the client type-check is unchanged from its pre-existing baseline.
The `scripts/` suites run with `node --test scripts/*.test.mjs` (they are not in
CI).

## Decisions taken during phase A (vs the original sketch)

1. **Hyphens are walls too**, not spaces only: a suggestion shown as
   `WAGON-SALON` must not land solid. Apostrophes still are not.
2. **The accent source is the corpus, not the Lexique source**: `dico.txt` carries
   a faithful spelling for only ~29 % of clue words, so the frequency-ordered
   FastText vocabulary fills the rest — with a dominance ratio so it never
   guesses.
3. **The build rewrites `definitions.txt` and `dico.txt`**, rather than only
   emitting the map (that became possible once fold-twins could be merged and the
   glued dico entries split).
4. **One block per reading** instead of one merged entry per fold: the merge was
   losing which word a clue belonged to.
5. **Display forms are built at load**, not shipped: 32 k entries cost ~160 ms
   once per locale load and no data file, and it works for every locale (B later
   needs no build step for it).

## Known limitations (and where each is owned)

- **Paraphrase floods and piles** — the source still lists many clues for one
  sense (`NAÎTRE`, 20) and folds several words into one line (`NE`, 53 clues for
  *né*, the letter `N`, the adverb, junk). Lexical dedupe cannot fix either
  (content-word similarity catches 1 pair in 190 on `NAÎTRE`). Owned by **C3** →
  [`definitions/CLUE-CURATION.md`](definitions/CLUE-CURATION.md).
- **Masculine↔feminine noun pairs** (`habitant→habitante`) are separate lemmas in
  Morphalou, so the fallback does not join them in fr-fr. The per-locale
  morphology sources are in place now (B2), but Morphalou itself still lists the
  two as different lemmas.
- **Ligatures are not folded** (`Œ`/`Æ` survive the fold, 104 words, e.g.
  `CLIN D'ŒIL` → key `CLINDŒIL`); folding them would mean rebuilding the
  embeddings asset.
- **Ambiguous folds in the *display*** stay bare (`NE`, not `NÉ`): picking one
  would be a guess. The panel's per-reading blocks are where the readings show.
- **Accents the corpus and the dictionary both lack** stay unaccented
  (`VEGETALE` where neither lists `VÉGÉTALE`).
- **Spanish clues are definitions, not clues** — Wikcionario glosses, capped at 60
  characters, so es-es resolves 51.2 % of its forms (30.5 % at a clue-length cap
  of 32). Shortening them is the C3 pass; there is no open Spanish crossword clue
  database to take them from instead.
- **English morphology is thin** — 22 821 lemmas from FreeLing's English
  dictionary, 8.9 % of the forms, and the clue corpus already clues the inflected
  forms, so the map reaches only 7 750 forms beyond the clues. Worth reassessing
  once C3 touches English.
- **English is not re-inflected** (`inflect: false`): a lemma's clues are shown as
  written under their note (`"plural of HOUSE"`). The corpus clues every inflected
  form anyway, so the note is an extra block rather than the only source.
- **fr-fr's own data has no recorded source** — `dico.txt` and `definitions.txt`
  predate this work and nothing in the repo says where they came from. See
  [`ATTRIBUTION.md`](../../ATTRIBUTION.md).

## Shipped: phase B — Spanish + English

The French machinery was locale-specific in three places: the closed-class
tables, the morphology file, and the tagger model. Each has a per-locale
equivalent now, and the resolver itself is language-agnostic
(`client/src/worker/utils/locale-profile.ts` holds the data).

**B1. POS tagger — done.** The same `nlu/` perceptron trains on any UD treebank:
`UD_Spanish-GSD` → **95.53 %** test accuracy, `UD_English-EWT` → **93.39 %**
(fr stays 96.79 %). No crate change, but the kernel turned out to be
*language-agnostic*, so `fr-upos.wasm` became the single committed
`upos.wasm` (71 KB) and a locale brings only its 8.9 MB `{locale}-upos.bin`
(git-ignored). The loader compiles the kernel once and instantiates **one model
at a time** — the Rust side keeps the model in a `OnceLock`, so a second
`nlu_load` on the same instance is silently ignored.

**B2. Morphology map — done, and measured.** `scripts/build-morphology.mjs`
derives `morpho-map.txt` from up to three sources, richest morphology wins:
a UD treebank (`--treebank`, `FEATS` → genre/nombre/mode/temps/personne), a
**FreeLing dictionary** (`--freeling`, `form lemma TAG`, EAGLES or Penn — a
pre-expanded paradigm list, the Morphalou equivalent), and Wikcionario
`form_of` links (`--kaikki-forms`, lemma only). Coverage, on the shipped data:

| | es-es | en-en |
|---|---|---|
| UD treebanks (1.5 M tokens) | 3.6 % | 5.4 % |
| **FreeLing** | **69.3 %** | 11.1 % |
| + Wikcionario `form_of` | **97.4 % of forms linked** | — |
| map lines shipped | 262 351 | 57 153 |
| **forms resolvable on the shipped zip** | **233 844 = 51.2 %** | **208 652 = 36.8 %** |

A treebank alone was the wrong tool — it attests only what its corpus contains,
while FreeLing *is* a paradigm list. Both zips now ship clues and a map: es-es
3.62 MB, en-en 8.98 MB, fr-fr unchanged at 8.24 MB. Spanish's remaining gap is
clue length (51.2 % at a 60-character cap, 30.5 % at 32) — C3's rewriting pass.
English's map adds only 7 750 forms over its own clues, because the xd corpus
clues inflected forms directly; the note ("plural of HOUSE") is an extra block,
not a replacement. One line per `(form, lemma, reading)`: keeping `houses → house`
as both a noun plural and a verb form is what makes that note read correctly.

**B3. Closed-class tables — done.** Per locale: agreeing determiners and
pronouns (`el→la→los→las`, `un→una→unos→unas`, `él→ella→ellos→ellas`,
`este`/`ese`/`aquel`, `mucho`, `todo`, `algún`/`ningún`; English `this/these`,
`that/those`), the words that close a head noun phrase (`DE`, `DEL`, `POR`… /
`OF`, `IN`…) and those that open a clause (`ÉL`, `YO`, `HAY`… / `HE`, `THEY`…),
and the note wording (`"femenino plural de CASA"`, `"plural of CAT"`). The
Spanish table is keyed on the **spelled capitals**, not the fold: `el` (the) and
`él` (he) fold alike, and agreeing one into the other would be wrong.

**B4. Locale-aware worker — done.** `WordsSearch` takes a `LocaleProfile`
(default `frFr`, so every existing caller and test is unchanged), the definition
worker builds it from the locale it is loading, `_fetchLocale` reads
`morpho-map.txt` then `morphalou-map.txt`, and the model is (re)loaded per locale.

Decisions taken during phase B:

1. **One WASM kernel, not one per locale.** The plan asked for
   `es-upos.{wasm,bin}` / `en-upos.{wasm,bin}`; the kernel would be byte-
   identical in all three, so `fr-upos.wasm` was renamed `upos.wasm` and only
   the models are per locale (142 KB and two misleading copies saved).
2. **`gerund` is a mode of its own.** A gerund never agrees (`cantando`, never
   `*cantanda`), so `VerbForm=Ger` maps to `gerund` rather than `participle` +
   present: the participle branch of `inflect()` must not match it.
3. **English is scoped down: no re-inflection, no tagger.** `en-en` sets
   `inflect: false`, so a lemma's clues are shown as written under their note
   (`"plural of HOUSE"`). The agreement English does have is not grammatical
   (`a`/`an` is phonetic, `the`/`this`/`that` barely agree) — and the clue corpus
   makes it moot: it clues the inflected forms themselves (`HOUSES`, `WALKED`,
   `RUNNING`), so the lemma block is an *extra* that reaches only the 7 750 forms
   with no clue of their own.
4. **A locale with no clues keeps its whole map.** French's map is pruned to
   lemmas that have clues; a locale without clues would get an empty file from
   the same prune, so it keeps every attested line and the build warns. All three
   locales have clues today, so the prune applies everywhere — the branch stays
   for the next locale.

### The blocker phase B uncovered — and how it was closed

**`es-es.zip` and `en-en.zip` shipped no clues**: `definitions.txt` was a 0-byte
entry in both (the zips were added in January 2024 with the word list only), so
no Spanish or English word resolved anything, however good the map was.

The sources for that data were then found, downloaded and measured — see
[`notes/clue-sources.md`](../notes/clue-sources.md) — and built by
`scripts/build-clues.mjs` (clues) and `scripts/build-morphology.mjs` (morphology):

| | es-es | en-en |
|---|---|---|
| forms linked to a lemma, UD treebanks alone (phase B as planned) | 3.6 % | 5.4 % |
| …with FreeLing ∪ Wikcionario (shipped) | **97.4 %** | 22 821 lemmas |
| clue keys (shipped) | 76 660 | 200 903 |
| **forms resolvable (shipped)** | **233 844 = 51.2 %** | **208 652 = 36.8 %** |

Two caveats are recorded in the notes and in
[`ATTRIBUTION.md`](../../ATTRIBUTION.md): Wikcionario gives *definitions* (Spanish
has no open crossword clue database), so Spanish needs the C3 shortening pass to
get past 51.2 %; and the English clue corpus is publisher-copyrighted despite its
MIT mirror tag, which is a decision rather than a notice.

Scraping a crossword-solution site instead (FSolver and friends) was considered
and rejected: their CGU forbids reproduction and claims the database right — and
their definitions **come from Wiktionary anyway**, so the upstream is both legal
and more complete. What is left is C3's rewriting pass, not a resolver change.

## Phase C — Remaining

1. **Part A UI** — `?` button on each candidate word in `FillStep.vue` (popover:
   own clue / "forme de LEMMA" + clues / "≈ nearest"); a one-line "meaning" under
   the matched word in `Definition.vue`. The suggestion lists already render the
   faithful spelling (phase A follow-up), so this is the popover and the meaning
   line.
2. **Part D checker** — **done for French.** `CheckStep.vue` lists the clues
   whose head word is not inflected like the answer, using the same
   genre/nombre/mode/temps/personne data that drives inflection, and never blocks
   the export. `WordsSearch.checkAgreement` does the work with the wasm tagger;
   the rules, what it deliberately does not judge and the measured noise are in
   [`notes/definition-inflection.md`](../notes/definition-inflection.md#the-check-step-définition-accordée).
   Spanish and English stay out of scope for now (`checkAgreement: false`: an
   `es-es` clue is a gloss, and English is not re-inflected).
3. **Clue curation, then residue generation** (the `B3` of the coverage plan) —
   the **generation half is done**: `scripts/generate-clues.mjs` +
   `scripts/lib/llm.mjs` merged **124 580 clues** for the 124 701-form residue in
   6 362 requests, **$2.90**, 29 min, taking fr-fr from 71.7 % to **100.0 %**.
   Why per form rather than per lemma, the validation/cache design and the two
   rule repairs the run exposed: [`notes/clue-generation.md`](../notes/clue-generation.md).
   Registers now come in three flavours and apply to already-generated words via
   `--redo`, which *replaces* their lines instead of appending: `flat`, `playful`
   (one definition + one pun, temperature 1.0), and **`corpus`** — the register
   *learned from the dictionary itself* by `scripts/learn-clue-style.mjs` (sample
   the words with several clues, measure 851 990 clues, optionally one model
   reading, then inject the ~3 KB profile). Measured: 5 000 most frequent words ≈
   $0.17, everything ≈ $3.2. Know-how: the project skill
   [`.agents/skills/mots-fleches-clues/SKILL.md`](../skills/mots-fleches-clues/SKILL.md).
   Curation spec:
   [`definitions/CLUE-CURATION.md`](definitions/CLUE-CURATION.md).
   Build-side DeepSeek pass that only *selects* and *re-groups* clues (indices into
   the input, so nothing is invented): drops paraphrase duplicates (≤ 8 per
   reading) and splits a pile into one line per spelled reading (the runtime
   already renders one block per line). Scope in fr-fr: 5 792 lines with > 12
   clues, of which 706 have > 20; 2 886 long lemmas reach 23 934 forms through the
   fallback. Cached and idempotent, `--review` by default.
   **Curation has a second job, measured:** shorten the Spanish glosses over 60
   characters (the gap from 51.2 % to the 63.9 % ceiling of resolvable forms). The
   French residue generation it used to share this item with is now a pass of its
   own (`generate-clues.mjs`) — it *writes* clues, where curation never invents.
4. **Part C BYOK** — provider + key in settings; adapter reused by the batch (C3)
   and on-the-fly generation via `setUserDefinitions`.

## Where the code goes

- **Build**: `scripts/build-definitions.mjs` (fr rewrite + map + dico cleanup;
  `--morphalou`, `--rewrite`, `--freq`, `--accent-ratio`), tests in
  `scripts/build-definitions.test.mjs`; `scripts/build-morphology.mjs` (per-locale
  map; `--freeling` + `--tagset eagles|penn`, `--treebank`, `--kaikki-forms`),
  tests in `scripts/build-morphology.test.mjs`; `scripts/build-clues.mjs` (clues
  from `--kaikki` or `--xd`; `--max-len`, `--senses`, `--max-per-word`), tests in
  `scripts/build-clues.test.mjs`; **`scripts/generate-clues.mjs`** (residue
  generation: `--dry-run`/`--review`/`--write-zip`, `--limit`, `--words`,
  `--batch`, `--max-clues`, `--max-len`, `--attempts`, `--placeholder`), tests in
  `scripts/generate-clues.test.mjs`; `scripts/lib/llm.mjs` (the shared DeepSeek
  adapter: `chat`/`chatJson`/`makeClient`, retries, JSON mode, cost estimate),
  tests in `scripts/llm.test.mjs`. Curation will be
  `scripts/curate-definitions.mjs` on the same adapter. Generated clues and the
  cache land in `.cache/` (git-ignored). Downloaded sources land in `sources/`
  (git-ignored) — see [`notes/clue-sources.md`](../notes/clue-sources.md).
- **Rust tagger**: `nlu/` (done), one kernel (`upos.wasm`) + one model per locale.
- **Worker**: `client/src/worker/index.ts` (locale fetch, dictionary replay,
  `spaced()`), `client/src/worker/utils/definition-search.ts` (resolution,
  per-reading blocks, inflection, dedupe), `client/src/worker/utils/locale-profile.ts`
  (per-locale tables, note wording, `inflect` switch, tagger URLs),
  `client/src/worker/utils/normalize.ts` (the fold, `foldSpacing`,
  `buildSpacedForms`, `buildDisplayForms`), `client/src/worker/utils/dico.ts`
  (`spaced()`), `client/src/worker/utils/pos-tagger.ts` (tagger loader),
  `client/src/worker/workers/definition.ts` (per-locale resolver + model).
- **Main thread**: `client/src/js/wordDisplay.ts` (display forms), placement paths
  in `client/src/components/Editor.vue` and
  `client/src/components/sidebars/Theme.vue`.
- **Grid**: `grid/src/Grid.ts` (`setWord` writes walls).
- **UI (C1/C2)**: `client/src/components/steps/FillStep.vue`,
  `client/src/components/sidebars/Definition.vue`, new popover component;
  `client/src/components/steps/CheckStep.vue` (the checker's list, with
  `CheckStep.vue`'s `clueSlots`, which mirrors the definitions step's slots).

## Done when

Phase A (met):

- Accents and word boundaries are preserved end-to-end; the grid draws the thicker
  wall at every compound boundary (space or hyphen); clue lists are deduped.
- An ambiguous fold shows every reading's clues; suggestions show the faithful
  spelling.
- Unit tests for the lemma map, form→lemma resolution, accent folding, the spaced
  and display maps, and the composed-word placement; `npm run test` / `npm run
  build` pass.

Phase B (met):

- Spanish re-inflects like French and English is scoped down to the lemma
  fallback, each with its own closed-class table and note wording; a POS model is
  built for all three locales (96.79 / 95.53 / 93.39 %).
- Every locale ships a morphology map and logs its coverage when it is built.
- Tests for the treebank/FreeLing → map extraction
  (`scripts/build-morphology.test.mjs`), the clue extractor
  (`scripts/build-clues.test.mjs`), Spanish agreement (determiners, the
  `el`/`él` split, gerund notes), the English scoped-down path, and seven
  end-to-end reads of the shipped zips (`definitions-locales.test.ts`).

Phase B's data gap (met, after the source hunt):

- **es-es and en-en have clues**: 76 660 and 200 903 lines, taking both locales
  from 0 % to **51.2 %** and **36.8 %** of their forms resolvable, with the
  morphology to reach them (97.4 % of Spanish forms linked to a lemma).
- Sources, licences and the numbers behind each are in
  [`notes/clue-sources.md`](../notes/clue-sources.md) and
  [`notes/locale-morphology.md`](../notes/locale-morphology.md).

Still open:

- **Spanish clue length** — 51.2 % of forms resolve, but the clues are Wikcionario
  definitions capped at 60 characters. Shortening them (C3) is what closes the gap
  to the 63.9 % ceiling; the trade-off is one flag (`--max-len 32` gives 30.5 %
  with more clue-like text).
- **Clue curation** — no paraphrase floods, no piles: the curation report has no
  unexplained validation failures and re-running it is a no-op.
- **English map value** — the shipped map reaches only 7 750 forms beyond the
  clues themselves; worth keeping or dropping once C3 rewrites English, whichever
  way that licence decision goes.
- **Attribution** — the two decisions in [`ATTRIBUTION.md`](../../ATTRIBUTION.md):
  the xd clue corpus, and the GPL-3.0 FreeLing data. Also: `fr-fr`'s own
  `dico.txt` / `definitions.txt` have no recorded source.
- **The residue run** — the generator is built and rehearsed
  (`.agents/notes/clue-generation.md`); what is left is spending ~$3 of DeepSeek
  credit with `DEEPSEEK_API_KEY` set, then `--write-zip`. Expected: 71.7 % → 100 %
  of French forms resolvable.
- **The Spanish glosses** over 60 characters and the English licence decision —
  still C3's curation/rewrite half.
- `?` shows a meaning for every candidate word; the definitions panel shows a
  short definition; BYOK (C1, C4). **The checker is met** (C2): the check step
  flags inflection mismatches as advisory warnings and never blocks the export.
