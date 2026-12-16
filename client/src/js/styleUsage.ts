import type { Book } from "database";

/** Default styles: the grids page prints with them. */
const LIST_STYLES = new Set(["default", "solution"]);

/**
 * Where a print style is used: by the grids page (default styles) and by
 * books. Returns the pieces to join, e.g. ["Mes grilles", "1 livre"].
 */
export function styleUsage(
  styleId: string,
  books: Book[],
  t: (key: string, named?: Record<string, unknown>, plural?: number) => string
): string {
  const n = books.filter((b) => b.style === styleId || b.solutionStyle === styleId).length;
  const parts: string[] = [];
  if (LIST_STYLES.has(styleId)) parts.push(t("styles.usedByGrids"));
  if (n) parts.push(t("styles.usedByBooks", { n }, n));
  return parts.length ? parts.join(" · ") : t("styles.unused");
}
