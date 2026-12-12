# MotsFlex

A crossword (mots fléchés) generator: users lay out a **Grid**, place **Definition cells**, and fill the **Letter cells** with words from the **Dictionary**, optionally biased by a **Theme**.

## Language

**Grid**:
A rectangular board of **Cells**.

**Cell**:
A single square in a **Grid**. Either a **Definition cell** or a **Letter cell**.
_Avoid_: square, box

**Definition cell**:
A non-fillable cell that holds a **Clue** arrow pointing at a **Slot**.
_Avoid_: block, black cell, maze cell

**Letter cell**:
A fillable cell that holds one letter.
_Avoid_: white cell, empty cell

**Constructor**:
The engine that builds and fills a **Grid** together: it places a word into the current **Run** and, when the word is shorter, closes the **Run** with a **Definition cell**, so the **Definition cell** pattern is derived from the placed words rather than drawn first.
_Avoid_: generator, builder

**Seed**:
The **Definition cells** present before any word is placed. By default empty — an open grid, every **Cell** a **Letter cell**, so the **Definition cell** pattern emerges entirely from placement; custom initial **Definition cells** may be supplied instead (e.g. a long 1-Across / 1-Down).
_Avoid_: starter pattern, initial shape

**Light order**:
The deterministic order in which the **Constructor** picks the next **Run** to fill: the **Run** whose start cell is earliest in row-major scan (top-to-bottom, then left-to-right), the horizontal **Run** first when both directions share the start cell. It is also the canonical order for numbering **Slots**.
_Avoid_: reading order, numbering order

**Shape-first / Word-first**:
The two construction strategies. Shape-first draws the **Definition cell** pattern first and fills the fixed **Grid** afterwards (the legacy path); word-first places words first and derives the **Definition cell** pattern from them (what the **Constructor** does).
_Avoid_: layout-first / fill-first

**Run**:
A maximal straight sequence of **Letter cells** in one direction, bounded by the **Grid** edge or **Definition cells**. The **Constructor**'s unit of placement; during construction a **Run** may still be length 1 (a length-1 run is rejected, never a **Slot**).
_Avoid_: strip, stretch

**Slot**:
A **Run** of length ≥ 2, so it holds one word; the solver's and UI's term. A length-1 **Run** is never a **Slot**.
_Avoid_: word position, spot, bounds

**Pattern**:
A **Slot**'s current string: a letter for each filled **Letter cell**, `*` for each empty one.
_Avoid_: template, mask

**Domain**:
For a **Slot**, the set of **Dictionary** words still consistent with its **Pattern** and crossing constraints.
_Avoid_: candidate set, options

**Dictionary**:
The list of placeable words, shipped per locale in `dico.txt` in its faithful
spelling (accents kept, and the spaces of a **Composed answer**). What a **Slot**
matches is not this spelling but its **Fold**.
_Avoid_: lexicon, word list

**Fold**:
The match key of a **Dictionary** word and of a **Clue**: uppercased, accents,
apostrophes, hyphens and composed-word spaces removed (`À CONTRE-LUMIÈRE` →
`ACONTRELUMIERE`). **Letter cells** hold bare letters, so a **Slot**'s text is
compared with folds; the faithful spelling is only for display
(`definition-search.ts`).
A fold can cover several real words (**ambiguous fold**): `NE` folds the
negation and *né*, `COTE` folds *cote*, *coté*, *côte* and *côté*. The
definitions resolver looks up every spelling of the fold, so each reading is
found; the grid still matches the single fold.
_Avoid_: normalization, key

**Display form**:
The faithful spelling of a **Dictionary** word, shown where the word is *read*
(suggestion lists, placed-word chips): `ÉTÉ`, `ARC-EN-CIEL`, `À LA BONNE
FRANQUETTE`. It never replaces the **Fold** — a **Slot** still holds bare
letters, and clicking a suggestion sends the fold. Ambiguous folds and one/two
letter answers keep their bare letters (`js/wordDisplay.ts`).
_Avoid_: pretty word, label

**Composed answer**:
A **Dictionary** word written in several parts, with spaces (`À LA BONNE
FRANQUETTE`, `AB HOC ET AB HAC`) or hyphens (`WAGON-SALON`). The fold drops the
boundaries, so it still fills one **Slot**; each space and each hyphen is a
**Word wall**.
_Avoid_: multi-word answer, phrase

**Word wall**:
The thicker border between two **Letter cells** of a **Slot**, marking the word
boundary inside a **Composed answer** (`Cell.spaceH` / `Cell.spaceV`, drawn with
`style.grid.spaceSize`). Both ways of writing a compound raise it — a space
(`À LA BONNE FRANQUETTE`) and a hyphen (`WAGON-SALON`, `ARC-EN-CIEL`). An
apostrophe does not: `L'ENVERS` and `AUJOURD'HUI` are one word with an elision,
written solid.
_Avoid_: space, separator, split

