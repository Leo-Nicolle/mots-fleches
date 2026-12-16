import { describe, it, expect } from "vitest";
import { heatBucket } from "../../src/theme/heat";

describe("heatBucket", () => {
  it("follows the legend thresholds", () => {
    expect(heatBucket(0)).toBe("none");
    expect(heatBucket(1)).toBe("low");
    expect(heatBucket(49)).toBe("low");
    expect(heatBucket(50)).toBe("mid");
    expect(heatBucket(199)).toBe("mid");
    expect(heatBucket(200)).toBe("high");
    expect(heatBucket(10_000)).toBe("high");
  });
});
