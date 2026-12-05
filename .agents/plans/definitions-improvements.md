# Definitions improvements: coverage, reuse, and inflection checking

Status: in progress · owner: none · detail: [`plans/definitions/DEFINITIONS-COVERAGE.md`](../../plans/definitions/DEFINITIONS-COVERAGE.md)

## Goal

Every dictionary word should have a definition, without shipping one clue-list per
inflected form. Reuse the lemma's definition (via Morphalou lemmatization), store
lemma-level + a morphology map, and use the map to check the French *définition
accordée* rule (clue inflected like the answer: `omirent → tairent`,
`félines → lionnes`).

## Current state (done)

`scripts/build-definitions.mjs` is built and runs (~20 s). It reads a locale zip
(`dico.txt` + `definitions.txt`) and the Morphalou 3.1 CSVs, then emits two files:

- **`definitions.txt`** — one line per **lemma** (clues of all its defined forms
  merged, deduped). **54,250 lemmas**, 13.1 MB, covers **74%** of the 440k word
  forms (up from 25%).
- **`morphalou-map.txt`** — TSV `FORM→LEMMA+CATEGORIE+GENRE+NOMBRE+MODE+TEMPS+PERSONNE`
  for every dictionary word. 27 MB raw, 2.8 MB gzipped.

Accent collisions (42,393 forms map to several lemmas after accent-stripping,
e.g. `CHATTE` = feminine of `CHAT` *and* participle of `CHATTER`) are resolved by
preferring the **defined** lemma, so `CHATTE → CHAT`, `OMIRENT → OMETTRE … passé
simple 3rd plural`.

Nothing has been written back to `client/public/fr-fr.zip` (no `--write-zip`).

## Findings

| approach | missing forms resolved |
|---|---|
| Lexique383 lemmatization | ~35k |
| fastText cosine (sim ≥ 0.65) | ~39k (only 72k/329k missing have a vector) |
| **Morphalou 3.1 lemmatization** | **224k (68%)** |

- **fastText is the wrong tool for this.** `cc.fr.300.vec` matches only 37% of the
  dictionary after normalization; the 256k missing-without-vector are rare
  inflected forms whose lemma fastText has but whose inflection it doesn't.
- **Morphalou 3.1** (695,596 forms → 139,199 lemmas, LGPL-LR, from Hugging Face
  `datasets-CNRS/Morphalou`) is the right tool — deterministic form→lemma.
- **Residue** after Morphalou: ~54k distinct lemmas (~116k forms), ~99% the rare
  tail (obscure verbs × full conjugations — `BECHEVETER`, `ENGRUMELER`…). Only
  ~500 forms are frequent enough to matter in a real puzzle.
- **Cost** for the residue via `deepseek-chat` (OpenAI-compatible, cheaper than
  Claude): **~$8** to generate all lemmas once; pennies for the frequent subset.
- **Licences**: Morphalou is LGPL-LR, Wiktionary-derived defs are CC BY-SA — needs
  a `SOURCES`/`NOTICE` file if redistributed.
- **Perf footgun fixed**: a `new Set(byWord.keys())` inside the merge loop was
  O(n²) (~min); hoisting the set made the script ~20 s.

## What's next (phases)

1. **Runtime resolution (B4) + Part A UI.** Load `morphalou-map.txt` in the worker
   (`client/src/worker/index.ts` + `definition-search.ts`), resolve
   `form → lemma → clues`, and surface it in:
   - a `?` button on each candidate word in `FillStep.vue` (popover: own clue, else
     "pluriel/féminin/passé-simple de LEMME" + the lemma's clues);
   - a one-line "meaning" under the matched word in `Definition.vue`.
   Compact the 27 MB TSV into a binary map while we're in there.

2. **Part D checker.** In the Check step, use the map's `genre/nombre/mode/temps/personne`
   to assert the clue's head word is inflected like the answer (advisory warning,
   not an error). Heuristic: lemmatize the clue's words and find the one whose
   inflection should match.

3. **B3 residue.** DeepSeek batch over the ~54k missing lemmas (order by Lexique383
   frequency; cache; idempotent). Wiktionary shortest-sense for the rare tail if we
   want to skip the LLM for junk words.

4. **Part C BYOK.** Provider + key in settings; a provider adapter (OpenAI-compatible
   + Anthropic) reused by the batch and on-the-fly generation via
   `setUserDefinitions`.

## Where the code goes

- Build: `scripts/build-definitions.mjs` (done).
- Worker: `client/src/worker/index.ts`, `client/src/worker/utils/definition-search.ts`,
  `client/src/worker/workers/definition.ts`.
- UI: `client/src/components/steps/FillStep.vue`,
  `client/src/components/sidebars/Definition.vue`, new popover component.
- Checker: `client/src/components/steps/CheckStep.vue` + a new morpho util.

## Done when

- `?` shows a meaning for every candidate word; definitions panel shows a short
  definition; both resolve through the lemma map.
- Checker flags inflection mismatches as advisory warnings.
- `build-definitions.mjs` covers all missing forms via lemma reuse and logs the
  residue; B3 fills the rest (or leaves the rare tail uncovered on purpose).
- Unit tests for the lemma-map load, form→lemma resolution, and accent-folding;
  existing `npm run test` / `npm run build` pass.
