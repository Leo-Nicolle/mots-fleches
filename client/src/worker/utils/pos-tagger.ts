// Loader for the Rust UPOS tagger (`nlu/`, compiled to WASM) and a thin `tag`
// shim. No wasm-bindgen: we call the raw `extern "C"` exports and manage the
// linear memory ourselves.
//
// One kernel, one model per language: the WASM module is language-agnostic (the
// same averaged-perceptron code tags Spanish, English and French), so
// `/upos.wasm` is fetched and compiled once and each locale only brings its own
// `*-upos.bin` weights. See `.agents/notes/rust-pos-tagger.md`.

import { assetUrl } from "./asset-url";

type NluExports = {
  memory: WebAssembly.Memory;
  nlu_alloc(len: number): number;
  nlu_dealloc(ptr: number, len: number): void;
  nlu_load(ptr: number, len: number): number;
  nlu_tag(inPtr: number, inLen: number, outPtr: number, outCap: number): number;
};

/** Where a locale's tagger lives (`LocaleProfile.tagger`). */
export type PosModel = { wasm: string; model: string };

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Compiled kernels, by URL; a page needs one. */
const kernels = new Map<string, Promise<WebAssembly.Module>>();
/** The active instance: one locale at a time, replaced on a locale change. */
let exports: NluExports | null = null;
/** The model URL currently loaded into `exports`. */
let loadedModel: string | null = null;
/** Id of the most recent `loadPos` call, so a slow load cannot win a race. */
let requestId = 0;

async function fetchBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(assetUrl(url));
  if (!res.ok) throw new Error(`fetch ${url}: ${res.status} ${res.statusText}`);
  return new Uint8Array(await res.arrayBuffer());
}

function kernelFor(wasmUrl: string): Promise<WebAssembly.Module> {
  let kernel = kernels.get(wasmUrl);
  if (!kernel) {
    kernel = fetchBytes(wasmUrl).then((bytes) => WebAssembly.compile(bytes));
    kernels.set(wasmUrl, kernel);
    // A failed fetch must not be remembered as the kernel.
    kernel.catch(() => kernels.delete(wasmUrl));
  }
  return kernel;
}

/**
 * Load `model` (e.g. `/es-upos.bin`) into a fresh instance of the tagger.
 *
 * A new instance per model, not a reload on the same one: the Rust side keeps
 * the loaded model in a `OnceLock`, so an instance can never replace it (the
 * `nlu_load` of a second language would silently be ignored). Dropping the
 * previous instance is also what frees the old model's 8.9 MB.
 *
 * Resolves once `tagTokens` is usable. On failure it rejects, and the caller
 * falls back to the heuristics and logs a warning.
 */
export async function loadPos(model: PosModel): Promise<void> {
  if (loadedModel === model.model && exports) return;
  const mine = ++requestId;
  const [kernel, modelBytes] = await Promise.all([
    kernelFor(model.wasm),
    fetchBytes(model.model),
  ]);
  const { exports: raw } = await WebAssembly.instantiate(kernel, {});
  const e = raw as unknown as NluExports;
  const ptr = e.nlu_alloc(modelBytes.length);
  new Uint8Array(e.memory.buffer, ptr, modelBytes.length).set(modelBytes);
  const code = e.nlu_load(ptr, modelBytes.length);
  e.nlu_dealloc(ptr, modelBytes.length);
  if (code !== 0) throw new Error(`failed to load POS model ${model.model}`);
  // A locale switch may have started a newer load while this one was awaiting
  // its bytes: keep the newest, drop this instance rather than overwrite it.
  if (mine !== requestId) return;
  exports = e;
  loadedModel = model.model;
}

/** UPOS-tag a list of tokens; returns one tag per token ("X" if unloaded). */
export function tagTokens(tokens: string[]): string[] {
  if (!exports) return tokens.map(() => "X");
  const e = exports;
  const input = tokens.join("\0");
  const inBytes = encoder.encode(input);
  const outCap = tokens.length * 8 + 1;
  const inPtr = e.nlu_alloc(inBytes.length);
  const outPtr = e.nlu_alloc(outCap);
  new Uint8Array(e.memory.buffer, inPtr, inBytes.length).set(inBytes);
  const n = e.nlu_tag(inPtr, inBytes.length, outPtr, outCap);
  const out = decoder.decode(new Uint8Array(e.memory.buffer, outPtr, n)).split("\0");
  e.nlu_dealloc(inPtr, inBytes.length);
  e.nlu_dealloc(outPtr, outCap);
  return out;
}

/** Drop the active model (the next `tagTokens` answers "X" for every token). */
export function releasePos(): void {
  exports = null;
  loadedModel = null;
}
