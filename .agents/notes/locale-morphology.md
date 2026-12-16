# Locale morphology: the map behind lemma fallback — know-how

How a form finds the lemma whose **Clue** to reuse, per language (phase B2 of
[`plans/definitions-improvements.md`](../plans/definitions-improvements.md)).
Companion to [`definition-inflection.md`](./definition-inflection.md), which
covers what the runtime *does* with the map; this note is about *producing* it.

## The invariant

The runtime resolver (`client/src/worker/utils/definition-search.ts`) is
language-agnostic. A locale contributes only data, and the data has one shape —
the **morphology map**, a TSV with eight columns:

```
FORM  LEMMA  CATEGORIE  GENRE  NOMBRE  MODE  TEMPS  PERSONNE
```

`FORM`/`LEMMA` carry the **faithful spelling** (`DÉCHIFFRÉ`, `ABANDONÓ`); the
runtime folds them for lookup. The six morphology columns use one **vocabulary
for every locale**, which is what lets a Spanish line and a French line be the
same thing to the resolver:

| column | values |
|---|---|
| `CATEGORIE` | `Verbe`, `Nom commun`, `Nom propre`, `Adjectif qualificatif` |
| `GENRE` | `feminine`, `masculine`, `neuter`, `invariable`, `` (unknown) |
| `NOMBRE` | `singular`, `plural`, `invariable`, `` |
| `MODE` | `indicative`, `subjunctive`, `conditional`, `imperative`, `infinitive`, `participle`, `gerund`, `` |
| `TEMPS` | `present`, `imperfect`, `future`, `simplePast`, `past`, `conditional`, `` |
| `PERSONNE` | `firstPerson`, `secondPerson`, `thirdPerson`, `` |

`gerund` is a mode of its own, not a present participle, precisely so the
resolver does not try to agree it: a gerund never agrees (`cantando`, never
`*cantanda`). Only `participle` takes gender/number.

Two producers write that format:

| locale | producer | source | file in the zip | lines |
|---|---|---|---|---|
| fr-fr | `scripts/build-definitions.mjs --morphalou` | Morphalou 3.1 (695 k inflected forms) | `morphalou-map.txt` | 445 739 |
| es-es | `scripts/build-morphology.mjs` | **FreeLing** Spanish dictionary (667 k lines) + Wikcionario `form_of` (897 k links) | `morpho-map.txt` | 439 935 |
| en-en | `scripts/build-morphology.mjs` | FreeLing English (`--tagset penn`) | `morpho-map.txt` | 75 280 |

The runtime reads `morpho-map.txt` first, then `morphalou-map.txt`
(`ClientWorker._fetchLocale`), and a locale with neither simply gets no lemma
fallback.

## Deriving a map from a UD treebank

A CoNLL-U token already *is* `form → lemma + FEATS`, so the extractor maps
columns instead of parsing a lexicon:

- `UPOS` → `CATEGORIE` (`VERB`/`AUX` → `Verbe`, `NOUN` → `Nom commun`, `ADJ` →
  `Adjectif qualificatif`, `PROPN` → `Nom propre`). Every other UPOS is dropped:
  determiners and pronouns are the **locale profile**'s closed-class table, and
  adverbs/adpositions are never agreed.
- `FEATS` → the six columns. `Tense=Imp` is the *imperfect* while `Mood=Imp` is
  the *imperative* (different keys, so no collision); `Mood=Cnd` and the rarer
  `Pot` are both the conditional; `VerbForm=Ger` → `gerund`, `Part` →
  `participle`, `Inf` → `infinitive`, `Fin` → the `Mood` value.
- Only forms present in the locale's `dico.txt` are kept, and the dictionary's
  own spelling wins over the treebank's (it is what the pane renders).

```sh
mkdir -p nlu/data && cd nlu/data   # download commands: notes/rust-pos-tagger.md
cd ../..
node scripts/build-morphology.mjs --locale es-es --treebank nlu/data --write-zip
node scripts/build-morphology.mjs --locale en-en --treebank nlu/data --write-zip
```

Like the French build, the map is pruned to lemmas that have **clues** — a lemma
with no clue list has nothing to reuse — plus the lemmas of the words clues use. A locale whose `definitions.txt` is
empty therefore keeps every line (see the coverage table below) and the script
says so.

## One line per reading

