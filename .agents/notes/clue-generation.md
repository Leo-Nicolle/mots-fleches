# Clue generation for the residue: how the LLM pass works — know-how

The last mile of coverage. Phase A/B left **124 701 French forms** that resolve
through neither their own clue nor a spelled lemma
(`plans/definitions-improvements.md` → C3, `DEFINITIONS-COVERAGE.md` → B3).
`scripts/generate-clues.mjs` gives each of them a clue with a cheap DeepSeek
model, and `scripts/lib/llm.mjs` is the shared adapter (also the shape the BYOK
client adapter mirrors).

This note records the measured scope, the decisions the code takes, and what a
run costs. The curation pass
([`CLUE-CURATION.md`](../plans/definitions/CLUE-CURATION.md)) is a different job
(it *selects* among existing clues); this one *writes* new ones.

## Measured scope (fr-fr, 2026-12-05, `--dry-run`)

| | forms | share |
|---|---|---|
| `dico.txt` folded forms | 440 282 | 100 % |
| resolve through their own clue | 111 566 | 25.3 % |
| resolve through a defined lemma | 204 015 | 46.3 % |
| **residue: nothing to resolve through** | **124 701** | **28.3 %** |

Why per **form** and not per lemma: `build-definitions.mjs` prunes
`morphalou-map.txt` to lemmas that already have clues, so a residue form has no
map row at all — there is no lemma left to borrow, and no Morphalou source in
the repo to rebuild a complete map. One clue per form is therefore both the
cheapest route to 100 % and the text the panel actually needs.

The residue is the rare tail (obscure verbs with full paradigms, compounds, odd
plurals), which is why it survived phase A/B: `BECHEVETER`, `ENGRUMELER`,
`AQUILAIN`, `À CONTRE-LUMIÈRE`. Only ~500 of these words are frequent enough to
appear in a real grid, so the pass **orders by FastText corpus frequency** (`--freq`,
200 000 corpus lines by default) and `--limit` samples the useful head.

## Cost

At `--batch 20 --max-clues 2 --max-len 40` the whole residue is **6 236
requests**, ≈3.1 M prompt + ≈4.6 M completion tokens → **≈ $3.2 off-peak /
≈ $6.4 peak** at `deepseek-flash` rates (prices move — the header of
`lib/llm.mjs` carries the `PRICES` table and `--dry-run` prints the estimate for
the run you are about to make).

Two things keep that number from growing:
- **thinking is disabled** (`{"thinking": {"type": "disabled"}}`). It is *on by
  default* on current DeepSeek models; a chain of thought per request would
  multiply the output bill for no gain on a "write two short clues" task.
- **the cache**: `.cache/llm-clues/{locale}.jsonl`, one line per word. A second
  run over unchanged data makes **zero requests** and writes identical bytes;
  a crash or a `--limit` sample resumes for free.

Sample first, then commit:

```sh
node scripts/generate-clues.mjs --dry-run                 # scope + estimate, no key
export DEEPSEEK_API_KEY=sk-…                              # never committed
node scripts/generate-clues.mjs --limit 200               # ~$0.01, review the report
node scripts/generate-clues.mjs                           # the whole residue, no zip write
node scripts/generate-clues.mjs --write-zip               # merge into client/public/fr-fr.zip
```

`--words "BECHEVETER,ENGRUMELER" --force` re-asks specific words; `--zip <path>`
rehearses the merge on a copy.

## The first full run, measured (2026-12-05)

`node scripts/generate-clues.mjs --write-zip` over the whole residue:

| | |
|---|---|
| residue | 124 701 forms |
| words accepted | 124 380 in 6 362 requests (plus the 200-word sample) |
| lines merged into `fr-fr.zip` | **124 580** (21.98 MB → zip 8.6 → 10.9 MB) |
| coverage | **71.7 % → 100.0 %** of 440 282 forms |
| cost | **$2.90**, 2 534 s wall clock, 3.60 M in (2.43 M cache-hit) / 4.52 M out tokens |
| rejections | 7 535: 3 984 too long, 3 522 "form of the answer", 32 answer, 15 too short |
| **left without any clue** | **121** |

