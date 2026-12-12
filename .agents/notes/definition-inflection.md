# Definition resolution + inflection (définition accordée) — know-how

How a word's clue list is assembled and re-inflected in the definitions phase.
Lives in `client/src/worker/` (definition worker).

## The fold rule

The shipped data is **faithful**; only the lookup key is folded.

- **Fold** (`normalizeWord`, `client/src/worker/utils/normalize.ts`): uppercase,
  accent-stripped, with apostrophes, hyphens and composed-word spaces removed
  (`À CONTRE-LUMIÈRE` → `ACONTRELUMIERE`). Grid cells hold bare letters and
  players type without diacritics, so the fold is what a slot's text is compared
  with — nothing else.
- Everything shown to the player keeps its accents: clue text, definition
  titles, and the surface forms a re-inflected clue renders (`déchiffré`,
  `été`).
- The build script mirrors the same fold (`fold` in
  `scripts/build-definitions.mjs`, and `normalizeDictWord` in
  `scripts/build-embeddings.mjs`); keep the three in sync.

## Data files (per locale zip, `client/public/{locale}.zip`)

| file | shape | notes |
|---|---|---|
| `dico.txt` | comma-separated word forms | **faithful**: accents and the spaces of composed answers (`À CONTRE-LUMIÈRE`) |
| `definitions.txt` | `FORM,"clue1","clue2",…` | **per form** (clues in that form's own inflection), faithful spelling for both the form key and the clue text |
| `morphalou-map.txt` | TSV `FORM\tLEMMA\tCATEGORIE\tGENRE\tNOMBRE\tMODE\tTEMPS\tPERSONNE` | every dictionary word → *candidate* lemmas that have clues; `FORM`/`LEMMA` are faithful spellings, the runtime looks them up by fold |
| `morpho-map.txt` | same TSV | the same map for a locale that has no lexicon (es-en): derived from a UD treebank by `scripts/build-morphology.mjs`. Read instead of `morphalou-map.txt` when present; see [`locale-morphology.md`](./locale-morphology.md) |

`definitions.txt` is **per-form**, not lemma-level. Merging onto the lemma was
tried and reverted: it lost each form's own inflection (`BEAUCERONS → "des
chiens"` replaced by `BEAUCERON → "chien bas rouge"`). Coverage comes from the
lemma fallback at runtime, not from a build-time merge.

Built by `scripts/build-definitions.mjs`:

```sh
# rewrite the shipped zip in place (accent + dedupe + composed words):
node scripts/build-definitions.mjs --rewrite --write-zip

# rebuild the morphology map from Morphalou 3.1, then rewrite everything:
node scripts/build-definitions.mjs --morphalou <dir> --write-zip

# inspect first (writes dico/definitions/morphalou-map .txt to a directory):
node scripts/build-definitions.mjs --rewrite --out-dir /tmp/defs
```

Flags that matter: `--freq <cc.fr.300.vec.gz>` (accent source / frequency
tie-break, `auto` = the repo root, `off` = dictionary spelling only),
`--freq-limit` (vocabulary lines to read, default 800 000), `--accent-ratio`
(how much more frequent the winning spelling must be, default 4).

Numbers after the phase-A rewrite (fr-fr): 460 587 dico entries / 440 308
distinct folds, 114 488 defined forms, 445 739 map lines, 71.7 % of dictionary
words resolvable through their own clue or a defined lemma; ~90 s with the
1.2 GB corpus, ~20 s without it.

## Where the accents come from (and where they don't)

A folded key is often several real words (`COTE` = *cote*, *côté*, *côte*;
`ABAISSE` the present, `ABAISSÉ` the participle), so the build picks a spelling
in this order:

1. **the source**: a definitions key or clue word that already carries an accent
   is kept verbatim (`NAÎTRE`, `DÉCHIFFRABLE`, `CARRÉE` next to its folded twin
   `CARREE`);
2. **the corpus**: the FastText vocabulary is ordered by frequency and properly
   accented, so its most frequent spelling wins — but only when it is at least
   `--accent-ratio` times more frequent than the runner-up. A wrong accent is
   worse than the status quo, so a close call (`ne`/`né`, `abaisses`/`abaissés`)
   keeps the source spelling;
3. **`dico.txt`**, then its most accented spelling.

A **participle line** of the map gets a different rule: its `FORM` must end on an
accented vowel (`ABAISSÉ`, `NÉ`, `DÉCHIFFRÉ`, `COTÉE`), while a finite verb form
or an infinitive must not (`ABAISSE`, `DECHIFFRE`, `DECHIFFRER`). That is what
makes a re-inflected clue render `déchiffré`/`été` instead of
`dechiffre`/`ete`.

Known residue (data, not code): words the corpus and the dictionary both spell
without accents (`VEGETALE` if neither lists `VÉGÉTALE`), the ambiguous pairs
above, and the `né`/`ne` homonym — a participle answer whose lemma Morphalou
does not conjugate (`né` is missing from the `NAÎTRE` paradigm) keeps the
`NE` title even though its clues are about *né*.

## Rendering a suggestion: the display form

The workers keep returning **folds** (a slot holds bare letters), but a list of
suggestions reads better with the word as it is written. The main thread builds
one more map at locale load and renders from it:

- `buildDisplayForms(rawWords)` (`normalize.ts`) → `Map<folded key, faithful
  spelling>`: `ETE` → `ÉTÉ`, `ALABONNEFRANQUETTE` → `À LA BONNE FRANQUETTE`,
  `ARCENCIEL` → `ARC-EN-CIEL`, `AUJOURDHUI` → `AUJOURD'HUI`.
- `js/wordDisplay.ts` holds it (`setDisplayForms` / `displayWord`) so
  presentational components never import the `WorkerController` singleton;
  `WorkerController.setLocale`/`addWords` register it.
- Used for rendered text only (`FillStep` candidates, `Theme` candidates and
  placed-word chips): clicking a suggestion still sends the fold, and the grid
  still writes bare letters (`Grid.setWord` must not receive an accent or a
  hyphen).

Cost, measured on fr-fr (460 587 dico entries): **~160 ms** once per locale load
(a cheap `/[À-…]/` test on the raw word keeps the ~427 000 plain words out
of NFD), **32 318 entries**, a few MB of heap. Everything is decided by
construction, no guessing:

- only a *spelled* variant enters (`ETE` alone is not a French word, so `ÉTÉ`
  wins for the fold `ETE`);
- a fold with several spelled variants keeps its bare letters (614 keys, e.g.
  `ABÎME`/`ABÎMÉ`, `ÂGE`/`AGÉ`);
- one- and two-letter answers keep their bare letters (`a`/`à`, `ou`/`où`,
  `ne`/`né`), where both readings are real words.

## Runtime pipeline (`definition-search.ts`)

`getDefinitions(words)` — per word, keyed by fold:

1. **form-first** — the form's own clues (faithful text, shown as-is), **one
   result per spelling of the fold**. A fold often covers several real words
   (`NE` folds the negation and *né*; `COTE` folds *cote*, *coté*, *côte*,
   *côté* — 2 781 keys have 2–5 spellings in fr-fr), and the source keeps them
   as separate lines with their own clues. They are all looked up, so the grid
   answer `NE` resolves to `NE`'s clues *and* `NÉ`'s instead of one of them.
   Lines that spell the form the same way (after NFC: the source has a few
   decomposed `É`) are one word and merge.
2. **lemma fallback** — for each candidate lemma `L ≠ form`, look up `L`'s clues
   and **inflect them to the form's morpho** (the `target` meta), under a note
   like `"féminin pluriel de CHATTE"`. When `L`'s fold has several spellings, the
   one matching the map's faithful lemma is used (`NAÎTRE`, not `NAITRE`).
3. **dedupe** — the assembled lines are deduped on their fold across *all*
   sources and readings, because inflection re-creates collisions (two `CRYPTER`
   → two `cryptai`). A clue is never shown twice for one word, so a clue two
   readings share (`VERSANT` for *cote* and *côté*) shows once.

`inflectClue(clue, target)` — the target carries `categorie` (verb vs
noun/adjective) and `genre/nombre` (or `mode/temps/personne` for verbs):

- **verb target** → conjugate the head (first) verb to the target's
  mode/temps/personne/nombre via the reverse map.
- **noun/adjective target** → per token:
  - `DET`/`PRON` → the locale profile's closed-class table
    (`il→elle→ils→elles`, `un→une→des`, `le→la→les`, `mon→ma→mes`, …; Spanish
    `el→la→los→las`, `un→una→unos→unas`, `él→ella→ellos→ellas`, …). It is keyed
    on the *spelled* capitals, not the fold, so Spanish keeps the article `el`
    and the pronoun `él` apart.
  - `VERB`/`AUX` → past participle inflects like an adjective; finite verb is
    conjugated to 3rd person + number, same mode/temps.
  - `NOUN`/`PROPN`/`ADJ` → inflect via reverse map.
  - other UPOS (ADP, ADV, …) → untouched.
- Disambiguation comes from the **Rust/WASM tagger** (`pos-tagger.ts`, one
  kernel + one model per locale), replacing the earlier category-guessing
  heuristics. Its input is the faithful clue text, so it sees `déchiffré` and
  `né`, not `dechiffre` and `ne`.
- Everything language-specific above — the closed-class table, `complements`,
  `sentenceStarters`, the note wording — is a **locale profile**
  (`locale-profile.ts`); the resolver itself is the same for every locale. See
  [`locale-morphology.md`](./locale-morphology.md) for the Spanish/English
  story and what their data does *not* provide yet.

User-written clues are appended behind the `__USER__` marker and are *not*
re-inflected: the user wrote them for a form.

## The two maps (built at load)

- **forward** `Map<folded form → Meta[]>` — from `morphalou-map.txt`; each meta
  carries the faithful surface `form` so re-inflection can render it.
- **reverse** `Map<folded lemma → {form, meta}[]>` — built by inverting the
  forward map; used to re-inflect (`lemma + morpho → surface form`). It stores
  the meta's **faithful** `form`, not the folded key it was indexed with: a
  re-inflected clue must render `VÉGÉTALES` / `PEQUEÑAS`, and reading the key
  back would strip the accents (fixed in phase B).

## The check step: *définition accordée*

The editor's check step (Vérifier) lists the clues typed on the grid whose head
word is not inflected like the answer — `FÉLIN` for LIONS, `OUBLIE` for
OMIRENT — as an **advisory** warning with the form to write. It never counts as
a blocking point and never blocks the export. Shipped for French and Spanish.

`WordsSearch.checkAgreement(pairs)` (`definition-search.ts`) takes
`{ word, clue }` pairs (the answer as the grid holds it, the typed clue) and
returns the ones that disagree:

1. **the head word** is the clue's first *content* word, read off the UPOS
   tagger (`QUI SE RAPPORTE AUX FÉLINS` → `RAPPORTE`, `LE PETIT CHAT` →
   `PETIT`). Determinants, pronouns, prepositions and contractions are skipped;
   without a tagger the profile's closed-class tables (`functionWords`,
   `complements`, `sentenceStarters`) stand in.
   The clue is read **as drawn**: a definition cell stores its text laid out for
   the cell, and `hyphenateWord` (`js/definitionLayout.ts`) breaks an over-long
   word with a hyphen (`CRITIQUE-\nRONT`) and wraps the rest with newlines, so
   `normalizeClue` (exported by `definition-search.ts`) undoes the hyphen break
   and collapses whitespace first. Both sides of the round trip normalize: the
   check step sends the normalized clue and matches a worker answer back to its
   slot on that same string — comparing the raw cell text drops every wrapped
   clue silently, which is what the first version did (`RAILLERONS` +
   "Critiqueront" stored as `Critique-\nront` produced no warning at all).