A `(form, lemma)` pair gets a line per category, person, mood **and spelling**:
`cantaba` is the 1st and the 3rd person, and the grid answer `CANTO` is *canto*
and *cantó*. Until 2026-12-12 only the richest line per category was kept, and
participles lost their gender and number (`VMP00SF` was read at the wrong
positions). Suggestions hid it; the agreement check did not, since it clears a
clue as soon as one reading agrees: 3.3 % of *correct* Spanish verb clues were
flagged, 0 % with every reading.

`FORM` keeps the source's accents (`CANTÓ`, `HARÁN`) even where `dico.txt` spells
the word bare: that is what tells the readings apart.

The map is pruned to the lemmas that have clues **or are used in one**: to turn
`RESARCIR UN DAÑO` into `RESARCIERON UN DAÑO` the runtime needs the paradigm of
RESARCIR, whether or not RESARCIR has a clue.

## Measured coverage

The map is built from up to three sources, and the richest morphology wins for a
`(form, lemma)` pair:

| source | es-es | en-en |
|---|---|---|
| UD treebanks (GSD+AnCora+PUD / EWT+GUM+PUD, 1.5 M tokens) | 3.6 % | 5.4 % |
| **FreeLing dictionary** (`--freeling`) | **69.3 %** (500 226 forms, 69 678 lemmas) | 11.1 % (30 692 lemmas) |
| Wikcionario `form_of` (`--kaikki-forms`) | +28 % (897 k links, lemma only) | — |
| **result, shipped** | **97.4 % of forms linked** (9 521 lemmas) | 22 821 lemmas |

`forms covered` alone is not what matters — `forms resolvable` is, and it folds
in the clue side: **es-es resolves 233 844 of 456 962 forms (51.2 %)** through
its own clue or a defined lemma, on the shipped zip (3.6 MB, up from 1.34 MB).

Compare fr-fr: 445 739 map lines, **71.7 %** of 440 308 forms resolvable. The
gap is not the map any more — es-es links 97 % of its forms — it is the **clue
coverage**: only 12 550 of those forms have their own gloss, and the rest borrow
from ~9 500 verb-ish lemmas. A treebank alone was the wrong tool (`3.6 %`): UD
attests only what its corpus contains, while FreeLing *is* a paradigm list, like
Morphalou. The English percentage is also deflated by `dico.txt` itself: it is a
scraped word list full of glued junk (`AAABALL`, `AAABASEBALLTEAM`), so the
denominator counts entries that are not English words.

## The blocker this uncovered — and where it now stands

**`es-es.zip` and `en-en.zip` shipped no clues at all** — `definitions.txt` was a
0-byte entry in both (they were added in January 2024 with the word list only).
Phase B wired the machinery, and the source hunt plus `scripts/build-clues.mjs`
(see [`clue-sources.md`](./clue-sources.md)) now feeds it: **es-es ships 76 660
clue lines and resolves 51.2 % of its forms**, en-en still has no clue data —
only its licence question is open.

### English specifics

FreeLing's English dictionary lacks BE, DO, GO, HAVE and NEED as verbs, and gives a
few regular verbs an unchanged past it took from a homograph (*wound*): `fixPenn` in
the builder repairs both. Rival spellings (`LEARNED` / `LEARNT`) are written
commonest first, by `freq.bin`, because the runtime uses the first it reads.

## What the sources do *not* give

The map is no longer the limit for Spanish: 97.4 % of its forms link to a lemma.
What is left is on the clue side, and it is C3's work:

1. **Clue coverage per lemma** — only 12 550 dictionary words have their own
   gloss; the rest borrow from ~9 500 verb-shaped lemmas. Nouns and adjectives
   mostly appear as lemmas in Wikcionario but their *forms* are few and often
   equal to the lemma, so they resolve as "own clue" or not at all.
2. **Length** — Wikcionario glosses are definitions: at a 60-character cap
   es-es resolves 51.2 %; at 32 characters, 30.5 %. Rewriting them into clues is
   the C3 pass (see [`clue-sources.md`](./clue-sources.md)).
3. **English** ships clues now, but its map buys little: the crossword corpus
   already clues the inflected forms, so the lemma fallback only reaches the
   7 750 forms with no clue of their own.

The format never changes: eight columns, and `definition-search.ts` needs no
edit for any of it.
