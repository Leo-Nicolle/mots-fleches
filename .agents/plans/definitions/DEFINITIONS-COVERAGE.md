# Definitions coverage + learning UI — plan

> **Status (2026-12-05): parts A and B of this plan shipped, including the
> data for all three locales.** The runtime no longer uses MiniSearch: a
> fold-keyed `Map` resolves own clues, then a lemma's clues re-inflected to the
> form (`client/src/worker/utils/definition-search.ts`, per locale via
> `locale-profile.ts`). Coverage is fr **100.0 %** (B3 generated the residue),
> es **51.2 %**, en **36.8 %**
> — the es/en data came from Wikcionario/FreeLing/the xd corpus
> ([`../../notes/clue-sources.md`](../../notes/clue-sources.md)). Current state:
> [`../definitions-improvements.md`](../definitions-improvements.md#current-status-2026-12-05).
> Still open here: **B2's fastText fallback** (superseded — the morphology map
> covers it), the **B3 repair run** (`--max-len 48`, which recovers 99 of the 121
> leftovers for free — see
> [`../../notes/clue-generation.md`](../../notes/clue-generation.md)) and part
> **A1/A2 UI**. Part **D** (the *définition accordée* checker) is **done for
> French** — advisory, in the check step, 2.2 % of the shipped clues flagged.

Scope: how to fill the missing definitions without generating one per inflected
form, surface a word's meaning in the UI, and move definition generation to a
cheap provider (DeepSeek) with BYOK later.

## Why

- `dico.txt` holds ~440k word forms (normalized); only ~111k have a clue in
  `definitions.txt`. The other ~329k are mostly conjugations/plurals of a
  defined lemma, so one definition per form is highly repetitive.
- A user meets an unknown word in two places (candidate list, definitions panel)
  and today can't learn what it means.

## Measured numbers (2026-12-05)

| approach | missing forms resolved |
|---|---|
| Lexique383 lemmatization | ~35k |
| fastText cosine (sim ≥ 0.65) | ~39k (only 72k/329k have a vector) |
| **Morphalou 3.1 lemmatization** | **224k (68%)** |

- Morphalou 3.1: 695,596 inflected forms → 139,199 lemmas (LGPL-LR, downloadable
  from Hugging Face `datasets-CNRS/Morphalou`, `Morphalou3.1_formatCSV.zip`).
- **Residue after Morphalou: 63,712 distinct lemmas** (~105k forms), of which
  21,021 forms aren't in Morphalou at all.
- The residue is ~99% the rare tail (obscure verbs with full conjugation tables
  — `BECHEVETER`, `ENGRUMELER`, `CHIQUETER`…). Only **~500 forms** are frequent
  enough (freq ≥ 1/M in Lexique383) to matter in a real puzzle.
- Cost via `deepseek-chat`: **~$8** to generate all 63,712 lemmas once; pennies
  if we only generate the frequent subset.

### Build output (`scripts/build-definitions.mjs`, done — phase A re-accent)