2. the head is compared with the answer in **one family** that both sides have a
   reading for — noun (`nombre`), adjective (`nombre`, `genre`), participle
   (`mode`, `temps`, `nombre`, `genre`) or finite verb (`mode`, `temps`,
   `personne`, `nombre`). The tagger decides which family is tried first,
   because it says what the head word *is* here: `SAILLIE OSSEUSE` heads a noun
   phrase although *saillie* is also the participle of *saillir*.
3. a feature is compared only where **both sides state one** (`-` and
   `invariable` say nothing), and the stated values only have to **intersect**:
   `CONSTERNE` is listed as the imperative *and* the indicative, so a clue that
   matches either reading reads correctly. **One agreeing reading clears the
   pair** — the check would rather say nothing than argue about a homograph —
   and a pair no family covers gets no verdict at all.
4. the rewrite hint (`expected`) is the head word re-inflected to the answer's
   features, and is only offered when it is the same word written to agree: a
   verb re-conjugated (`OUBLIENT` → `OUBLIÈRENT`, `saisit` → `SAISIR` for
   RATTRAPER), a word re-numbered (`FÉLIN` → `FÉLINS`) or a form of the answer's
   own lemma (`CHAT` → `CHATTE`). Otherwise the warning stands without a rewrite
   — `OUVRAGES` for ANNALES could only "become" `OUVRAGÉES`, which is a
   different word. `inflect` compares a field as *unknown-equal-unknown*
   (`sameField`): an infinitive row has no number, and demanding one is what used
   to hide the RATTRAPER rewrite.

