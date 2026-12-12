import { ArrowDir } from "grid";


export type ExportOptions = {
  arrows: boolean;
  definitions: boolean;
  outerBorders: boolean;
  borders: boolean;
  texts: boolean;
  highlight: boolean;
  splits: boolean;
  margins: boolean;
  spaces: boolean;
  fills: boolean;
  pagination: boolean;
  /** Paper format of the book export. */
  paper: "a4" | "a4-landscape" | "a5" | "custom";
  /** Custom paper size in cm (used when paper === "custom"). */
  paperWidth: number;
  paperHeight: number;
  /** Include the word index pages. */
  index: boolean;
  /** Include the solutions pages. */
  solutions: boolean;
  /** Draw cut (crop) marks in the corner of each page. */
  cutMarks: boolean;
};

export const defaultExportOptions: ExportOptions = {
  outerBorders: true,
  borders: true,
  definitions: true,
  texts: true,
  arrows: true,
  highlight: false,
  splits: true,
  margins: true,
  spaces: true,
  fills: true,
  pagination: true,
  paper: "a4",
  paperWidth: 21,
  paperHeight: 29.7,
  index: true,
  solutions: true,
  cutMarks: false,
};

export type Rect = {
  x: number;
  y: number;
  width: number;
  height: number;
};
export type Handle = {
  top: string;
  left: string;
  index: number;
  dirs: ArrowDir[];
};
/**
 * How the suggestion list is ordered. `frequent` is "most likely known first"
 * (the worker's knowability order, see `worker/utils/frequency.ts`); `best` is
 * the solver's own freedom ranking, which only the "accurate" method has.
 */
export type Ordering = 'best' | 'frequent' | 'alpha' | 'inverse-alpha' | 'random';
export type Method = 'simple' | 'accurate';
export type Mode = "normal" | "check" | "heatmap" | "theme";
/** The five steps of the grid editor, in order. */
export const steps = ["fill", "arrows", "definitions", "check", "export"] as const;
export type Step = typeof steps[number];


export type Breadcrumbs = { text: string, to?: string; }[];