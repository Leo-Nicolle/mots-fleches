import { describe, expect, it } from "vitest";
import { assetUrl } from "../../src/worker/utils/asset-url";

describe("assetUrl", () => {
  it("adds the content hash of a known file", () => {
    expect(assetUrl("/es-es.zip", { "/es-es.zip": "abc123" })).toBe("/es-es.zip?v=abc123");
  });

  it("leaves a file without a hash alone", () => {
    expect(assetUrl("/zz-zz.zip", { "/es-es.zip": "abc123" })).toBe("/zz-zz.zip");
    expect(assetUrl("/es-es.zip")).toBe("/es-es.zip");
  });
});
