import { describe, it, expect } from "vitest";
import { cellName } from "../../src/js/slots";

describe("cellName", () => {
  it("uses a column letter and a 0-based row", () => {
    expect(cellName({ x: 0, y: 0 })).toBe("A0");
    expect(cellName({ x: 6, y: 0 })).toBe("G0");
    expect(cellName({ x: 3, y: 5 })).toBe("D5");
    expect(cellName({ x: 26, y: 1 })).toBe("AA1");
  });
});
