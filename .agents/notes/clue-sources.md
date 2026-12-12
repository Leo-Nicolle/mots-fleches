# Clue sources: what exists, what to download — know-how

Where Spanish and English clue text could come from, and what each source
actually buys. Phase B (see
[`plans/definitions-improvements.md`](../plans/definitions-improvements.md))
wired the resolution machinery for es/en and found the blocker: **their
`definitions.txt` is a 0-byte entry**, so nothing resolves for those locales.
This note is the source hunt that followed.

## Why not scrape a crossword-solution site

The obvious shortcut — crawl FSolver or one of its cousins for clue/answer
pairs — is the one route that is both **forbidden and unnecessary**.

FSolver's own CGU, [article 1](https://www.fsolver.fr/cgu), says in as many
words:

> « Toutefois, il est à noter que les définitions proviennent de l'excellent
> site wiktionary.org. » — **the definitions come from Wiktionary**
> « Toute reproduction même partielle des contenus de FSolver est interdite sans
> l'autorisation expresse et écrite du propriétaire du site. » … « Toutes les
> informations, données, textes, tableaux […] constituent une base de données
> pour laquelle […] le propriétaire du site détient les droits de propriété. »

That second sentence is the EU *sui generis* database right, and it forbids
precisely what a scraper does. Their `robots.txt` also sets
`Content-Signal: ai-train=no` and blocks AI crawlers (GPTBot, CCBot,
Google-Extended, Applebot-Extended, Bytespider) outright. The neighbours are no
better: `dico-mots.fr` blocks crawlers, `mots-croises-solutions.com` blocks
`/engine/*`, `motsfleches.net` and `solution-croises.com` publish no reuse
licence at all.

So scraping a solution site would copy a database its owner forbids copying, in
order to reproduce text that is **CC BY-SA upstream anyway**. The answer is to
go to the upstream — which is what `scripts/build-clues.mjs` does, and it gets
all of Wiktionary instead of the subset one site happened to index.

Everything below downloads into `sources/` (git-ignored, ~2.9 GB):

```sh
mkdir -p sources/{kaikki,clues-en,dictionaries,wordnet} && cd sources
# Spanish definitions, in Spanish (Wikcionario, via Wiktextract):
curl -LO https://kaikki.org/eswiktionary/Espa%C3%B1ol/kaikki.org-dictionary-Espa%C3%B1ol.jsonl   # 1.4 GB
# English→Spanish glosses + form_of links (en.wiktionary's Spanish words):
curl -LO https://kaikki.org/dictionary/Spanish/kaikki.org-dictionary-Spanish.jsonl               # 1.0 GB
# English crossword clues (6.0 M clue usages, 31 publications):
curl -LO https://huggingface.co/datasets/jeggers/more_crosswords/resolve/main/clues.csv          # 196 MB
# English glosses:
curl -LO https://wordnetcode.princeton.edu/wn3.1.dict.tar.gz && tar -xzf wn3.1.dict.tar.gz       #  16 MB
# Spanish/English morphology (form → lemma + POS/features):
for f in MM.nom MM.adj MM.verb MM.adv MM.vaux MM.tanc MM.int; do
  curl -LO "https://raw.githubusercontent.com/TALP-UPC/FreeLing/master/data/es/dictionary/entries/$f"; done
for f in noms verbs adjs adv extra; do
  curl -LO "https://raw.githubusercontent.com/TALP-UPC/FreeLing/master/data/en/dictionary/entries/$f"; done
```

## What each source gives

| source | locale | gives | size | licence |
|---|---|---|---|---|
| **Wikcionario extract** (`kaikki.org/eswiktionary`) | es | 856 k entries, 852 k with a **Spanish** gloss, 704 k `form_of` links, 856 k words | 1.4 GB | Wiktionary: CC BY-SA 3.0 |
| **en.wiktionary Spanish extract** (`kaikki.org/dictionary/Spanish`) | es | 814 k entries, 690 k `form_of`, 116 k paradigms (`forms[]`) — but glosses are in **English** | 1.0 GB | Wiktionary: CC BY-SA 3.0 |
| **FreeLing Spanish dictionaries** (`data/es/dictionary/entries`) | es | 669 k `form lemma TAG` lines, **500 k distinct forms, 69 678 lemmas**, real morphology tags | 19 MB | GPL-3.0 |
| **xd / more_crosswords** (`clues.csv`) | en | **6 045 202 clue usages**, 291 629 distinct answers, 31 publications | 196 MB | MIT tag on the HF mirror, but see below |
| **WordNet 3.1** (`dict/`) | en | 149 400 lemmas with glosses (a definition, not a clue) | 16 MB | Princeton WordNet licence (permissive) |
| **FreeLing English** (`data/en/dictionary/entries`) | en | 66 k lemmas, `form lemma PENN-TAG` | 2 MB | GPL-3.0 |
| Apertium `apertium-spa` / `apertium-eng` | es/en | lemma + paradigm XML, needs `lttoolbox` to expand | 13 MB | GPL-2.0 |

