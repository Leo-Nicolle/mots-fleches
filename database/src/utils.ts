import { GridStyle, SolutionStyle, defaultStyles, defaultSolutionStyle } from "grid";
import merge from "merge";


export function mergeOptionsWithDefaults(option: SolutionStyle | GridStyle) {
  return merge.recursive({},
    (option as unknown as SolutionStyle).isSolution ? defaultSolutionStyle :
      defaultStyles, option);
}

/** Definition size range every stored style gets once, see issue #101. */
export const DEFINITION_SIZE_RANGE = { minSize: 0.4, maxSize: 1.6 };

/**
 * Moves a stored style to adaptive definition sizes. Styles made before
 * had one fixed size, so their clues overflowed or stayed small.
 */
export function withAdaptiveDefinitionSize<T extends SolutionStyle | GridStyle>(style: T): T {
  if (style.definition) Object.assign(style.definition, DEFINITION_SIZE_RANGE);
  return style;
}