**Définition accordée**:
A **Clue** whose head word is inflected like the word it defines
(`omirent → tairent`, `félines → lionnes`), as French crossword tradition
expects. The definitions worker builds one at runtime by re-inflecting a
lemma's **Clue** to the form's morphology, and the check step *reports* a clue
that breaks it (advisory, never blocking — `checkAgreement`). How far it goes is
per **Locale profile**: all three agree and check a clue, English by its own rules
(`english-clue.ts`).
_Avoid_: clue agreement, accord

**Morphology map**:
The per-locale TSV that resolves an inflected form to its lemma and its
morphology — `FORM  LEMMA  CATEGORIE  GENRE  NOMBRE  MODE  TEMPS  PERSONNE`
(`morphalou-map.txt` in fr-fr, built from Morphalou; `morpho-map.txt` where it
is derived from a Universal Dependencies treebank, see `build-morphology.mjs`).
It is what makes the lemma fallback and the **Définition accordée** possible:
without one, a form resolves only through its own **Clue**.
_Avoid_: lemma table, inflection map

**Locale profile**:
The per-language half of clue resolution (`locale-profile.ts`): its
closed-class agreement tables (`il→elle→ils→elles`, `el→la→los→las`), the words
that bound a head noun phrase, the wording of the lemma note, whether to
re-inflect at all, whether the check step verifies agreement (`checkAgreement`,
French only), and which POS model to load. Everything else in the resolver and
the checker is language-agnostic.
_Avoid_: language config, locale settings

**Clue**:
A crossword-style definition for a **Dictionary** word, stored in
`definitions.txt` under the word's faithful spelling. A word that has at least
one clue is a **clue-word**. A **Clue** may be reused from a lemma and
re-inflected (see **Définition accordée**), under a note like *"féminin pluriel
de CHATTE"*.
_Avoid_: definition text, hint

**Theme**:
A user-supplied concept (e.g. "animaux sauvages") used to bias which **Dictionary** words are suggested and placed.
_Avoid_: category, topic

**Theme candidate**:
A **Dictionary** word judged semantically close to the **Theme** by embedding similarity.
_Avoid_: theme word

**Theme relevance**:
Cosine similarity between a **Theme candidate**'s word vector and the **Theme** vector.
_Avoid_: theme score

**Word family**:
The **Dictionary** forms that can stand for a **Theme candidate** in the grid (PIRATE → PIRATES, PIRATER; CHEVAL → CHEVAUX): found by prefix search (shared prefix ≥ max(4, shorter length − 1), at most 2 letters longer or shorter), kept only when their vectors are close (similarity ≥ 0.5) so RHUM → RHUME is not one.
_Avoid_: inflections, variants

**Freedom score**:
AC-3's per-word ranking: how many options a word leaves open at its crossing **Slots**.
_Avoid_: liberty score

**Full-auto**:
Automatically filling every **Letter cell** of a **Grid** via backtracking search, theme-first.
_Avoid_: autofill, finish

**Dead end**:
A fill state in which some **Slot**'s **Domain** is empty, so no word can complete it.
_Avoid_: stuck, impossible

**Backtracking**:
Undoing one or more placed words to escape a **Dead end**.

**Edit**:
A minimal change to a **Grid**: clear a **Slot**'s letters, or flip one **Cell** between **Letter cell** and **Definition cell** (a move does both at once).
_Avoid_: fix, patch, change

**Solution**:
An **Edit**, or a short sequence of **Edits**, whose result has a verified complete fill.
_Avoid_: fix, answer

**Proposal**:
A **Solution** surfaced to the user, together with its evidence (the resulting fill) and its ranking.
_Avoid_: suggestion, hint

**Proof**:
The status of a failed search, and what it is allowed to claim: *dead-end* (a **Slot**'s **Domain** emptied at the start), *exhausted* (the whole search space was explored under the bounds the search ran with), or *budget* (interrupted before either). Only the first two are conclusions, and *exhausted* is only as strong as those bounds; *budget* means "couldn't tell".
_Avoid_: guarantee, certainty, unsolvable

**Deep tier**:
A search that explores the whole fill space instead of a bounded part of it, so its failures are conclusions rather than guesses. It answers only where a verdict is required; the interactive path stays bounded.
_Avoid_: slow mode, exact mode

**Grid shape**:
A **Grid**'s structural profile: how many one-letter words it has, how dense it is (how few **Definition cells**), and how many short words (2–3 letters) its **Slots** are. It is what ranks unblocking **Solutions**: fewest one-letter words first, then densest grid, then fewest short words, then the smallest **Edit**, then **Theme** quality. A solution that adds a **Definition cell** which strands a one-letter word is still returned, it just ranks below one that does not.
The one-letter words of row `0` (horizontal) and column `0` (vertical) are **inherent** to the grid's structure — a mots-fléchés grid is pushed right and down from the corner — so they are not counted; every other one-letter run is.
_Avoid_: grid score, layout quality, density metric

**Constraint heatmap**:
An overlay colouring each empty **Letter cell** by the size of the smallest **Domain** passing through it, so the most constrained (least flexible) cells stand out as the ones to complete first.
_Avoid_: probability heatmap
