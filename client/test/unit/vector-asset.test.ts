import { describe, it, expect } from "vitest";
import { isVectorAsset } from "../../src/worker/utils/vector-asset";

const bytes = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;

describe("isVectorAsset", () => {
  it("accepts a file starting with the MFVEC magic", () => {
    expect(isVectorAsset(bytes("MFVEC\u0001"))).toBe(true);
  });

  it("rejects the index.html an SPA fallback serves for a missing file", () => {
    expect(isVectorAsset(bytes("<!DOCTYPE html><html></html>"))).toBe(false);
  });

  it("rejects an empty or truncated file", () => {
    expect(isVectorAsset(bytes(""))).toBe(false);
    expect(isVectorAsset(bytes("MFV"))).toBe(false);
  });
});