- `definitions.txt` (**per-form**, not lemma-level — merging onto the lemma lost
  each form's own inflection and was reverted): **114,488** defined forms,
  **14.0 MB**, keys and clue text re-accented and deduped (`AALÉNIEN`,
  `MATIÈRE TEXTILE VÉGÉTALE`).
- `morphalou-map.txt` (TSV): `FORM→LEMMA+CATEGORIE+GENRE+NOMBRE+MODE+TEMPS+PERSONNE`
  for every dictionary word, **445,739** lines, with the surface forms spelled
  faithfully (`DÉCHIFFRÉ`, `AIMÉE`).
- **71.7%** of the 440,308 dictionary forms resolve through their own clue or a
  defined lemma.
- Accent-collision handling: 19,692 folded keys have several spellings
  (`CHATTE` = fem. of `CHAT` *and* participle of `CHATTER`; `COTE` = *cote*,
  *côté*, *côte*). The resolver keeps every candidate and picks a spelling from
  the source, the corpus frequency, or the morphology of the line.

## Current state (files)

- Definitions ship in a locale zip (`dico.txt` + `definitions.txt`), decompressed
  and loaded in `client/src/worker/index.ts` (~L371). Lookup is a fuzzy
  MiniSearch in `client/src/worker/utils/definition-search.ts`.
- Word proposal UI: `client/src/components/steps/FillStep.vue` (`.word-row`
  candidates). Definitions panel: `client/src/components/sidebars/Definition.vue`.
- Embeddings: `ThemeVectors` (Int8 matrix) in `client/src/worker/utils/theme.ts`,
  built by `scripts/build-embeddings.mjs` from `cc.fr.300.vec.gz`. `normalizeWord`,
  `embedQuery`, `rankCandidates` (cosine) already exist.

## Part A — Learning UI

### A1. "?" on candidate words (`FillStep.vue`)

- Each `.word-row` in the candidate list gains a small `?` button (right side).
- Click opens a popover showing, in order of preference:
  1. the word's own clue(s) (short);
  2. else "forme de **LEMME**" + the lemma's clue(s);
  3. else "≈ **NEAREST**" + that word's clue(s) (fastText fallback).
- The popover must not break the existing hover-preview (`emit('hover', w)`) or
  the `place` click. Keyboard accessible; reusable popover component
  (pattern already exists in `InfoPopup.vue` / `MentionLink.vue`).

### A2. Short definition in the definitions panel (`Definition.vue`)

- When `getDefinitions` returns a match, render a one-line "meaning of the word"
  under the title (from the direct map below), so a user who doesn't know the
  word can learn it. The clickable clue list (user/dico) stays as-is.

## Part B — Coverage (build-time)

The strategy is lemmatizer-first, then a small LLM pass. Nothing runs at runtime
except lookup.

### B0. A direct word→definitions map

- Add a normalized `Map<string, string[]>` (via `normalizeWord`) built from
  `definitions.txt`, alongside MiniSearch (which stays for fuzzy search).
- This is what A1/A2 use: exact lookup, no fuzzy, no latency.

### B1. Lemmatize with Morphalou (primary) — **done**

- `scripts/build-definitions.mjs` parses the Morphalou per-category CSVs into a
  `form → meta[]` map (a form can resolve to several lemmas after accent-stripping).
- Outputs **two** files:
  - `definitions.txt` — one line per lemma (clues of all its defined forms merged,
    deduped).
  - `morphalou-map.txt` — TSV `FORM→LEMMA+CATEGORIE+GENRE+NOMBRE+MODE+TEMPS+PERSONNE`
    for every dictionary word.
- Collision rule: prefer the candidate lemma that is **defined** (`CHATTE → CHAT`,
  not `CHATTER`). `definedForms`/`definedLemmas` sets are hoisted out of the loops
  (a `new Set(byWord.keys())` inside the loop was an O(n²) footgun — now ~20 s).

### B2. fastText fallback (forms outside Morphalou)

- For the ~21k forms not in Morphalou, use the existing fastText vectors
  (`rankCandidates`) to find the nearest *defined* word, flagged `≈`. Minor
  fallback — not the primary tool (fastText only has vectors for 22% of the
  missing forms).

### B3. Generate only the residue (LLM, DeepSeek) — **done** (`scripts/generate-clues.mjs`)

- Status 2026-12-05: **run and merged** — 124 580 lines, $2.90, 29 min, fr-fr at
  **100.0 %** of 440 282 forms. Mechanics, the measured run and the two rule
  repairs it exposed: [`../../notes/clue-generation.md`](../../notes/clue-generation.md).
- **Per form, not per lemma** (the plan assumed lemmas): `morphalou-map.txt` is
  pruned to lemmas that already have clues, so a residue form has no map row and
  no lemma to borrow. Measured residue: **124 701 forms** (28.3 % of 440 282), of
  which 111 566 (25.3 %) have their own clue and 204 015 (46.3 %) resolve through
  a defined lemma.
- **DeepSeek** `deepseek-flash` (the legacy `deepseek-chat` alias is accepted —
  same model), OpenAI-compatible, JSON mode, `temperature 0.3`, **thinking
  disabled** (it is on by default and would multiply the bill). The adapter is
  `scripts/lib/llm.mjs` — the same one C3 (curation) and C4 (BYOK) reuse.
- Ordered by FastText corpus frequency (Lexique383 is not in the repo; the 1.2 GB
  `cc.fr.300.vec.gz` is already the accent/frequency source), so `--limit`
  samples the words that appear in real grids first.
- Cached per word in `.cache/llm-clues/{locale}.jsonl`: a re-run makes zero
  requests and resumes after a crash. `--dry-run` prints scope and cost
  (6 236 requests, ≈$3.2 off-peak for the whole residue) without a key.
- The length window comes from the data, not taste: `--max-len 40` (shipped clues
  run p90 31 / p95 38). The first 200-word sample at a 32-char cap lost 57 clues
  and 4 words to "too long"; all four have a valid 33–40-char clue.
- Output is appended to `definitions.txt` (`WORD,"clue1","clue2"`), sorted by
  folded key, skipping keys the zip already defines — so the existing 111 k lines
  stay byte-identical and a second `--write-zip` is a no-op.
- Every returned clue is validated (length, format-breaking quotes, the answer or
  a form of it inside the clue) and rejected ones are counted by reason; words
  with nothing left are retried (`--attempts`) and then reported, not papered
  over (`--placeholder` is opt-in filler for a strict 100 % run).

### B4. Wiring / runtime resolution

- Build side is done (B1). Remaining client work: load `morphalou-map.txt`, and
  resolve `form → lemma → clues` at runtime for the "?" popover and the
  definitions panel (a compact binary map can replace the 27 MB TSV later).

## Part C — BYOK (future)

- A settings field for provider + API key (localStorage, like existing
  preferences). Provider adapter (OpenAI-compatible **and** Anthropic) reused by
  both the build-time batch (B3) and runtime.
- "Generate on the fly": in the definitions panel, when a word has no local
  definition, call the configured provider and cache the result as a user
  definition (path already exists via `setUserDefinitions`).

## Part D — Checker: *définition accordée* — **done, French only**

French crossword tradition: the clue's head word is inflected like the answer
(`omirent → tairent`, `félines → lionnes`). The check step now enforces it as an
**advisory** warning, because `morphalou-map.txt` gives every word's
`genre/nombre/mode/temps/personne`.

- `WordsSearch.checkAgreement(pairs)` (`definition-search.ts`) takes the
  `(word, clue)` pairs of the grid: the head word of each typed clue is the first
  content word (`QUI SE RAPPORTE AUX FÉLINS` → `RAPPORTE`, `LE PETIT CHAT` →
  `PETIT`), tagged by the wasm UPOS tagger, and it is compared with the answer in
  one *family* — noun, adjective, participle or finite verb — that both sides have
  a reading for.
- A feature is compared only where both sides state one (`-` and `invariable`
  say nothing) and the values only have to intersect: `CONSTERNE` is listed as the
  imperative *and* the indicative, and a clue that matches either reading reads
  correctly. One agreeing reading clears the pair, so the check never argues
  about a homograph. Anything the map cannot judge (a word it does not know, a
  clue whose head is a relative clause for a noun answer) gets no verdict.
- A mismatch is reported with what the head word would read as (`FÉLIN` →
  `FÉLINS` for LIONS, `OUBLIE` → `OUBLIÈRENT` for OMIRENT), but only when the
  rewrite is the same word re-inflected — a verb re-conjugated, a word re-numbered
  or a form of the answer's own lemma. Otherwise the warning stands without a
  rewrite (`OUVRAGES` for ANNALES could only "become" `OUVRAGÉES`, which is a
  different word).
- **Two kinds of agreement it does not judge**, because the data does not carry
  it: a *Nom commun*'s gender (Morphalou leaves most of them empty, so `CHATTE`
  and `CHAT` agree as far as the check knows) and a clue whose head is another
  word of another family (a verb headed by a noun). Both stay silent rather than
  guess — this is a style check, not a validity rule.
