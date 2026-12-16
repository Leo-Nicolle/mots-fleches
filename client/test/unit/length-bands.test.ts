import { describe, it, expect } from "vitest";
import { lengthBands, bandIndex, bandMinimums } from "../../src/worker/utils/length-bands";

describe("lengthBands", () => {
  it("goes longest first, without gaps or overlaps from 3 letters up", () => {
    for (const [rows, cols] of [[9, 9], [13, 10], [13, 13], [15, 11], [13, 20]]) {
      const bands = lengthBands(rows, cols);
      expect(bands.map((b) => b.key)).toEqual(["long", "medium", "short"]);
      expect(bands[2].min).toBe(3);
      expect(bands[0].max).toBe(Math.max(rows, cols) - 1);
      expect(bands[0].min).toBe(bands[1].max + 1);
      expect(bands[1].min).toBe(bands[2].max + 1);
      for (const b of bands) expect(b.max).toBeGreaterThanOrEqual(b.min);
    }
  });

  it("starts the long band at 8 letters on usual grids, lower on small ones", () => {
    expect(lengthBands(13, 10)[0].min).toBe(8);
    expect(lengthBands(9, 9)[0].min).toBe(6);
  });

  it("places a word in its band", () => {
    const bands = lengthBands(13, 13);
    expect(bandIndex(bands, "FLIBUSTIER")).toBe(0);
    expect(bandIndex(bands, "PIRATE")).toBe(1);
    expect(bandIndex(bands, "RHUM")).toBe(2);
    expect(bandIndex(bands, "ON")).toBe(-1);
  });
});

describe("bandMinimums", () => {
  it("asks for 4 long words on big grids, 2 elsewhere", () => {
    expect(bandMinimums(lengthBands(20, 13), 20, 13)).toEqual([4, 2, 2]);
    expect(bandMinimums(lengthBands(13, 13), 13, 13)).toEqual([2, 2, 2]);
    expect(bandMinimums(lengthBands(10, 10), 10, 10)).toEqual([2, 2, 2]);
  });
});