**Measured** on the shipped `fr-fr` data: 4 054 sampled `(word, first clue)`
pairs flag 89 (**2.2 %**), 68 with a rewrite hint. The residue is mostly a
genuine agreement break (a plural clue head for a singular answer); the noise is
a context-free tagger mis-tag and a few participle homographs.

**What it deliberately does not judge** (the data does not carry it):

- a French *Nom commun*'s **gender** — Morphalou leaves most of them empty, so `CHATTE`
  and `CHAT` agree as far as the check knows. Adjective genders *are* compared
  (`VÉGÉTAL` for `VÉGÉTALES` is flagged), and so is a noun's **number**.
- a clue whose head is **another family** than the answer's (a verb headed by a
  noun): there is nothing to compare, so there is no verdict.
- a clue whose head the morphology map does not know at all.

Scope per locale (`LocaleProfile.checkAgreement`): on in all three.

### Spanish

Same check, with what the language needs in its `LocaleProfile`:

- `headStops`: no head is looked for past a preposition or a relative (`QUE NO ES
  NUEVO`), nor in a gloss *about* the word (`DICHO DE…`, `APELLIDO`).
- `reflexive`: `CUBRIRSE` is judged as CUBRIR and rewritten with its pronoun
  (`ME CUBRO`). No rewrite is offered when the clue already has another person's
  pronoun (`SE CUBRE`) or when it would be attached (`CÚBRETE`).
