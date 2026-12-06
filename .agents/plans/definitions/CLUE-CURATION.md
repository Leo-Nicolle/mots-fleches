# Clue curation pass (offline, LLM) — spec

Status: spec only, not implemented · owner: none · part of
[`../definitions-improvements.md`](../definitions-improvements.md)
phase C (item 3) · mechanics of the data files:
[`../../notes/definition-inflection.md`](../../notes/definition-inflection.md).

The pass has **two more jobs than when it was written**, both now measured:

- **Spanish shortening.** es-es ships 76 660 Wikcionario *definitions* (there is
  no open Spanish crossword clue database), capped at 60 characters, and
  resolves 51.2 % of its forms. Rewriting them into clues is what closes the gap
  to the 63.9 % ceiling — the same "select and re-group, never invent" rule does
  not apply here, since these are not piles of existing clues but single glosses
  that have to be compressed.
- **French residue.** The ~54 k lemmas with no clue are unchanged.

English needs neither: its clues already are crossword clues (see
[`../../notes/clue-sources.md`](../../notes/clue-sources.md)).

## Why

Phase A made the clue lists faithful and deduped them **lexically** (fold-equal
clues only). What is left is not duplication but *source pollution*, in two
shapes:

1. **Paraphrase floods** — one entry lists many clues for the same sense.
   `NAÎTRE` has 20, of which `VOIR LE JOUR`, `PARU AU GRAND JOUR`,
   `VENU AU MONDE`, `S'ÉVEILLER À LA VIE` share no word at all. A lexical
   near-duplicate test (content-word Jaccard ≥ 0.6) finds **1 of 190 pairs** in
   that block, so no string heuristic will clean it. The flood spreads: the
   lemma fallback re-inflects the *whole* list for every form of the paradigm.
2. **Piles** — a line whose clues cover several different words, because the
   source had already folded them together before phase A could recover the
   accents. `NE` is one line with **53** clues: `ARRIVÉ À TERME` (*né*),
   `ENTRE LE SEPTENTRION ET LE LEVANT` (the letter N), `PRECEDE UN PAS`
   (…), `BOMBARDIER A VALCOURT` (junk). Re-accenting cannot split it; only
   knowledge of what each clue means can.

Both hurt exactly where the player looks: a 2-letter answer gets three blocks
and ~30 clues, most of them paraphrases.

## Measured scope (fr-fr, 2026-12-05)

| definition lines with | lines | clues | clue text |
|---|---|---|---|
| > 8 clues | 34 126 | 385 774 | 7.1 MB |
| **> 12 clues** | **5 792** | **95 873** | **1.8 MB** |
| > 16 clues | 2 066 | 43 222 | 809 KB |
| > 20 clues | 706 | 18 498 | 350 KB |
| > 40 clues | 36 | 1 847 | 36 KB |

- 114 488 definition lines in total; clues per line: median **4**, p90 **11**,
  p99 **19**, max **78**.
- 2 781 folded keys have 2–5 *spelled* readings (already separate lines, phase A
  fixed those); of them **50** look like a pile (the plain line holds ≥ 2× the
  clues of all its spelled siblings — `NE` 53 vs `NÉ` 8, `DE` 29, `ÉPI` 36).
- **Fallback amplification**: 2 886 lemmas with > 12 clues are reached through
  `morphalou-map.txt`, covering **23 934 forms** — every one of those forms
  currently shows the lemma's whole list (`ÎLE` 56, `ÈRE` 47, `ÊTRE` 43 over 41
  forms, `ÔTER` 39 over 37 forms).

## What the pass does

One request per **definition line**, and the model may only *select*, never
invent (generating missing clues is B3's job, not this pass's):

- input: the line's key (faithful spelling), its morphology (candidates from
  `morphalou-map.txt`: `ne` adverbe / `né` participe passé de *naître* / …), and
  its clue list in source order, numbered;
- output: the clues to keep, **grouped by the reading they belong to**, at most
  `--max-clues` (default 8) per reading.

```jsonc
// one line in, one object out (JSON mode, temperature 0)
{
  "readings": [
    { "reading": "NE",  "keep": [4, 11, 23] },        // adverbe de négation
    { "reading": "NÉ",  "keep": [1, 2, 5, 7, 9, 12] },// participe passé de naître
    { "reading": "N",   "keep": [14] }                // la lettre
  ],
  "drop": { "19": "clue de vaisseau, homonyme d'un autre mot", "…": "…" }
}
```

- `reading` must be one of the spellings handed in the prompt (the fold's
  candidate spellings from the data); returning an unknown reading rejects the
  line.
- `keep` are **indices into the input clues** — this is what makes "no invented
  clue" machine-checkable, and it keeps the source's spelling and accents.
- A line that turns out to be a pile is emitted as **several lines, one per
  reading spelling** (`NÉ,"…"` + `NE,"…"`), which the runtime already renders as
  separate blocks (one result per spelled line, phase A).

## Validation (all machine-checkable, no human in the loop for the happy path)

1. JSON parses; `readings` is non-empty; every `reading` is in the allowed set.
2. Every index is an integer within the input range, no duplicates across the
   whole object (a clue belongs to one reading).
3. Each reading keeps 1…`--max-clues` clues.
4. The kept clues, re-folded, are unique per line (reuse `fold` /
   `dedupeClues` from `scripts/build-definitions.mjs`).
