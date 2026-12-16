import { describe, it, expect } from "vitest";
import type { GridShape, SplitRootVerdict, UnblockSolution } from "auto-fill";
import {
  describeEdit,
  describeShape,
  describeSolution,
  shapeWarning,
  describeVerdict,
  isCancellation,
  NO_UNBLOCK,
} from "../../src/worker/utils/verdict";

/**
 * The dev panel's copy is a UI claim about the solver, so it carries the plan's
 * proof-honesty rule (`solver-completeness.md` risk "Proof honesty"): only a
 * *proven* verdict may say the grid cannot be filled, and a `budget` cut must
 * never leak into that wording.
 */

const CLEAN: GridShape = {
  oneLetterWords: 0,
  definitions: 12,
  shortWords: 2,
  slots: 6,
  letters: 41,
};

function unblock(overrides: Partial<UnblockSolution> = {}): UnblockSolution {
  return {
    edits: [{ type: "set-definition", cell: { x: 2, y: 1 } }],
    placements: [],
    quality: 0,
    removedBlocks: [],
    shape: CLEAN,
    proof: "solved",
    provenance: "search",
    ...overrides,
  };
}

function verdict(overrides: Partial<SplitRootVerdict> = {}): SplitRootVerdict {
  return {
    status: "unsolved",
    placements: [],
    proven: false,
    reason: "budget",
    proof: null,
    nodes: 0,
    jobs: [],
    ...overrides,
  };
}

const WORDS = ["Aucun remplissage", "infaisable"];

function mentionsImpossibility(summary: { title: string; details: string[] }) {
  const text = [summary.title, ...summary.details].join(" ");
  return WORDS.some((w) => text.toLowerCase().includes(w.toLowerCase()));
}

describe("describeVerdict", () => {
  it("offers the fill when one exists", () => {
    const summary = describeVerdict(
      verdict({
        status: "solved",
        reason: null,
        placements: [
          { slotId: 0, word: "CAT", direction: "horizontal", cells: [{ x: 0, y: 0 }] },
        ],
        winningWord: "CAT",
        winningJobIndex: 0,
        nodes: 12,
      })
    );
    expect(summary.title).toBe("Un remplissage existe");
    expect(summary.hasFill).toBe(true);
    expect(summary.provenUnfillable).toBe(false);
    expect(summary.details.join(" ")).toContain("CAT");
    expect(summary.details.join(" ")).toContain("1 mot");
  });

  it("claims impossibility only for a proven verdict, and names the proof scope", () => {
    const absolute = describeVerdict(
      verdict({ proven: true, reason: "exhausted", proof: "absolute", nodes: 900 })
    );
    expect(absolute.title).toBe("Aucun remplissage n'existe");
    expect(absolute.provenUnfillable).toBe(true);
    expect(absolute.hasFill).toBe(false);
    expect(absolute.details.join(" ")).toContain("preuve complète");
    expect(absolute.details.join(" ")).toContain("900 nœuds");

    const relative = describeVerdict(
      verdict({ proven: false, reason: "exhausted", proof: "relative" })
    );
    // A relative proof is not a proof: same inconclusive headline as a cut.
    expect(relative.provenUnfillable).toBe(false);
    expect(relative.title).toBe("Non prouvé — résultat inconclusif");
    expect(relative.details.join(" ")).toContain("faisabilité");
  });

  it("never lets an inconclusive budget cut imply the grid is unfillable", () => {
    const summary = describeVerdict(verdict({ proven: false, reason: "budget", nodes: 20_000 }));
    expect(summary.title).toBe("Non prouvé — résultat inconclusif");
    expect(summary.provenUnfillable).toBe(false);
    expect(summary.hasFill).toBe(false);
    expect(mentionsImpossibility(summary)).toBe(false);
    expect(summary.details.join(" ")).toContain("budget/interrompu");
    expect(summary.details.join(" ")).toContain("20000 nœuds");
  });

  it("keeps the jobs count in the inconclusive copy", () => {
    const summary = describeVerdict(
      verdict({
        proven: false,
        reason: "budget",
        jobs: [
          { word: "CAT", reason: "budget", nodes: 10, proven: false },
          { word: "DOG", reason: "budget", nodes: 11, proven: false },
        ],
      })
    );
    expect(summary.details.join(" ")).toContain("2 tâche(s)");
  });
});

