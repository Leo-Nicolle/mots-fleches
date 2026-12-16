# Two fill engines coexist: AC-3 for new code, heatmap retained

The repo already has a heatmap-based recommendation engine (`client/src/worker/utils/heatmap.ts`, `tree.ts`, `auto-fill.ts`) powering the existing suggestion, heatmap, and autofill modes. We're adding a theme feature that needs real constraint propagation, backtracking, and dead-end reporting. We decided to leave the heatmap engine untouched and implement all new functionality (theme suggestions, full-auto, dead-end detection) on the `auto-fill` package's AC-3 solver (`AC3Solver` + `DictionaryIndex`).

**Considered Options**: replacing the heatmap engine with AC-3 everywhere (rejected: large, risky refactor of working code with no functional gain for existing users); extending the existing BFS `autoFill` (rejected: no real backtracking or dead-end explanation).

**Consequences**: two engines are maintained, each with its own dictionary index (the client `dico.ts`/`tree.ts` vs `auto-fill`'s `DictionaryIndex`), both fed the same normalized word list. The heatmap path can be retired later without blocking the theme feature.