Measured against the shipped dictionaries (`es-es.zip` 456 962 forms,
`en-en.zip` 567 275 forms — the latter inflated by scraped junk like
`AAABALL`):

| | es-es | en-en |
|---|---|---|
| forms with a **lemma link** (morphology) | **97.4 %** (FreeLing 50.4 % ∪ Wiktionary 61.7 %) | ~36 % (xd answers ∪ FreeLing) |
| forms whose lemma has a **gloss/clue** | **63.9 %** (291 856) | **36.5 %** (207 008 via xd) |
| for comparison, fr-fr today | — | 71.7 % |
| phase-B map (UD treebanks only) | 3.6 % | 5.4 % |

So: **Spanish goes from 0 % to ~64 % resolvable with two downloads**, and
English from 0 % to ~36 % *with real crossword clues* rather than definitions.

## The two different things called "a clue"

A **definition** (`PERRO → "Mamífero carnívoro doméstico…"`) is not a
mots-fléchés **clue** (`CHIEN → "MEILLEUR AMI DE L'HOMME"`). The French data is
already clue-style; the English xd source is too (`ABA → "Litigator's group"`).
Spanish has **no open crossword clue database at all** — the only Spanish clue
text available is Wikcionario's *definitions*, so Spanish needs a rewriting pass
that the French side never did.

That pass has two halves, and only the second one is the LLM work of
[`plans/definitions/CLUE-CURATION.md`](../plans/definitions/CLUE-CURATION.md):

1. **Sense selection** (free). Wikcionario lists senses in order, and the
   *first* one is the dominant sense — `CASA → "Edificación destinada a
   vivienda."`, `GATO → "(Felis catus) Animal carnívoro de la familia de los
   felinos, domesticado como animal de compañía."`, `PERRO → "(Canis lupus
   familiaris) Variedad doméstica del lobo…"`. Picking the *shortest* gloss
   instead — which is tempting, since the aim is a short clue — loses exactly
   the words that matter: `GATO → "Tres en línea"` (the game), `PERRO →
   "Inhábil"` (an adjectival sense), `CASA → "Convento"`. So the build must take
   the first non-form-of sense and shorten it; the resulting length is what the
   next step has to deal with (`Edificación destinada a vivienda.` is already 30
   characters; `Mueble que consta de una superficie plana y horizontal sostenida
   por patas.` is not).
2. **Shortening to clue length** (the LLM pass). `HABLAR → "Usar un idioma para
   comunicarse."` is 30 characters and usable as-is; most glosses are 60–100
   characters (471 951 of them) and read as an encyclopedia, not a crossword.
   Only ~5 % of the dictionary forms get a ≤30-character gloss straight away.

## The licence that actually matters

- **Wiktionary** (both extracts): CC BY-SA 3.0. Shipping derived clue text
  means attribution and share-alike on that text — workable for a public site,
  but it is not "public domain".
- **WordNet**: the Princeton WordNet licence, permissive with notice.
- **FreeLing** (GPL-3.0) and **Apertium** (GPL-2.0): copyleft *data*. Deriving
  a shipped morphology file from them is the same class of question as
  Morphalou (LGPL-LR), which fr-fr already ships — but it is a decision, not a
  default.
- **xd / `more_crosswords`**: the dataset's MIT tag is the uploader's, not the
  publisher's. The clue text is editorial content of the NYT, LAT, Universal and
  28 other publications; xd's author says outright that he hopes the corpus
  survives "until all of the crossword data can be released publicly" and
  credits legal counsel. **Redistributing those clues in a monetised product is
  the one genuinely risky move here.** WordNet (or a licence-clean source)
  avoids it at the cost of needing the shortening pass for English too.

