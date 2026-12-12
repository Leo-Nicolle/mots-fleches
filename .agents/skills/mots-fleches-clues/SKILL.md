---
name: mots-fleches-clues
description: Write, learn or regenerate the French mot-fléchés clue lists this repo ships (client/public/{locale}.zip). Use when the user wants to fill words that have no definition, make the existing clues shorter or more playful, change the register, or fix clue quality — and when a new locale dictionary needs clues at all.
---

# Writing clues for this dictionary

The clue data is `client/public/{locale}.zip` → `definitions.txt`
(`WORD,"clue1","clue2"`), read at runtime by
`client/src/worker/utils/definition-search.ts`. Two passes write it:
`scripts/build-clues.mjs` (extract from a licensed corpus) and
`scripts/generate-clues.mjs` (generate the residue with DeepSeek). The long-form
knowledge, numbers and decisions live in `.agents/notes/clue-generation.md` and
`.agents/notes/clue-sources.md`; read those before changing behaviour.

## 1. Learn the register from the data — do not describe it by hand

The dictionary is 851 990 clues by real lexicographers, and it is measurable.
A hand-written prompt drifts from it (it writes « MOMENT ENTRE MIDI ET LE SOIR »
where the data says « PARTIE DU JOUR »). So:

```sh
node scripts/learn-clue-style.mjs                    # deterministic profile, no API key
node scripts/learn-clue-style.mjs --refine           # + one model reading of the sample
node scripts/learn-clue-style.mjs --dry-run          # print the sample, write nothing
```

It samples words that carry several clues (variation over one meaning), measures
lengths/shapes/openings/punctuation on the whole file, and writes
`scripts/assets/clue-style.{locale}.md` (~3 KB, injected into every request) plus
a `*.sample.json` sidecar for audit. The measured half is deterministic; the
model's reading goes **under** the numbers, never instead of them. Re-run it when
the corpus changes; never hand-edit the file.

What the fr-fr data actually says, and why it matters:

| | |
|---|---|
| median / p90 clue length | 19 / 32 characters |
| one-word clues (dry synonyms: `HAI`, `VOMI`, `SAPIN`) | 15 % |
| `!` / `?` | **0 % / 0 %** |
| wit arrives through | double meaning: `ABHORRE` → « PRIS EN GRIPPE », `BISCUITERIE` → « FABRIQUE DE BOUDOIRS » |

## 2. Generate

```sh
node scripts/generate-clues.mjs --dry-run                        # scope + cost, no key
node scripts/generate-clues.mjs --style corpus --redo --limit 50 --dry-run
node scripts/generate-clues.mjs --style corpus --redo --limit 5000 --write-zip
```

- `--style flat` (one definition), `playful` (definition + pun, temperature 1.0),
  **`corpus`** (the learned profile — the default choice where the shipped clues
  *are* crossword clues, i.e. fr-fr).
- **Ordering**: `--freq auto` uses `./cc.fr.300.vec.gz` for French and falls back
  to the zip's own `freq.bin` knowability grades (`--freq zip`) for every other
  locale. Without that, `--limit` samples alphabetical order — for es-es that is
  `AA`, `AAA`, `AAL`… and the words a player meets never get asked.
- **Scope filters** (both on by default): keys that are not words (`FOR30`,
  `SORRY2004`, `J3`, `KSS!`, the `_` fragments — `dico.txt` artifacts the
  knowability asset may grade *high*) are never generated, and neither are the
  words the app never places (`client/src/worker/utils/offensive-words.ts`,
  reused as-is). `--include-offensive` restores them. Both counts are printed
  and reported.
- `--redo` re-asks words **this generator wrote** and *replaces* their lines; the
  merge is append-only otherwise, so a style change without `--redo` is a no-op.
  Repeating `--limit N` walks the frequency-ordered head in chunks; `--force`
  re-asks the same ones (e.g. a new temperature).
- Cost and wall clock: `--dry-run` prints both. Order of magnitude: 6 236
  requests ≈ $3 for the whole fr-fr residue at `deepseek-flash`; the 5 000 most
  frequent words ≈ $0.17. `--limit` before a full run, always.
- Every request runs with thinking **off** and JSON mode on
  (`scripts/lib/llm.mjs`). Never raise `--concurrency` past what the account
  tolerates: `429` is retried with backoff, a spent balance aborts fatally.

## 3. Two providers, one comparison

Both providers speak OpenAI chat completions, so one adapter covers them
(`scripts/lib/llm.mjs` → `PROVIDERS`): `deepseek` (`DEEPSEEK_API_KEY`,
`deepseek-flash`) and `openai` (`OPENAI_API_KEY`, `gpt-4o-mini` — $0.15/1M in,
$0.075 cached, $0.60 out). Only two things differ: the base URL (OpenAI needs
`/v1`) and the provider-specific flags — DeepSeek's `thinking: {type}` is not
sent to OpenAI, which would reject it.

