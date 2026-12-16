/**
 * The WASM side of phase B: one kernel, one model per locale.
 *
 * Nothing else exercises `pos-tagger.ts` — the browser worker is its only other
 * caller — and the design hinges on a detail of the Rust side: the model lives in
 * a `OnceLock`, so an instance can never swap languages. The loader therefore
 * instantiates a fresh instance per model, and this file is what proves the second
 * language actually takes effect.
 *
 * The models are git-ignored (`nlu/` rebuilds them, see
 * `.agents/notes/rust-pos-tagger.md`), so the suite skips when they are absent.
 * The tags asserted here are the models' own output, not an ideal analysis: a
 * 93–96 % tagger read out of context does mis-tag (`duerme` alone comes back ADJ).
 */
import { describe, it, expect, afterAll, beforeAll } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { loadPos, releasePos, tagTokens } from "../../src/worker/utils/pos-tagger";

const publicDir = path.resolve(__dirname, "../../public");
const esModel = path.join(publicDir, "es-upos.bin");
const enModel = path.join(publicDir, "en-upos.bin");
const kernel = path.join(publicDir, "upos.wasm");
const available = existsSync(kernel) && existsSync(esModel) && existsSync(enModel);

/** Serve `/x-upos.bin` out of `client/public`, the way the worker fetches it. */
function serveFromDisk() {
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const file = path.join(publicDir, String(input).replace(/^\//, ""));
    if (!existsSync(file)) {
      return { ok: false, status: 404, statusText: "Not Found" };
    }
    const bytes = readFileSync(file);
    return {
      ok: true,
      status: 200,
      statusText: "OK",
      arrayBuffer: async () =>
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    };
  }) as unknown as typeof globalThis.fetch;
  return () => {
    globalThis.fetch = original;
  };
}

describe.skipIf(!available)("the shipped POS models", () => {
  let restore: () => void;

  beforeAll(() => {
    restore = serveFromDisk();
  }, 120_000);

  afterAll(() => {
    releasePos();
    restore?.();
  });

  it("tags Spanish through the kernel", async () => {
    await loadPos({ wasm: "/upos.wasm", model: "/es-upos.bin" });
    expect(tagTokens(["las", "casas", "son", "grandes"])).toEqual([
      "DET",
      "NOUN",
      "AUX",
      "ADJ",
    ]);
    // a gerund is a verb, which is what keeps the resolver from agreeing it
    expect(tagTokens(["hablando"])).toEqual(["VERB"]);
  }, 120_000);

  it("switches to another language on the same kernel", async () => {
    // `son`/`grandes` are AUX/ADJ to the Spanish model and NOUN to the English
    // one: if the loader reused its instance, the Rust `OnceLock` would keep the
    // Spanish weights and these would stay AUX/ADJ.
    await loadPos({ wasm: "/upos.wasm", model: "/en-upos.bin" });
    expect(tagTokens(["the", "cat"])).toEqual(["DET", "NOUN"]);
    expect(tagTokens(["son"])).toEqual(["NOUN"]);
    expect(tagTokens(["grandes"])).toEqual(["NOUN"]);
    // …and back again
    await loadPos({ wasm: "/upos.wasm", model: "/es-upos.bin" });
    expect(tagTokens(["son"])).toEqual(["AUX"]);
  }, 120_000);

  it("does not re-instantiate for the same model", async () => {
    await loadPos({ wasm: "/upos.wasm", model: "/es-upos.bin" });
    const before = tagTokens(["casas"]);
    await loadPos({ wasm: "/upos.wasm", model: "/es-upos.bin" });
    expect(tagTokens(["casas"])).toEqual(before);
  }, 120_000);

  it("answers X for every token once released", () => {
    releasePos();
    expect(tagTokens(["casas", "son"])).toEqual(["X", "X"]);
  });

  it("rejects a model that is not there", async () => {
    await expect(loadPos({ wasm: "/upos.wasm", model: "/zz-upos.bin" })).rejects.toThrow(
      /zz-upos\.bin/
    );
  }, 60_000);
});
