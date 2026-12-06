# Rust POS tagger (`nlu/`) — know-how

A UPOS tagger, written in Rust, compiled to WASM, loaded by the definition
worker to disambiguate homonyms during clue inflection. It is a from-scratch
port of spaCy's part-of-speech tagger (an **averaged perceptron**). **One crate,
one kernel, one model per language**: the code and the 71 KB `upos.wasm` are the
same for every locale; only the weights (`{locale}-upos.bin`) differ.

## What it is / is not

- Tags 17 Universal POS tags (`ADJ ADP ADV AUX CCONJ DET INTJ NOUN NUM PART PRON
  PROPN PUNCT SCONJ SYM VERB X`), which is what UD and spaCy share, so the same
  features train on any UD treebank.
- It is **not** a dependency parser — just token→UPOS, which is all the
  inflection needs. The morphology (form→lemma+features) comes from the
  **morphology map** in the JS worker; the tagger only *disambiguates*.
- Loaded only where clues are re-inflected. French and Spanish agree their
  clues, so they load one; English does not (`inflect: false`), so it loads no
  model even though its weights are built (see `locale-profile.ts`).

| locale | treebank | test accuracy | model |
|---|---|---|---|
| fr-fr | `UD_French-GSD` | **96.79 %** | `fr-upos.bin` |
| es-es | `UD_Spanish-GSD` | **95.53 %** | `es-upos.bin` |
| en-en | `UD_English-EWT` | **93.39 %** | `en-upos.bin` |

(English is lower on its own treebank by nature — EWT is web text with noisy
annotations — not because of a code difference.)

## Layout

```
nlu/
  Cargo.toml          # [lib] crate-type = ["rlib", "cdylib"]; bin "train", "tag"
  src/lib.rs          # Tagger (train/predict/finalize/to_bytes/from_bytes) + WASM exports
  src/bin/train.rs    # read CoNLL-U, train, evaluate, write model
  src/bin/tag.rs      # CLI: ./tag <model.bin> <words...> → word<TAB>upos
  data/               # UD treebanks (git-ignored)
```

Not part of the npm workspaces (plain Cargo). Ignored by turbo.

## Download the treebanks (once)

```sh
mkdir -p nlu/data && cd nlu/data
base=https://raw.githubusercontent.com/UniversalDependencies
# tagger training (GSD for fr/es, EWT for en):
curl -sLO $base/UD_French-GSD/master/fr_gsd-ud-{train,dev,test}.conllu
curl -sLO $base/UD_Spanish-GSD/master/es_gsd-ud-{train,dev,test}.conllu
curl -sLO $base/UD_English-EWT/master/en_ewt-ud-{train,dev,test}.conllu
# morphology maps (more treebanks = more attested forms, see build-morphology.mjs):
curl -sLO $base/UD_Spanish-AnCora/master/es_ancora-ud-{train,dev,test}.conllu
curl -sLO $base/UD_Spanish-PUD/master/es_pud-ud-test.conllu
curl -sLO $base/UD_English-GUM/master/en_gum-ud-{train,dev,test}.conllu
curl -sLO $base/UD_English-PUD/master/en_pud-ud-test.conllu
```

## Rebuild a model

```sh
cd nlu
cargo build --release
./target/release/train data/es_gsd-ud-train.conllu data/es_gsd-ud-test.conllu es-upos.bin 5
./target/release/train data/en_ewt-ud-train.conllu data/en_ewt-ud-test.conllu en-upos.bin 5
cp es-upos.bin en-upos.bin ../client/public/
```

`train` prints train + test token accuracy; `5` = epochs (perceptron converges
fast, 5 is plenty). Same command for French with `fr_gsd-*` and `fr-upos.bin`.

## Compile to WASM

```sh
cd nlu
cargo build --release --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/mots_nlu.wasm ../client/public/upos.wasm
```

No `wasm-bindgen` — raw `extern "C"` exports (`nlu_load`, `nlu_tag`, `nlu_alloc`,
`nlu_dealloc`) with manual linear-memory management. The JS side is
`client/src/worker/utils/pos-tagger.ts`.

`upos.wasm` (71 KB) is **committed** — it is language-agnostic, so there is
exactly one (was `fr-upos.wasm` before phase B). The 8.9 MB `{locale}-upos.bin`
models are **git-ignored** (commit 7cf8e96 stopped tracking them): rebuild with
`train`, or the tagger silently falls back to the heuristics
(`definition.ts` catches the load error).

## One model per instance (why the loader re-instantiates)

`Tagger` sits in a `OnceLock` on the WASM side, so an instance can hold exactly
one model: a second `nlu_load` is silently ignored. The loader therefore compiles
the kernel **once per URL** and instantiates a **fresh instance per model**, which
is also what frees the previous locale's 8.9 MB on a locale switch.

## Gotchas learned (do not regress)

1. **Averaged-perceptron final weight is `w_sum / t`, not `w - w_sum / t`.**
   The lazy timestamp form is subtle; a wrong sign silently caps accuracy ~43%.
   The `debug` bin test (trivial corpus) catches it: both raw and averaged
   predictions must agree.
2. **`t` increments every example**, not only on mistakes — otherwise the
   average is over the wrong denominator.
3. **Tag lowercased tokens.** The dictionary stores clues in ALL-CAPS; feeding
   caps makes every word match the `shape=cap` feature → all tagged `PROPN`.
   `definition-search.ts` lowercases before calling `tag`.
4. **`from_bytes` must reconstruct a `finalized` model** (no training state),
   or prediction silently uses empty accumulators.

## Model size

`N_HASH = 1 << 17` buckets × 17 tags × f32 = **8.9 MB** per language, 71 KB
kernel. Could be shrunk (f16 weights, sparse/prune, smaller hash) if load time or
size ever matters; correctness first for now.
