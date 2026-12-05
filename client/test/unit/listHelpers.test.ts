import { describe, expect, test } from "vitest";
import { relativeDay } from "../../src/js/relativeDate";
import { styleUsage } from "../../src/js/styleUsage";

const words = { today: "aujourd’hui", yesterday: "hier" };
const now = new Date(2026, 11, 5, 10, 0);

describe("relativeDay", () => {
  test("today and yesterday use words, across midnight", () => {
    expect(relativeDay(new Date(2026, 11, 5, 0, 1).getTime(), "fr-fr", words, now)).toBe("aujourd’hui");
    expect(relativeDay(new Date(2026, 11, 4, 23, 59).getTime(), "fr-fr", words, now)).toBe("hier");
  });
  test("older dates show day and month, the year only when it differs", () => {
    expect(relativeDay(new Date(2026, 7, 28).getTime(), "fr-fr", words, now)).toBe("28 août");
    expect(relativeDay(new Date(2025, 7, 28).getTime(), "fr-fr", words, now)).toBe("28 août 2025");
  });
});

describe("styleUsage", () => {
  const t = (key: string, named?: Record<string, unknown>) =>
    key === "styles.usedByBooks" ? `${named?.n} livres` : key;
  const books = [
    { style: "default", solutionStyle: "solution" },
    { style: "s2", solutionStyle: "solution" },
  ] as any;
  test("default styles are used by the grids page and books", () => {
    expect(styleUsage("default", books, t)).toBe("styles.usedByGrids · 1 livres");
    expect(styleUsage("solution", books, t)).toBe("styles.usedByGrids · 2 livres");
  });
  test("other styles count books only", () => {
    expect(styleUsage("s2", books, t)).toBe("1 livres");
    expect(styleUsage("s3", books, t)).toBe("styles.unused");
  });
});
