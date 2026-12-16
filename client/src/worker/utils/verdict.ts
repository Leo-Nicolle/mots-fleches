import type {
  Edit,
  FillReason,
  GridShape,
  SplitRootVerdict,
  UnblockSolution,
} from "auto-fill";

/**
 * French copy for the dev-only deep tier panel (`components/dev/DeepPanel.vue`),
 * kept as pure functions so the verdict → message mapping can be unit-tested
 * without a DOM.
 *
 * The rule these functions exist to enforce: a **proven** verdict may say "no
 * fill exists", an **inconclusive** one may not — not in its title, not in its
 * details. `solver-completeness.md` risk "Proof honesty": a `budget` cut is a
 * "don't know", never an "unsolvable".
 *
 * Dev tooling, so the copy is plain strings rather than i18n keys on purpose.
 */

export interface VerdictSummary {
  title: string;
  details: string[];
  /** A fill was found: offer "Appliquer le remplissage". */
  hasFill: boolean;
  /** The grid is proven unfillable (the ONLY case allowed to claim it). */
  provenUnfillable: boolean;
}

/** How strong a "no fill" claim is (mirrors `SplitRootVerdict.proof`). */
function proofLabel(proof: SplitRootVerdict["proof"]): string {
  if (proof === "absolute") {
    return "preuve complète : aucune limite de candidats atteinte";
  }
  if (proof === "relative") {
    return "preuve relative : aucun remplissage jusqu'aux limites de candidats de chaque recherche";
  }
  return "portée de la preuve non qualifiée";
}

/** Human label for the aggregate reason. */
function reasonLabel(reason: FillReason | null): string {
  switch (reason) {
    case "budget":
      return "budget/interrompu (temps ou nœuds épuisés)";
    case "exhausted":
      return "exploration complète";
    case "dead-end":
      return "impasse à la racine d'une sous-recherche";
    default:
      return "sans motif (plan incomplet)";
  }
}

/**
 * Turn a split-root verdict into what the panel shows.
 *
 * - solved → "Un remplissage existe" + the winning root word and the fill size;
 * - unsolved + proven → "Aucun remplissage n'existe" + the proof scope;
 * - unsolved + not proven → "Non prouvé — résultat inconclusif", and nothing
 *   in the copy may suggest the grid is unfillable.
 */
export function describeVerdict(verdict: SplitRootVerdict): VerdictSummary {
  if (verdict.status === "solved") {
    const details: string[] = [];
    if (verdict.winningWord) details.push(`mot racine retenu : ${verdict.winningWord}`);
    details.push(`${verdict.placements.length} mot(s) dans le remplissage`);
    details.push(`${verdict.nodes} nœuds explorés`);
    return { title: "Un remplissage existe", details, hasFill: true, provenUnfillable: false };
  }
  const details = [
    `${verdict.jobs.length} tâche(s) de recherche`,
    `${verdict.nodes} nœuds explorés`,
    `motif : ${reasonLabel(verdict.reason)}`,
  ];
  if (verdict.proven) {
    return {
      title: "Aucun remplissage n'existe",
      details: [proofLabel(verdict.proof), ...details],
      hasFill: false,
      provenUnfillable: true,
    };
  }
  return {
    title: "Non prouvé — résultat inconclusif",
    details: [
      "Aucune conclusion — ne rien en déduire sur la faisabilité de la grille.",
      ...details,
    ],
    hasFill: false,
    provenUnfillable: false,
  };
}

/** One primitive grid edit, in French. */
export function describeEdit(edit: Edit): string {
  switch (edit.type) {
    case "clear-slot":
      return `Vider le mot #${edit.slotId} (${edit.cells.length} case(s))`;
    case "set-definition":
      return `Cellule noire en (${edit.cell.x},${edit.cell.y})`;
    case "clear-definition":
      return `Cellule lettre en (${edit.cell.x},${edit.cell.y})`;
    case "move-definition":
      return `Cellule noire (${edit.from.x},${edit.from.y}) → (${edit.to.x},${edit.to.y})`;
  }
}

export interface SolutionSummary {
  title: string;
  details: string[];
  /**
   * Set when the edit leaves a one-letter word in the grid: a muted warning,
   * never an error — such a solution is valid, it only ranks below one that
   * keeps the grid clean (see {@link describeShape}).
   */
  warning?: string;
}

/**
 * The structural cost of a grid, in one compact French line:
 * `mots d'une lettre : 0 · cases noires : 12 · mots courts : 2/6`.
 *
 * These are the ranking terms the library already sorts by, so showing them
 * explains the order of the list instead of contradicting it. `oneLetterWords`
 * excludes the inherent first-row / first-column ones (library contract), so a
 * `0` really means "this edit isolates no square".
 */
export function describeShape(shape: GridShape): string {
  return (
    `mots d'une lettre : ${shape.oneLetterWords}` +
    ` · cases noires : ${shape.definitions}` +
    ` · mots courts : ${shape.shortWords}/${shape.slots}`
  );
}

/** The muted warning a one-letter word earns, or `undefined` when clean. */
export function shapeWarning(shape: GridShape): string | undefined {
  if (shape.oneLetterWords <= 0) return undefined;
  return `crée ${shape.oneLetterWords} mot(s) d'une lettre`;
}

/**
 * One verified unblocking solution, in French.
 *
 * The list is rendered in the order `exploreUnblocks` returns, which is already
 * the library's ranking (fewest one-letter words, then densest grid, then
 * fewest short words, then smallest edit, then theme quality), so solution 1 is
 * the best compromise — the per-row {@link SolutionSummary.warning} exists to
 * explain why a later row is later, not to re-rank anything here.
 */
export function describeSolution(
  solution: UnblockSolution,
  index: number
): SolutionSummary {
  return {
    title: `Solution ${index + 1}`,
    details: [
      ...solution.edits.map(describeEdit),
      `origine : ${
        solution.provenance === "search"
          ? "témoin de la recherche profonde"
          : "diagnostic AC-3"
      }`,
      describeShape(solution.shape),
      `${solution.placements.length} mot(s) vérifié(s)`,
      `${solution.removedBlocks.length} case(s) bloquante(s) levée(s)`,
      `qualité : ${solution.quality.toFixed(2)}`,
    ],
    warning: shapeWarning(solution.shape),
  };
}

/**
 * Headline for an empty exploration result. `[]` means "no verified unblock
 * found" — it is **not** a proof that the grid cannot be unblocked, and the
 * copy says so.
 */
export const NO_UNBLOCK: SolutionSummary = {
  title: "Aucun déblocage vérifié trouvé",
  details: ["Ce n'est pas une preuve d'impossibilité — la recherche a été plafonnée."],
};

/** True when a rejection is a cancellation rather than a failure. */
export function isCancellation(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /cancel/i.test(message);
}
