import { Direction, Grid, Vec } from "grid";
import { dico } from "./dico";
import { byKnowability } from "./frequency";

/**
 * The words that fit a slot, ordered "most likely known first" (then A → Z).
 *
 * The solver ranks *placements* by how many options they leave open; a person
 * reading a suggestion list wants the opposite bias: the words they have heard
 * of. That order is what the UI's `frequent` ordering shows as-is, and the
 * `alpha` / `inverse-alpha` / `random` orderings re-sort it.
 *
 * Without a `freq.bin` asset every grade is `undefined`, all words compare equal
 * and the stable sort leaves the dictionary order untouched — exactly the old
 * behaviour.
 */
export function getWordsSimple({
  grid,
  coords,
  dir
}: {
  grid: Grid;
  coords: Vec;
  dir: Direction;
}) {
  const { length, cells } = grid.getBounds(coords, dir);
  if (cells.length < 2) return [];
  let str = "";
  for (let i = 0; i < length; i++) {
    const current = cells[i];
    const letter = grid.cells[current.y][current.x].text;
    str += letter.length ? letter.toLowerCase() : "*";
  }
  // TODO: test this wildcard search
  const indexes = dico.queryBinary(str.toUpperCase());
  if (!dico.grades) return indexes.map((index) => dico.words[dico.sorted[index]]);
  // A slot can hold ~20k candidate words (`******`), so read the grade by index
  // instead of folding and hashing each word again.
  return indexes
    .map((index) => {
      const dicoIndex = dico.sorted[index];
      return { word: dico.words[dicoIndex], zipf: dico.zipfAt(dicoIndex) };
    })
    .sort(byKnowability)
    .map(({ word }) => word);
}