Two things the numbers taught:

1. **The length ceiling still bites at 40.** 3 984 clues were dropped as too long;
   for long words (`SOUS-OFFICIER`, `CYTOKINES`) *every* attempt was 41–52 chars.
   The rule is data-driven, so the answer is `--max-len 48` for a repair run, not
   a looser default: past 48 the recovery stops improving (measured 99 → 99).
2. **The "form of the answer" rule was mostly wrong.** 3 522 rejections, and 92 of
   the 121 leftovers were blocked by this one rule, on clues that *are* the
   standard French definition of a derived word: `GRAINETTE` → « PETITE GRAINE OU
   MENUE CHOSE », `CHRISTOLOGIQUE` → « RELATIF AU CHRIST », `CASTILLONNAIS` →
   « HABITANT DE CASTILLON », `BUDGÉTAIRE` → « QUI CONCERNE LE BUDGET ». A base
   word is not a leak; the leak is the *answer* carrying an inflectional ending
   (`ABALOURDI` for ABALOURDIR, 90 % of the letters). The rule is now
   ratio-based: a clue word that is a base of the answer is rejected only when it
   covers ≥ 80 % of it (and is ≥ 5 letters); the answer spelled inside a longer
   clue word (`CHATONS` for CHAT) is still rejected, `key` < 5 letters stays
   unchecked so `ORAGE` is not a leak of `OR`.
3. **A report is a cache of rejects.** The rejected text was already written and
   paid for, so the pass re-validates it before asking again (`recoverRejected`,
   on unless `--no-reuse-rejects`): the repaired rule recovered **92 of the 121
   leftovers at `--max-len 40`, 99 at 48**, with **zero requests**. What is left
   is **21 entries that are not words**: `V1`, `V2`, `J3`, `KSS!`, `B.A. BA`,
   `O.R.T.F`, `P.C.E.M`, `P ETH T.`, `SUPER-8`, `HO! HO!`, and the `_` fragments
   `DÉPITEN _ DE`, `GUÉAU _`, `INSTAR À L' _ DE`, `INSU À L'_ DE`, `Ô _` — dico
   artifacts no definition can honestly describe. `--placeholder "MOT RARE"`
   exists for the operator who wants the metric at exactly 100 %; it is recorded
   in the report and never cached, so the next run retries those words.

**Known limitation:** for the rare tail the model's definition is *plausible*, not
verified (`VINGT-QUATRAIN` got « QUI A VINGT-QUATRE ANS », a real word with a
different sense). The frequent head, which is what a grid actually meets, reads
correctly. A review pass over the words whose Lexique-frequency rank is not
infinite would be the cheap way to tighten the tail further.

## Le registre appris sur les données (`--style corpus`) — the preferred one

The best description of this dictionary's style is the dictionary. So instead of
writing a register by hand, `scripts/learn-clue-style.mjs` reads one out of
`definitions.txt`:

```sh
node scripts/learn-clue-style.mjs                  # deterministic profile, no key
DEEPSEEK_API_KEY=… node scripts/learn-clue-style.mjs --refine   # + the model's reading
node scripts/learn-clue-style.mjs --dry-run        # print the sample, write nothing
```

1. **Sample** — words that carry 4-12 clues (variation over one *meaning*, which a
   single clue cannot show), chosen by `hash(seed:key)` so the sample is
   reproducible, at most 8 clues each.
2. **Measure** — lengths, one-word share, punctuation, opening patterns and the
   agreement morphology, over the *whole* file (239 165 words / 851 990 clues).
   Numbers first: the profile can be checked against the data.
3. **Read** (optional, `--refine`) — one `deepseek-flash` call: the model sees the
   numbers and the sample and writes the qualitative half ("what it feels like"),
   under the numbers, never instead of them.