- `coordinators`, `negations`: every infinitive a suggested clue lists is
  conjugated, not just the first (`MURMURARÍA O DIRÍA MAL`, `NO SABE`).
- a written accent picks the reading (`HABLÓ` is only the past).

FreeLing states noun genders, so a noun's gender is compared when **both** nouns
have a masculine and a feminine (FELINO for GATA). Otherwise a noun keeps its own
(EDIFICIO is fine for CASA), and the words around it agree with *it*: `UNOS
EDIFICIOS ALTOS` for CASAS. Both rules are generic, French just has few genders.

**Measured** on the shipped `es-es` data (2026-12-12), with synonym pairs read off
the one-word glosses and inflected from the raw FreeLing tags:

| | correct clues flagged | wrong clues flagged | rewrites that are right |
|---|---|---|---|
| verbs | 0 % | 76 % | 99 % |
| nouns | 0.1 % | 92 % | 98 % |
| adjectives | 0 % | 94 % | 99 % |

What is missed is mostly a homograph that agrees. 0.33 % of the glosses shipped
for a word are flagged, and 1.1 % of the suggestions the app itself re-inflects
(18.7 % before).

Known limit: a participle answer inflects a transitive gloss as it is, object
included (`REVUELTAS UNA COSA` for ENMARAÑADAS).

The wiring is the definition worker (`checkagreement` → `checkagreement-result`,
after the POS model has loaded, like a lookup), `workerController.checkAgreement`
on the main thread, and `Editor.vue`, which builds the pairs through
`clueSlots()` (`js/gridProgress.ts`: `gridSlots` + `slotFeeds`, one clue per slot
fed by exactly one arrow, keyed by its order so the answer can be matched back),
throttles the request, attaches the answer with `agreementRows()` (dropping an
answer whose word/clue no longer matches the slot it was asked about), and keeps
the rows. `CheckStep.vue` renders them as links to the definition field that
holds the text.

The rows live in the **editor**, not in the check step, because the step bar
shows the count from *every* step: the request runs on each grid change (a few
clues, one throttle, an idle definition worker), and the "Vérifier" tab reads
`{n} accord(s) à corriger` in the advisory `warn` tone instead of `rien à régler`
when the grid is otherwise valid. The warning never counts as a blocking point,
so the export and the telemetry stages are untouched.

