export { AC3Solver } from './ac3-solver'
export { DictionaryIndex } from './dictionary-index'
export { Filler } from './filler'
export { AnytimeFiller, DEFAULT_TIERS } from './anytime-filler'
export { DeepFiller, DEEP_TIERS, defaultTranspositionSize } from './deep-filler'
export { scorePlacements, solutionQuality, QUALITY_THEME_WEIGHT, QUALITY_FREEDOM_WEIGHT, QUALITY_FREEDOM_SCALE, QUALITY_KNOWN_WEIGHT } from './scoring'
export {
  knowabilityTax,
  knowledgeFraction,
  KNOWLEDGE_PIVOT,
  KNOWLEDGE_FLOOR,
  KNOWLEDGE_CEILING,
} from './knowability'
export type { Knowability } from './knowability'
export {
  proposeUnblocks,
  exploreUnblocks,
  planUnblockEdits,
  verifyUnblockCandidate,
  rankUnblockSolutions,
  shapeOf,
} from './unblock'
export type {
  ClearWordProposal,
  MoveDefinitionProposal,
  UnblockProposal,
  Edit,
  UnblockSolution,
  UnblockCandidate,
  ExploreOptions,
  GridShape,
} from './unblock'
export { planSplitRoot, mergeSplitRoot, proveUnfillable } from './split-root'
export type { SplitRootJob, SplitRootPlan, SplitRootVerdict } from './split-root'
export type {
  GridCell,
  Direction,
  WordSlot,
  CellInfo,
  SolverResult,
  ScoredWord,
  SetWordResult,
  SolverStats,
  BlockedCell,
  BlockReason,
} from './ac3-solver'
export type { RawSlot, Placement, FillOptions, FillResult, FillProgress, FillReason, FillBounds } from './filler'
export type { AnytimeOptions, AnytimeResult, AnytimeProgress, AnytimeVerdict } from './anytime-filler'
export type { DeepOptions, DeepResult } from './deep-filler'
export type { PlacementCandidate, PlacementScore } from './scoring'
export { buildRawSlots, buildRuns } from './slots'
export type { Run } from './slots'
export { Constructor, proposeNext, applyPlacement } from './constructor'
export type {
  ConstructorPlacement,
  RunOrder,
  ConstructorOptions,
  ConstructorSolution,
  ConstructorProgress,
  ConstructorReason,
  ConstructorResult,
  PlacementReason,
  ConstructorCandidate,
  ConstructorStats,
  ProposeNextOptions,
  ProposeNextResult,
  ApplyPlacementOptions,
  ApplyPlacementResult,
} from './constructor'
export {
  themeConstruct,
  packThemeWords,
  buildShape,
  firstDeadRun,
  arrowsAssignable,
  cluesAssignable,
  wallClues,
  lettersConnected,
  clueFeeds,
  wordFamily,
  sameFamily,
  emptyBoard,
  DEFAULT_CUT_WEIGHTS,
  PatternCounter,
} from './theme-pack'
export type {
  Board,
  ThemePlacement,
  PackOptions,
  PackResult,
  ShapeOptions,
  CutWeights,
  ConstructOptions,
  ConstructResult,
} from './theme-pack'
export { gridQuality, gridScore, algebraicConnectivity, GRID_SCORE_WEIGHTS } from './grid-quality'
export type { GridQuality } from './grid-quality'
export { gridLayout } from './grid-layout'
export type { GridLayout } from './grid-layout'
export { repairLayout, rankRepairs } from './repair-layout'
export type { RepairOptions } from './repair-layout'