4. **Write** — `scripts/assets/clue-style.{locale}.md`, plus a `.sample.json`
   sidecar for audit. Hand-editing is forbidden; re-run the script.

The measured register, which is not what a prompt would have guessed:

| | |
|---|---|
| length | median 19, p90 32, p99 48 |
| one-word clues (a dry synonym: `HAI`, `VOMI`, `SAPIN`) | 15 % |
| 2-3 words / 4+ words | 43.5 % / 41.5 % |
| `!` / `?` / comma / `OU` / `ET` | 0 % / 0 % / 0.2 % / 0.9 % / 1.7 % |
| openings | `QUI` 3.4 %, `IL` 1.5 %, `NOUS` 1.1 %, `RELATIF` 0.6 %, infinitive 9.5 % |
| wit | by double meaning, not exclamation: `ABHORRE` → « PRIS EN GRIPPE », `PANA` → « FIT DES LIEUX COMMUNS », `BISCUITERIE` → « FABRIQUE DE BOUDOIRS » |

It is injected verbatim by `--style corpus` (`corpusSystemPrompt`), under the hard
rules the validators enforce. Two constraints shaped the file: it rides in
**every** request, so it is kept to ~3 KB (≈800 tokens — the full 120-word
sample lives in the sidecar, because a 28 KB profile would cost more in prompt
tokens than the generation itself), and the measured half stays above the prose so
the file remains auditable when the model's reading drifts.

Cost with the profile in the prompt: `--style corpus --redo --limit 5000` is 250
requests, ≈$0.17 off-peak (the 800-token profile on every request is most of the
delta against the flat style).

The same know-how, written for an agent instead of a human, is the project skill
[`.agents/skills/mots-fleches-clues/SKILL.md`](../skills/mots-fleches-clues/SKILL.md).

## Register: `flat` vs `playful` (temperature is not the lever)

The first full run produced *correct but dry* clues — « PARTIE DU JOUR », « PLUS
LOIN ». Raising `temperature` alone would not have fixed that: it widens the
sampling distribution, so it adds variance (and length/agreement slips), not wit.
The register lives in the prompt; the temperature only decides how far the model
wanders from it. Three changes, in that order of importance:

1. **A dedicated pun slot.** `--style playful` asks for *exactly two* clues in a
   fixed order: `1. DÉFINITION` (the meaning) and `2. JEU DE MOTS` (calembour,
   à-peu-près, double sens, détournement d'expression). For "like the data, but
   not flat", prefer `--style corpus`: the corpus itself puts the wit in a double
   meaning (0 % of its clues end in an exclamation), which is a better target than
   an invented pun register. Few-shot examples carry
   the register: `AVOCAT` → « IL DÉFEND LE FRUIT », `RADIS` → « IL N'A PAS UN
   ROND », `OIGNON` → « IL FAIT PLEURER », `SOURIS` → « ELLE FAIT TOURNER
   L'ORDINATEUR », `LUNE` → « ELLE A SES QUARTIERS ». The prompt also says a
   forced or opaque pun is worse than none: when no pun holds (rare word, no
   double meaning), the second clue falls back to a second true definition.
2. **Temperature** — DeepSeek accepts 0–2 (default 1; `top_p` is ignored by
   `deepseek-flash` in non-thinking mode, which is the mode we use). The style
   presets are `flat: 0.3, max-len 40` and `playful: 1.0, max-len 45`, both
   overridable with `--temperature` / `--max-len`.
3. **A separate cache namespace** — `.cache/llm-clues/{locale}.{style}.jsonl`
   (`flat` keeps the historical `{locale}.jsonl`, so the first full run is never
   orphaned), and each record names its `style`. A style switch never
   re-validates or re-bills the other register; the report and
   `definitions.generated.txt` follow the same rule (`{locale}.{style}/`).

Keeping one straight definition matters for the game: French *mots fléchés*
clues are literal definitions; the pun is the *mots croisés* register. One of
each keeps the panel usable ("what does this word mean?") and gives the grid
personality. The source dictionary itself is playful where it wants to be —
`CALEMBOUR` ships « JE DEUX MAUX », « L'IDOLE DEJEUNE ET L'IDOLE DES JEUNES »,
« LA FIENTE DE L'ESPRIT QUI VOLE C'EST HUGO QUI L'A DIT » — which is the tone the
flat prompt had lost.

### Reaching words that already have a clue

A style change has to *replace* lines, and `mergeGenerated` is append-only (it
skips a key the zip already defines). So:

- `--redo` re-asks the words **this generator wrote**, not the missing ones: its
  word list is the union of the locale's caches and `definitions.generated.txt`.
  A re-asked word replaces the line(s) that fold to it; a source line is never
  touched (a residue key had no line in the source).
- A word already written in the *current* style is skipped, so repeating
  `--limit 5000` walks the frequency-ordered head in chunks (the next 5 000 each
  time) instead of re-buying the same words; `--force` re-asks them (for a new
  temperature, say).
- Cost: a full playful re-run is the same 6 362 requests (≈$3.2); the 5 000 most
  frequent words are 250 requests (≈$0.13) — start there.

Measured: `--style playful --redo --limit 5000 --dry-run` → 250 requests,
≈$0.14 off-peak for the 5 000 most frequent words. Rehearsed end-to-end against
a mock: 3 words re-asked → 3 lines replaced (the zip's line count unchanged), the
style cached in its own file, and a second run continuing with the next 3.

## Providers: DeepSeek and OpenAI, and how to compare them

`scripts/lib/llm.mjs` holds a small provider registry — both vendors speak OpenAI
chat completions, so one adapter serves both. What differs:

| | `deepseek` | `openai` |
|---|---|---|
| key | `DEEPSEEK_API_KEY` | `OPENAI_API_KEY` |
| base URL | `https://api.deepseek.com` | `https://api.openai.com/v1` |
| cheap model | `deepseek-flash` | `gpt-4o-mini` ($0.15 / $0.60 per 1M, $0.075 cached) |
| peak pricing | yes (half price off-peak) | no |
| `thinking: {type}` | sent | **not sent** — OpenAI rejects the parameter |

`--provider <id>` selects one; the cache and artifact namespaces include it
(`fr-fr.corpus.jsonl` vs `fr-fr.corpus.openai.jsonl`, `deepseek` keeping the
historical names), so a comparison is two files instead of one overwritten one.

`scripts/compare-clue-providers.mjs` runs both providers over **the same words**
(the frequency-ordered head of the generated set, written once to
`compare/{stamp}/words.txt`) with every other choice identical — style, learned
profile, temperature, length window, batch — and writes a markdown report with a
totals table per side and a per-word table quoting both clue lists:

```sh
node scripts/compare-clue-providers.mjs --limit 200 --style corpus --dry-run
DEEPSEEK_API_KEY=… OPENAI_API_KEY=… node scripts/compare-clue-providers.mjs --limit 200
```

Measured on 200 words (2026-12-05): **10 requests per side, ~$0.005 each**, 31 s
vs 41 s. The 3 KB profile rides in every request but costs almost nothing: the
identical prefix is cached, and DeepSeek billed 14 585 of 16 626 prompt tokens at
the cache-hit rate ($0.003/1M vs $0.15).

The first comparison's result — recorded because it changed the prompt:

| | median length | ≤ 20 chars | one-word clues | ≥ 4 words | rejects | cost |
|---|---|---|---|---|---|---|
| DeepSeek `deepseek-flash` | 22 | 38.5 % | 4.8 % | 51.1 % | 3 | $0.0044 |
| OpenAI `gpt-4o-mini` | 22 | 36.4 % | 1.5 % | 37.4 % | 2 | $0.0054 |
| **the data itself** | **19** | **55.3 %** | **15 %** | **41.5 %** | — | — |

Neither imitates the brevity: both explain where the dictionary states. DeepSeek
reads closer to the house — more idiomatic (`PROVOQUER` → « ALLER CHERCHER LA
BAGARRE », `GRAND-PÈRE` → « VIEUX MONSIEUR », `OLIVER` → « IL DEMANDAIT ENCORE UN
PEU DE SOUPE ») and fewer wrong senses on the tail (`PERMALIEN` → « ADRESSE WEB
STABLE », where OpenAI hallucinated « RELATIF À UN GOUVERNEMENT »; `CELLE-CI`,
`SUD-OUEST` likewise). OpenAI has more grammatical slips (« CAPACITÉ À
CONCURRENCE », « DIRECTION GÉOGRAPHIQUE DES COMPASS ») and a flatter, more
encyclopedic register. **Verdict: keep DeepSeek for the batch** — but the shared
weakness is the length, which no amount of provider choice fixes.

Why both stayed verbose: the profile *states* the numbers (median 19, 15 %
one-word) but never *orders* the behaviour. The profile's constraints now carry the
rule explicitly — « commence par chercher un synonyme d'un seul mot … une phrase en
dernier recours » — which is what the comparison showed is missing. Both sides **re-ask the words** even when a
side already generated them: `--redo` refuses to re-bill a word it finds in the
style cache, which is right for a batch and wrong for a comparison, so the tool
passes `--force` by default (`--reuse` keeps a side's older answers and asks only
what is missing — cheaper, but the sample is then asymmetric). The report is
`compare/{locale}-{style}-{a}-vs-{b}.md` next to a `.json` with the raw per-word
clues, so the verdict can be re-read after the fact.

## Regenerating everything with both providers, and merging

The two styles of run the tooling supports, once a provider is chosen:

1. **Replace the earlier text.** The first full run wrote `flat` lines (median 22
   chars, 4.8 % one-word classes) that the corpus style now beats. A `--style
   corpus --redo` run re-asks every word the generator owns and *replaces* those
   lines rather than adding to them (see `--redo` above); the old lines survive
   only where no new clue passed validation.
2. **Merge two providers.** Each provider writes into its own namespace, so the
   full regeneration is two runs (`--provider deepseek`, `--provider openai`),
   then `scripts/merge-clue-providers.mjs`:
   - keeps the winner's clues first (`--from deepseek,openai`), folds exact
     duplicates, optionally drops near duplicates (content-word Jaccard ≥
     `--near-dup`, default 0.8, `off` to disable), caps at `--max-clues` (default
     3 — the data's median is 4);
   - replaces, per merged key, the line an earlier pass wrote (fold-exact), so
     the file never holds two lists for one word; a word neither provider solved
     keeps its old line, and source lines are untouched;
   - `--dry-run` reports counts, `--write-zip` applies with a `.bak`, and
     `report.md`/`report.json`/`definitions.merged.txt` land in
     `.cache/llm-clues/{locale}.{style}.merged/`.

Order of magnitude for the whole set (124 681 words): ≈$2.3 DeepSeek + ≈$2.7
OpenAI, ~30 min each at `--concurrency 12`, and `definitions.txt` grows by roughly
one clue per word (241 k → ~370 k generated clues, zip ≈ +2 MB).

## What the model is asked for, and what is enforced

Prompt (French, `systemPrompt()`): 1–2 clues per word, ≤ `--max-len` characters
(default **40**), capitals, no final full stop, **never the answer or a member of
its family**, *agreement* with the answer (feminine plural noun → feminine plural
noun phrase; verb → same mode/tense), and the register of *mots fléchés* — a
different register per word (literal, figurative, exact synonym, expression,
wordplay). JSON mode, `temperature 0.3`, one JSON object per batch:

```jsonc
{"definitions":[{"word":"BECHEVETER","clues":["PAÎTRE L'HERBE","MANGER DE L'HERBE"]}]}
```

A retry pass is not the same request again: it appends one line asking for a
single very short clue (`retryHint`), with the character count spelled out.

Everything the model returns is **checked, not trusted** (`validateClue`): the
clue must fit the length window, carry no quote/newline (both would break
`KEY,"clue"`), not spell the answer inside itself, and — for answers of 5+
letters — not be the answer with an inflectional ending (`ABALOURDI` for
`ABALOURDIR`); a base word (`GRAINE` for `GRAINETTE`) is allowed, because that is
how French defines a derived word. Rejections are counted by reason in the
report; a word whose every clue was rejected stays pending for the next pass
(`--attempts`, 3 by default, with smaller batches). The cache only ever receives
validated text.

Measured on the first 200-word sample (2026-12-05, `--limit 200` at the then
default `--max-len 32`): 196 words accepted, **57 of 62 rejections were
"too long"** — the model writes good 33–45-character clues
("RELATIF AUX APPLICATIONS DE LA SCIENCE"), and the shipped French clues run
p90 31 / p95 38, so the cap was the problem, not the model. Re-validating that
same rejected list at `--max-len 40` accepts **52 of the 62**, including a valid
clue for each of the four words that had failed outright
(`TECHNOLOGIQUE`, `TECHNOLOGIQUES`, `DÉMOGRAPHIQUE`, `UNICODE`). `--min-len` went
6 → 5 for the same reason ("MAMIE", "OCÉAN" are clues).

Decisions taken:

1. **One line per fold, keyed with the most accented spelling** `dico.txt`
   offers (`BÊCHEVETER`, `À CONTRE-LUMIÈRE`). A fold with several readings
   (`COTE`/`CÔTE`) gets one line for one reading — the curation pass owns
   splitting readings, not this one.
2. **No invented filler by default.** A word the model cannot define is
   *reported*, not papered over; `--placeholder "TERME RARE"` exists for the
   operator who wants strict 100 % in one run and accepts the filler. Placeholders
   are not cached, so the next run retries those words.
3. **Append, never rewrite.** Generated lines are added at the end of
   `definitions.txt` (sorted by folded key), so the diff is "N added lines" and
   the existing 111 k lines stay byte-identical. Keys the zip already defines are
   skipped, which is what makes a second `--write-zip` a no-op.
4. **`--max-len` defaults to 40** (45 in the playful style) and 48 is the repair
   setting; the ceilings come from the shipped clues (p90 31, p95 38), not from a
   style rule.
5. **The provider contract is a module, not a shell call.** `lib/llm.mjs` exposes
   `chat`/`chatJson`/`makeClient` with retries (429/5xx/network/empty answer,
   honouring `Retry-After`), a fatal 401/402/403, and `extractJson` for a
   fenced or chatty answer — enough for the curation pass (C3) and the browser
   BYOK adapter (C4) to share the same shape.

## Files

- `scripts/generate-clues.mjs` — the pass (selection, prompt, cache, validation,
  report, zip merge). Tests: `scripts/generate-clues.test.mjs` (23 cases).
- `scripts/lib/llm.mjs` — the adapter. Tests: `scripts/llm.test.mjs` (13 cases).
- `scripts/build-definitions.mjs` — reused verbatim for `fold`, `buildSpellings`,
  `dedupeClues`, `formatDefinitionLine`, `readCorpusSpellings`; the residue rule
  is the runtime's own (`WordsSearch.getDefinitions`).
- `.cache/llm-clues/` — git-ignored cache and reports; `--out-dir` for the
  generated file.
- `client/public/{locale}.zip` — `definitions.txt` appended in place by
  `--write-zip` (`.bak` first, like the other builds).

## Done when

- `node scripts/generate-clues.mjs` over the whole residue leaves
  `Still without a clue (0)` in the report (or the leftovers are known model
  failures, each with a reason).
- `--write-zip` takes the shipped zip from 71.7 % to 100 % of forms resolvable,
  and the runtime parses the appended lines like any other (`definitions-locale`
  tests still pass).
- Re-running on unchanged data makes zero requests and identical bytes.