describe("describeEdit", () => {
  it("describes every primitive edit type in French", () => {
    expect(describeEdit({ type: "clear-slot", slotId: 3, cells: [{ x: 0, y: 1 }] })).toBe(
      "Vider le mot #3 (1 case(s))"
    );
    expect(describeEdit({ type: "set-definition", cell: { x: 2, y: 4 } })).toBe(
      "Cellule noire en (2,4)"
    );
    expect(describeEdit({ type: "clear-definition", cell: { x: 1, y: 0 } })).toBe(
      "Cellule lettre en (1,0)"
    );
    expect(
      describeEdit({ type: "move-definition", from: { x: 0, y: 0 }, to: { x: 3, y: 3 } })
    ).toBe("Cellule noire (0,0) → (3,3)");
  });
});

describe("describeShape", () => {
  it("renders the three ranking terms in one French line", () => {
    expect(describeShape(CLEAN)).toBe(
      "mots d'une lettre : 0 · cases noires : 12 · mots courts : 2/6"
    );
    expect(describeShape({ ...CLEAN, oneLetterWords: 3 })).toContain("mots d'une lettre : 3");
  });
});

describe("shapeWarning", () => {
  it("warns about created one-letter words without calling them an error", () => {
    expect(shapeWarning(CLEAN)).toBeUndefined();
    // A valid solution that costs the grid a one-letter word: muted warning.
    expect(shapeWarning({ ...CLEAN, oneLetterWords: 2 })).toBe("crée 2 mot(s) d'une lettre");
  });
});

describe("describeSolution", () => {
  it("lists the edits, provenance, shape, quality and evidence", () => {
    const solution = unblock({
      placements: [
        { slotId: 0, word: "CAT", direction: "horizontal", cells: [{ x: 0, y: 0 }] },
        { slotId: 1, word: "TMS", direction: "horizontal", cells: [{ x: 0, y: 2 }] },
      ],
      quality: 0.5,
      removedBlocks: [{ x: 2, y: 1 }],
    });
    const summary = describeSolution(solution, 1);
    expect(summary.title).toBe("Solution 2");
    const text = summary.details.join(" ");
    expect(text).toContain("Cellule noire en (2,1)");
    expect(text).toContain("témoin de la recherche profonde");
    expect(text).toContain("mots d'une lettre : 0 · cases noires : 12 · mots courts : 2/6");
    expect(text).toContain("0.50");
    expect(text).toContain("2 mot(s)");
    expect(text).toContain("1 case(s) bloquante(s)");
    expect(summary.warning).toBeUndefined();
  });

  it("carries the one-letter warning of a valid but less desirable solution", () => {
    const summary = describeSolution(unblock({ shape: { ...CLEAN, oneLetterWords: 1 } }), 2);
    expect(summary.warning).toBe("crée 1 mot(s) d'une lettre");
    // Still a solution: the warning is separate from the details/title.
    expect(summary.title).toBe("Solution 3");
  });
});

describe("NO_UNBLOCK", () => {
  it("does not turn an empty result into an impossibility claim", () => {
    expect(NO_UNBLOCK.title).toBe("Aucun déblocage vérifié trouvé");
    // An empty exploration is bounded, so it must never borrow the proven
    // wording used for "no fill exists".
    expect(mentionsImpossibility(NO_UNBLOCK)).toBe(false);
    expect(NO_UNBLOCK.details.join(" ")).toContain("pas une preuve");
  });
});

describe("isCancellation", () => {
  it("recognises the pool's cancellation error and nothing else", () => {
    expect(isCancellation(new Error("[deep-pool] cancelled: stopped before it answered"))).toBe(
      true
    );
    expect(isCancellation(new Error("[deep-pool] Worker is unavailable"))).toBe(false);
    expect(isCancellation("worker crashed")).toBe(false);
  });
});
