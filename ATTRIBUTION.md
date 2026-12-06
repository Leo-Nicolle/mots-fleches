# Data attribution

The dictionary, clue and morphology files the app loads (`client/public/{locale}.zip`)
are **derived data**, not code. They are not in git (`*.zip` is ignored) and they
are rebuilt by the scripts in `scripts/`. This file records what each one is
built from and what the source licence asks for, so an attributions page/notice
can be written from it.

Numbers and provenance detail: [`.agents/notes/clue-sources.md`](.agents/notes/clue-sources.md),
[`.agents/notes/locale-morphology.md`](.agents/notes/locale-morphology.md).

| file in the zip | built from | licence | what it requires |
|---|---|---|---|
| `es-es/definitions.txt` | **Wikcionario** (es.wiktionary.org) via the Wiktextract extract, first sense per lemma | **CC BY-SA 3.0** | credit Wikcionario + its contributors, link the licence, share-alike on the derived clue text |
| `es-es/morpho-map.txt` | **FreeLing** Spanish dictionary (`form lemma TAG`, EAGLES) + Wikcionario `form_of` links | **GPL-3.0** (FreeLing) + CC BY-SA 3.0 (Wikcionario) | see "copyleft data" below |
| `en-en/definitions.txt` | **xd crossword corpus** (xd.saul.pw, mirrored as `jeggers/more_crosswords`) — clues published by NYT, LAT, Universal and 28 others | none: the corpus's MIT* tag is the uploader's, not the publishers' | see "the crossword corpus" below |
| `en-en/morpho-map.txt` | **FreeLing** English dictionary (Penn tags) | **GPL-3.0** | see "copyleft data" below |
| `fr-fr/definitions.txt`, `fr-fr/dico.txt` | not recorded in this repo — the word list and clue lists predate the phase-A work; **124 580 of the clue lines since 2026-12-05 are model output** (`scripts/generate-clues.mjs`, DeepSeek `deepseek-flash`) | unknown for the source data; the generated lines carry no upstream database right | **document the original source before any licence audit**; the generated half is a choice, not an obligation |
| `fr-fr/morphalou-map.txt` | **Morphalou 3.1** (ATILF/CNRS), `scripts/build-definitions.mjs --morphalou` | **LGPL-LR** (Lexique Ressources) | attribution to Morphalou/ATILF; the LGPL-LR is the French research-data licence |
| `fr-fr.vec.bin` | **FastText** `cc.fr.300.vec` (Common Crawl + Wikipedia), `scripts/build-embeddings.mjs` | CC BY-SA 3.0 (inherited) | attribution |

Suggested notice text for a public attributions page:

> Spanish definitions from [Wikcionario](https://es.wiktionary.org), CC BY-SA 3.0.
> French morphology from [Morphalou 3.1](https://hdl.handle.net/20.500.12128/17128), ATILF/CNRS, LGPL-LR.
> Morphology data derived from [FreeLing](https://github.com/TALP-UPC/FreeLing) (TALP Research Center, UPC), GPL-3.0.
> English clues collected by [xd](https://xd.saul.pw).
> Part of the French clue list was written by a language model (DeepSeek) for words the
> source dictionary did not cover; see [`.agents/notes/clue-generation.md`](.agents/notes/clue-generation.md).

## The two that need a decision, not a notice

**The crossword corpus** (`en-en/definitions.txt`) is the one genuinely
questionable source. The clue text is editorial content published by NYT,
LAT, Universal, USA Today and 27 other outlets; xd's author says he hopes the
corpus survives "until all of the crossword data can be released publicly" and
credits legal counsel — the corpus is a preservation project, not a grant. An
MIT tag on a Hugging Face mirror does not license the publishers' text. Using it
privately is one thing; shipping it in a monetised product is another.
WordNet 3.1 (16 MB, Princeton, permissive) is the licence-clean substitute, at
the cost of running the C3 shortening pass on English too.

**FreeLing (GPL-3.0) and Apertium (GPL-2.0)** are copyleft *data*. Deriving a
shipped `morpho-map.txt` from them raises the same question the fr-fr zip
already raises with Morphalou (LGPL-LR, weaker). If a copyleft data file is not
acceptable, the alternatives are: a Wiktionary-only map (`--kaikki-forms` alone,
97 % → ~65 % of Spanish forms linked), or a licensed lexicon.

None of this is legal advice — it is what the licences say, so the decision can
be made deliberately.