A row is an action, and which one depends on whether it carries a rewrite:

- **with `expected`** — a click writes it into the clue, in place: the editor
  replaces the head word in the clue's own paragraph (`replaceHeadWord`, which
  finds it through `normalizeClue` so a word the cell split as `sai-\nsit` still
  matches, and follows the casing the user wrote), re-lays the cell out and saves.
  Nothing is retyped by hand and the row disappears when the check re-runs.
- **without `expected`** — a click opens the definitions step on the cell *and*
  the paragraph the wrong clue is written in (`ClueSlot.line` →
  `AgreementRow.line` → `Editor.focusLine` → `DefinitionsStep.focusLine`), since a
  cell that feeds two words keeps one clue per paragraph and the first one is not
  always the wrong one.

A definition cell that feeds two words (`FIGEAIT` down-right and `RAILLERONS`
down, from one cell of a real grid) holds **one clue per paragraph**; the
definitions step shows a field per clue, so the text lands in the right one, and
`slotFeeds` reads the matching paragraph (`clueParagraphIndex`). A clue typed
straight into the cell on the grid lands in the top paragraph, i.e. on the first
arrow — which is why the check reports the *cell's* top word when that happens.

Clicking a suggested definition now **replaces** the field's clue
(`setParagraph`), the top or the bottom one depending on which is being edited;
it used to append on a new line, which left two definitions in a single
paragraph — one arrow's worth of text for two words, and only the first one read
as the clue.

### English

`grammar: "english"` sends both halves to `client/src/worker/utils/english-clue.ts`:
English needs other rules, not other tables.

- **Suggestions**: the last noun of the phrase goes to the plural and the article
  goes (`A SMALL FELINE` → `SMALL FELINES`, `PERSON WHO LIES` → `PEOPLE WHO LIE`);
  a verb phrase takes the answer's form (`GO ON FOOT` → `WENT ON FOOT`). A form
  that is a noun and a verb (`WALKS`) gives one block per reading, each with the
  clues that suit it. A clue no reading suits comes last, as written.
- **Check**: crossword clues change the part of speech all the time (`WANTON` for
  ABANDONED, `THEFT` for STEALING), so only two cases are reported: a verb in the
  wrong form, and a countable noun in the wrong number (`PLACES` for VILLAGE too,
  unless the answer is uncountable or in `GROUPS`, or the clue in `FITS_SINGULAR`). `FITS_PLURAL` lists the
  singulars that suit a plural (`TEAM`, `PAIR`, `FRUIT`): the heads five or more
  published clues use that way. The rewrite can span several words.
- **Measured** (2026-12-12) on the 239 259 published clues whose answer the map
  knows: 1.05 % flagged. The list was built from those clues; built from one half,
  it left 4–5 % of the multi-word clues of plural answers flagged in the other
  (8–10 % without it). A lemma's clue typed for an inflected form is
  flagged 49 % of the time on verbs, 51 % on nouns; the rest is mostly clues whose
  part of speech differs. Of the app's own agreed suggestions, 0.1 % are flagged.
- **Limits**: no comparatives (`BIGGER`; FreeLing has none), and a verb-noun
  homograph can fool the tagger (`COIN FACTORY` → `COINS FACTORY`).

## What phase A does *not* fix: paraphrase floods and piles

The lexical dedupe only removes clues that **fold alike**. Two source problems
survive, and they need knowledge of what a clue means, not string comparison:

- **paraphrase floods** — `NAÎTRE` lists 20 clues for one sense (`VOIR LE JOUR`,
  `PARU AU GRAND JOUR`, `VENU AU MONDE`, …), and the lemma fallback re-inflects
  all of them for every form of the paradigm;
- **piles** — a line whose clues cover several words because the source had
  folded them before the accents were recovered: `NE` is one line with 53 clues
  (*né*, the letter `N`, the adverb `ne`, junk).

Measured (fr-fr): 5 792 lines have > 12 clues (median 4, max 78); 2 886 long
lemmas reach 23 934 forms through the fallback. A build-side LLM pass that only
*selects* and *re-groups* clues — never invents them — is specified in
[`plans/definitions/CLUE-CURATION.md`](../plans/definitions/CLUE-CURATION.md).

