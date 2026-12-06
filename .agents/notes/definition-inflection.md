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
- `client/src/worker/utils/definition-search.ts` — resolution, inflection, dedupe.
- `client/src/worker/utils/locale-profile.ts` — per-locale tables, note wording,
  `inflect` switch, tagger URLs.
- `client/src/worker/utils/pos-tagger.ts` — WASM tagger loader (`loadPos`,
  `tagTokens`); compiles the kernel once, instantiates one model at a time.
- `client/src/worker/workers/definition.ts` — builds the resolver for the
  locale, loads its model, awaits on first search.
- `client/src/worker/index.ts` — `_fetchLocale` reads `morpho-map.txt` then
  `morphalou-map.txt`, and tells the definition worker the locale;
  `spaced()` for the main thread.
- `scripts/build-morphology.mjs` — the UD-treebank → map build (es/en);
  `scripts/build-morphology.test.mjs` covers it.
- `grid/src/Grid.ts` — `setWord` writes the walls.
