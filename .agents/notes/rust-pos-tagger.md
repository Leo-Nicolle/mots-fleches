# Rust POS tagger (`nlu/`) — know-how

A French UPOS tagger, written in Rust, compiled to WASM, loaded by the
definition worker to disambiguate homonyms during clue inflection. It is a
from-scratch port of spaCy's part-of-speech tagger (an **averaged perceptron**).

## What it is / is not

- Tags 17 Universal POS tags (`ADJ ADP ADV AUX CCONJ DET INTJ NOUN NUM PART PRON
  PROPN PUNCT SCONJ SYM VERB X`).
- It is **not** a dependency parser — just token→UPOS, which is all the
  inflection needs. The morphology (form→lemma+features) still comes from
  Morphalou in the JS worker; the tagger only *disambiguates*.
- Trained on `UD_French-GSD` (Universal Dependencies). Test accuracy **96.79%**.

## Layout

```
nlu/
  Cargo.toml          # [lib] crate-type = ["rlib", "cdylib"]; bin "train", "tag"
  src/lib.rs          # Tagger (train/predict/finalize/to_bytes/from_bytes) + WASM exports
  src/bin/train.rs    # read CoNLL-U, train, evaluate, write model
  src/bin/tag.rs      # CLI: ./tag <model.bin> <words...> → word<TAB>upos
```

Not part of the npm workspaces (plain Cargo). Ignored by turbo.

## Rebuild the model (after changing features/data)

```sh
cd nlu
cargo build --release
# download UD French (once):
#   https://github.com/UniversalDependencies/UD_French-GSD/raw/master/fr_gsd-ud-{train,dev,test}.conllu
./target/release/train fr_gsd-ud-train.conllu fr_gsd-ud-test.conllu fr-upos.bin 5
```

`train` prints train + test token accuracy; `5` = epochs (perceptron converges
fast, 5 is plenty).

## Compile to WASM

```sh
cd nlu
cargo build --release --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/mots_nlu.wasm ../client/public/fr-upos.wasm
cp fr-upos.bin ../client/public/fr-upos.bin
```

No `wasm-bindgen` — raw `extern "C"` exports (`nlu_load`, `nlu_tag`, `nlu_alloc`,
`nlu_dealloc`) with manual linear-memory management. The JS side is
`client/src/worker/utils/french-pos.ts`.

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

`N_HASH = 1 << 17` buckets × 17 tags × f32 = **8.9 MB** (`fr-upos.bin`), 71 KB
wasm. Could be shrunk (f16 weights, sparse/prune, smaller hash) if load time or
size ever matters; correctness first for now.