## Key decisions / known limitations

- **Effective gender/number**: Morphalou leaves `Nom commun` gender empty, so
  `getDefinitions` takes `genre`/`nombre` from whichever candidate carries them
  (e.g. the adjective reading of `NANTAISES` = feminine plural). Without an
  adjective homonym, a feminine noun's gender is unknown → defaults masculine.
- **`fwdVerb` prefers the `indicative` reading** — Morphalou lists `habite` as
  imperative before indicative; picking the first would break `habite→habitent`.
- **Contractions skipped**: tokens containing `'` are never inflected
  (`d'une`, `l'ouest`, `j'ai` — their apostrophe-stripped keys collide with
  `dune`, `louest`, `jai`).
- **Ligatures are not folded**: `Œ`/`Æ` survive the fold (NFD does not decompose
  them), so a word like `CLIN D'ŒIL` has the key `CLINDŒIL`. 104 dictionary
  words are affected. Folding them to `OE`/`AE` would mean rebuilding the
  embeddings asset too — out of phase A.
- **Not handled** (need data, not code): masculine↔feminine **noun** pairs
  (`habitant→habitante`) are separate lemmas in Morphalou.

## Compound answers and word walls

`dico.txt` keeps the word boundaries of compound answers — a space (716
entries: `À LA BONNE FRANQUETTE`, `AB HOC ET AB HAC`) or a **hyphen** (5 682:
`WAGON-SALON`, `ARC-EN-CIEL`) — which the fold drops. The dictionary exposes the
walled form (`foldSpacing`: letters + the boundaries as spaces, e.g. `WAGON
SALON`, `A LA BONNE FRANQUETTE`), and the placement paths write it:

- `Grid.setWord(word, …)` treats `' '` as a **word wall**: no cell is consumed,
  and a wall is set on the preceding cell (`spaceH` for a horizontal word,
  `spaceV` for a vertical one). It clears the walls of its own direction as it
  writes, so overwriting never leaves a stale wall.
- `Dico.spaced(word)` (workers: suggestion/auto-fill) and
  `workerController.spaced(word)` (main thread: `Editor.onClick`,
  `Theme.commitWord` + undo) return the walled form, or the bare fold when the
  word has no boundary — `Grid.setWord` must never receive an accent or a
  separator.
- A **hyphen is a boundary** like a space: a suggestion shown as `WAGON-SALON`
  must not land solid, so it draws the same wall. An **apostrophe is not**
  (`L'ENVERS`, `AUJOURD'HUI` are one word with an elision).
- The walls are collab-synced (`useCollab` already carries `spaceH`/`spaceV`)
  and rendered with `style.grid.spaceSize` (`Grid.vue`). The suggestion *preview*
  (`grid.suggest`) only writes letters, so it shows no wall.

## Files

- `scripts/build-definitions.mjs` — the rewrite (accents, dedupe, composed words)
  and the map build; `scripts/build-definitions.test.mjs` covers the picker.
- `client/src/worker/utils/normalize.ts` — the fold, the spaced form, the map.
- `client/src/worker/utils/dico.ts` — folded word index + `spaced()`.
- `client/src/worker/utils/definition-search.ts` — resolution, inflection, dedupe,
  and `checkAgreement` (the check step's *définition accordée* list).
- `client/src/worker/utils/locale-profile.ts` — per-locale tables, note wording,
  `inflect` switch, `features`/`checkAgreement` (the check step), tagger URLs.
- `client/src/worker/utils/pos-tagger.ts` — WASM tagger loader (`loadPos`,
  `tagTokens`); compiles the kernel once, instantiates one model at a time.
- `client/src/worker/workers/definition.ts` — builds the resolver for the
  locale, loads its model, awaits on first search, and answers `checkagreement`.
- `client/src/worker/index.ts` — `_fetchLocale` reads `morpho-map.txt` then
  `morphalou-map.txt`, and tells the definition worker the locale;
  `spaced()` and `checkAgreement()` for the main thread.
- `client/src/components/steps/CheckStep.vue` — the check step: the blocking
  points, plus the advisory *définition accordée* list.
- `scripts/build-morphology.mjs` — the UD-treebank → map build (es/en);
  `scripts/build-morphology.test.mjs` covers it.
- `grid/src/Grid.ts` — `setWord` writes the walls.