## The extractor: `scripts/build-clues.mjs`

Turns either source into the `FORM,"clue","clue"` file the runtime already
reads. Nothing is invented — a clue is a source gloss, trimmed.

```sh
node scripts/build-clues.mjs --locale es-es --kaikki sources/kaikki/kaikki.org-eswiktionary-Espanol.jsonl --out-dir out/es
node scripts/build-clues.mjs --locale en-en --xd sources/clues-en/more_crosswords-clues.csv --out-dir out/en
```

Two details decide whether the output is usable:

- **the first sense wins**, not the shortest (see above);
- a glossed **lemma is kept even when it is not a dictionary word**. In es-es
  only 12.5 k of the 98 k glossed lemmas are dictionary forms themselves; they
  are exactly what the fallback borrows from, so filtering the extract by
  `dico.txt` throws away the entries that matter.

Measured output (2026-12-05):

| run | clue keys | clues | definitions.txt | es-en forms resolvable |
|---|---|---|---|---|
| es-es, `--max-len 32` (clue-length) | 56 090 (12 550 dictionary + 43 540 lemmas) | 62 659 | 1.63 MB | **30.5 %** (139 589) |
| es-es, `--max-len 60` (definition-length) | 76 659 (12 550 + 64 109) | 97 700 | 3.46 MB | **51.2 %** (233 844) |
| en-en, `--xd` (real clues, no rewriting) | 200 902 (35.4 % of the dictionary) | 746 816 | 17.54 MB | 35.4 %, already clue-style |

The gap between 51 % and the 63.9 % ceiling measured over *all* glossed lemmas
is exactly the glosses longer than 60 characters — the ones C3's rewriting pass
has to turn into clues. English is usable as-is (a published clue is already a
clue).

## Where it stands

**es-es now ships both files.** `scripts/build-morphology.mjs` grew a FreeLing
reader (`--freeling <dir> --tagset eagles`, plus `--kaikki-forms` for the lemma
links FreeLing lacks), so the map covers **97.4 %** of the Spanish forms:

```sh
node scripts/build-clues.mjs      --locale es-es --kaikki sources/kaikki/kaikki.org-eswiktionary-Espanol.jsonl --max-len 60 --write-zip
node scripts/build-morphology.mjs --locale es-es --freeling sources/dictionaries/freelings-es --tagset eagles \
                                  --kaikki-forms sources/kaikki/kaikki.org-eswiktionary-Espanol.jsonl --write-zip
```

That was, when first built, 76 660 clue lines + 261 693 map lines, a 3.61 MB zip, and **233 844 of
456 962 forms resolvable (51.2 %)** — verified end-to-end by
`client/test/unit/definitions-locales.test.ts`, which loads the shipped zip and
checks that `CASA` answers with its own gloss, `ABANDONANDO` with
`"gerundio de ABANDONAR"`, and `CASAS` with `"femenino plural de CASA"`.

**en-en ships both files too**, from the xd corpus and FreeLing:

```sh
node scripts/build-clues.mjs      --locale en-en --xd sources/clues-en/more_crosswords-clues.csv --write-zip
node scripts/build-morphology.mjs --locale en-en --freeling sources/dictionaries/freelings-en --tagset penn --write-zip
```

200 903 clue lines + 57 153 map lines, 8.98 MB zip, **208 652 of 567 275 forms
resolvable (36.8 %)**. Note how little the map adds there: the corpus already
clues the inflected forms themselves (`HOUSES`, `WALKED`, `RUNNING` all have
their own entries), so the lemma fallback only reaches the **7 750** forms that
have no clue of their own — the note ("plural of HOUSE") is an extra block, not
a replacement.

(Figures from before 2026-12-12, when the word list was trimmed to 315 253 entries and
the map rebuilt with every reading. Rebuild the map after replacing the clues: it keeps
the lemmas that have clues or are used in one.)

Still open:

1. C3's rewriting pass for the Spanish glosses over 60 characters (that is the
   gap between 51.2 % and the 63.9 % ceiling).
2. Attribution and the licence decisions — see
   [`ATTRIBUTION.md`](../../ATTRIBUTION.md).