- **Measured on the shipped data**: 4 054 sampled `(word, first clue)` pairs of
  `fr-fr` flag 89 (= 2.2 %), 68 of them with a suggested rewrite. The residue is
  mostly genuine (a plural clue head for a singular answer), with some tagger
  noise in context-free tags and a few participle homographs.
- Locale scope: `frFr.checkAgreement` is on; `esEs` is off (an `es-es` clue is a
  Wikcionario *gloss*, not a one-word clue, so agreement would fire on the
  gloss's own syntax) and `enEn` is off (English is not re-inflected at all).

## Files touched

- UI: `client/src/components/steps/FillStep.vue`,
  `client/src/components/sidebars/Definition.vue`, new popover component.
- Worker: `client/src/worker/utils/definition-search.ts` (B0 map + lemma map load),
  `client/src/worker/index.ts` (parse `morphalou-map.txt`),
  `client/src/worker/workers/definition.ts` (message types only if needed).
- Build: `scripts/build-definitions.mjs` (done), maybe extend
  `scripts/build-embeddings.mjs`.
- i18n: fr/en/es keys for the new buttons and notes.

## Licences to record

- Morphalou 3.1 is **LGPL-LR** (Lesser GPL for Linguistic Resources) — requires
  attribution/notice if redistributed. Wiktionary-derived definitions are
  **CC BY-SA**. Add a `SOURCES`/`NOTICE` file listing both.

## Open decisions

1. **Grammatical adaptation**: v1 "pluriel de X" tag vs rule-based plural/tense
   rewriting of the clue text (later).
2. **Residue source**: LLM for all 63k lemmas (~$8), or LLM only for frequent
   words + Wiktionary shortest-sense for the rare tail (cheaper, flatter).
3. **Difficulty**: add the `freqfilms2`-derived 1–4 difficulty column now or later.
4. **DeepSeek French wordplay quality** vs Claude — worth a small side-by-side
   sample before committing the batch.

## Done when

- "?" shows a meaning for every candidate word (own clue, "forme de L", or "≈").
- Definitions panel shows a short definition of the matched word.
- `build-definitions.mjs` covers all missing forms via lemma/synonym reuse and
  logs a small residue count (~63k distinct lemmas).
- Unit tests for the B0 map, lemmatization/dedup, and accent-folding; existing
  `npm run test` / `npm run build` still pass.