5. Every kept clue is byte-identical (after trim + NFC) to an input clue.
6. The line keeps **at least half** of its clues unless the model explains the
   drop in `drop` (a guard against a model that trims everything).
7. Output format stays `KEY,"clue1","clue2",…`, keys unique after NFC, no
   newline or `"` inside a clue.

A line that fails any check is **left as it is** and reported in the run report
with the raw model answer — never silently rewritten.

## Scope selection

Only lines that actually need it are sent, chosen by reason (each logged):

| reason | rule | count |
|---|---|---|
| `long` | more than `--threshold` clues (default 12) | 5 792 |
| `pile` | plain line with ≥ 2× the clues of all its spelled siblings | 50 |
| `borrowed` | lemma reached by the fallback with > `--borrowed-threshold` clues (default 10) | ~3 000 |

`--threshold 20` drops the run to 706 lines / 350 KB of clue text if the cost or
the review burden matters. Everything below the threshold is not sent — the
median entry (4 clues) is untouched, which is what keeps the change reviewable.

## Idempotency, caching, safety

- Cache: `.cache/curation/{locale}.jsonl` (add `.cache/` to `.gitignore`),
  keyed by `sha256(source | lineKey | sorted kept-clues | promptVersion)`. A
  second run over unchanged data makes **zero requests** and rewrites the same
  bytes; a rebuild of `definitions.txt` invalidates only the lines whose clue
  list changed.
- `--review` (default): writes the report and a unified diff, touches no zip.
  `--write-zip` applies it (`.bak` first, like `build-definitions.mjs`).
- Never curated: lines at or below the threshold, user words, and any line whose
  model answer fails validation (see above).
- Run *after* `build-definitions.mjs` (it consumes the re-accented file); the
  two passes are independent, and the curation cache keys on the input clues, so
  a later rebuild only re-queues what changed.

## Provider and adapter

- DeepSeek `deepseek-flash` (legacy alias `deepseek-chat`), OpenAI-compatible
  chat completions, JSON mode, temperature 0, **thinking disabled** — the same
  adapter B3 (missing words) and C4 (BYOK in the client) use. It is **written**:
  `scripts/lib/llm.mjs` (`chat`/`chatJson`/`makeClient`, retry/backoff,
  `Retry-After`, fatal 401/402/403, `extractJson`, cost estimate), with
  `scripts/llm.test.mjs` covering it against a fake `fetch`. See
  [`../../notes/clue-generation.md`](../../notes/clue-generation.md) for the B3
  pass that already uses it.
- Key from `DEEPSEEK_API_KEY` (the repo already keeps `scripts/api-key.mjs`
  ignored — same pattern), never committed.
- Concurrency ~4–8 requests, exponential backoff on 429.

## Cost estimate

5 792 lines: ~96 000 clues ≈ 0.4 M input tokens, ~0.3 M output, plus request
overhead (~0.2 k tokens each → ~1.2 M). Order of **1–2 M tokens**: cents to a
couple of dollars at current DeepSeek pricing (prices move — measure on the
first 100 lines with `--limit`). Wall clock ~10–20 min at concurrency 6.
The `--threshold 20` run is ~20× cheaper.

## Files touched

- `scripts/curate-definitions.mjs` — the pass (scope selection, prompt, cache,
  validation, report, zip rewrite). Model it on `scripts/generate-clues.mjs`
  (B3, done): same shape of args (`--dry-run`/`--review`/`--write-zip`, `--limit`,
  cache in `.cache/`), same validation-and-report discipline.
- `scripts/lib/llm.mjs` — shared provider adapter (done, used by B3/BYOK).
- `client/public/{locale}.zip` — `definitions.txt` rewritten in place.
- `.cache/curation/` — git-ignored cache.
- `.agents/notes/definition-inflection.md` — record what curation may change.

No client change: the runtime already renders one block per spelled line, and
clue lists are just shorter.

## Open decisions

1. **Selection only vs rewriting.** v1 keeps clues verbatim (provable, no
   invented text). Merging two paraphrases into one better clue means *writing*,
   which needs a human pass or a second review stage — propose `--rewrite` as a
   v2 flag, with the report marking every rewritten line.
2. **Threshold**: 12 (5 792 lines, thorough) vs 20 (706 lines, cheap, fixes the
   visible piles). Start at 12 with `--limit` for a sample review.
3. **Split depth**: should a pile also be split when the extra readings are not
   in the data at all (`NE` → the letter `N` has no own line)? v1 writes only
   readings that the data already spells; unknown ones are dropped with a
   reason, and become B3 candidates.
4. **Language of the prompt**: French instructions, French clue register
   (`mots fléchés`, ≤ ~25 characters, wordplay allowed).
5. Should the pass also *rank* the kept clues (best first)? The panel shows them
   in order; the model's order is a cheap improvement.

## Done when

- Every line above the threshold has been reviewed by the model, validated, and
  either curated or reported with a reason; the report has zero validation
  failures left unexplained.
- The runtime blocks for `NE` and `NAÎTRE` show ≤ 8 distinctive clues each, and
  the `NE` pile is split into its readings.
- Re-running the pass on unchanged data makes no requests and produces
  identical bytes; `npm run test` / `npm run build` still pass.
- The changed lines are reviewable as a diff (kept / dropped / re-assigned
  counts per line, not just the totals).
