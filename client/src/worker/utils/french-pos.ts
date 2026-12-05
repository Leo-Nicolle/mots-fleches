// Loader for the Rust UPOS tagger (`nlu/`, compiled to WASM) and a thin `tag`
// shim. No wasm-bindgen: we call the raw `extern "C"` exports and manage the
// linear memory ourselves.

type NluExports = {
  memory: WebAssembly.Memory;
  nlu_alloc(len: number): number;
  nlu_dealloc(ptr: number, len: number): void;
  nlu_load(ptr: number, len: number): number;
  nlu_tag(inPtr: number, inLen: number, outPtr: number, outCap: number): number;
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();

let exports: NluExports | null = null;

async function fetchBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`fetch ${url}: ${res.status} ${res.statusText}`);
  return new Uint8Array(await res.arrayBuffer());
}

/**
 * Load the tagger model. Resolves once `tag` is usable. On failure it rejects
 * (the caller can fall back to heuristics and log a warning).
 */
export async function loadFrenchPos(wasmUrl: string, modelUrl: string): Promise<void> {
  const [wasmBytes, modelBytes] = await Promise.all([
    fetchBytes(wasmUrl),
    fetchBytes(modelUrl),
  ]);
  const { instance } = await WebAssembly.instantiate(wasmBytes, {});
  exports = instance.exports as unknown as NluExports;

  const ptr = exports.nlu_alloc(modelBytes.length);
  new Uint8Array(exports.memory.buffer, ptr, modelBytes.length).set(modelBytes);
  const code = exports.nlu_load(ptr, modelBytes.length);
  exports.nlu_dealloc(ptr, modelBytes.length);
  if (code !== 0) {
    exports = null;
    throw new Error("failed to load French POS model");
  }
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