Each provider writes into its own namespace
(`{locale}.{style}.{provider}.jsonl` in the cache, `{locale}.{style}.{provider}/`
for artifacts; `deepseek` keeps the historical names), so nothing is overwritten.

To compare them on the same words:

```sh
node scripts/compare-clue-providers.mjs --limit 200 --style corpus --dry-run
DEEPSEEK_API_KEY=… OPENAI_API_KEY=… node scripts/compare-clue-providers.mjs --limit 200
```

It writes the shared word list once (`compare/{stamp}/words.txt`, the most
frequent generated words by default), **re-asks both sides those very words**
(`--force` is the default of a comparison — a side answering from an older cache
would make the sample asymmetric; `--reuse` keeps the old answers and asks only
what is missing), runs both providers with every other choice identical (style,
learned profile, temperature, length window, batch), and writes
`compare/{locale}-{style}-{a}-vs-{b}.md`: totals per side (length, one-word share,
rejections, tokens, cost, wall clock) plus a **per-word table** with both clue
lists — the part a human can actually judge. `--force` re-asks words a side
already cached; `--words "A,B"` compares a hand-picked list; per-side overrides
are `--{id}-model`, `--{id}-base-url`, `--{id}-key`.

## 4. A full regeneration, both providers, then one deduplicated file

The batch is resumable: the cache grows per provider, and `--redo` skips words a
side already has, so a kill just means "run it again to continue".

```sh
# 1. DeepSeek over every word the generator owns (~124.7k, ≈$2.3, ~30 min at 12)
DEEPSEEK_API_KEY=… node scripts/generate-clues.mjs --style corpus --redo --concurrency 12

# 2. the same words through OpenAI (~$2.7)
OPENAI_API_KEY=… node scripts/generate-clues.mjs --provider openai --style corpus --redo --concurrency 12

# 3. merge the two lists, dedupe, and REPLACE the earlier lines (no requests)
node scripts/merge-clue-providers.mjs --dry-run
node scripts/merge-clue-providers.mjs --write-zip
```

The merge keeps the winner's clues first (`--from deepseek,openai`), folds exact
duplicates, drops near duplicates (`--near-dup 0.8`, `off` to disable), caps at
`--max-clues 3`, and replaces only the keys it merged — a word no provider could
solve keeps its old line, and source lines are never touched. `--dry-run` prints
what it would do; `--write-zip` keeps a `.bak`.

## 5. Trust nothing the model writes

`validateClue` is the only judge, and its rules came from real failures:

- length window (default 40, 45-48 for playful/long words) — **take the ceiling
  from the data** (p90 32, p95 38), never from taste;
- no `"` or newline (they break `WORD,"clue"`), no final full stop;
- the answer, or the answer with an inflectional ending, must not appear in the
  clue (`ABALOURDI` for ABALOURDIR) — but **a base word is a definition, not a
  leak**: `GRAINETTE` → « PETITE GRAINE », `CHRISTOLOGIQUE` → « RELATIF AU CHRIST »
  are how French defines derived words. That rule is ratio-based (≥ 80 % of the
  letters) for a reason: the first full run rejected 3 522 good clues by getting
  it wrong, and 92 of its 121 failures were that mistake;
- rejected clues are counted by reason in `report.md`; a word with nothing left
  is retried (`--attempts`) and then **reported**, not papered over
  (`--placeholder` is opt-in filler, never cached).

## 6. Keep it cheap and reversible

- The cache (`.cache/llm-clues/{locale}[.{style}].jsonl`, git-ignored) makes a
  re-run free and a crash resumable; `parseCache` re-validates what it reads, so
  a stricter rule drops bad entries instead of shipping them.
- A previous `report.json` is a **cache of rejects**: `recoverRejected` re-admits
  whatever the current rules accept, with zero requests. Never regenerate a word
  before checking whether the old answer was merely mis-judged.
- `--write-zip` keeps `<zip>.bak` and appends/replaces lines only; the source
  lines stay byte-identical.
- Accents: the generated text inherits the input's spelling, and ~10 % of clues
  for accent-less `dico.txt` entries come back unaccented. Phase A's picker
  (`reaccentText` + the FastText corpus in `build-definitions.mjs`) fixes 25 894
  clues and 1 342 keys for free — use it rather than regenerating.

## 7. Check before declaring done

```sh
node --test scripts/*.test.mjs           # the 112 scripts tests (pure, no network)
cd client && npx vitest run test/unit/definitions-locale.test.ts test/unit/definitions-locales.test.ts
unzip -t client/public/fr-fr.zip && node scripts/generate-clues.mjs --dry-run
```

The `--dry-run` residue count is the coverage number: 0 (or the list of known
artifacts) means covered. `client/public/{locale}.zip` is git-ignored, so the
byte-level check belongs to the test suite, not to `git diff`.
