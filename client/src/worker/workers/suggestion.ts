import { autoFill } from '../utils/auto-fill';
import { dico } from '../utils/dico';
import { getCellProbas } from '../utils/heatmap';
import { Grid } from 'grid';
import { getWordsSimple } from '../utils/search';

// Bump this token to force a new hashed chunk filename (evicts clients that
// immutable-cached this worker before the COEP headers were fixed).
(globalThis as unknown as Record<string, string>).__workerBuild = 'coep-1';

// was the old hasBailed shared array, might be used in autofill.
const options = { sharedArray: new Int8Array(1) };
onmessage = function (e) {
  const { type, data } = e.data;
  if (e.data.words && e.data.flags) {
    const { words, flags, bannedWords, frequencies } = e.data as {
      words: string[],
      bannedWords: string[],
      flags: ArrayBuffer;
      /** Knowability grades from the zip's `freq.bin` (see `utils/frequency`). */
      frequencies?: Uint8Array | null;
    };
    options.sharedArray = new Int8Array(flags);
    dico.load(words, bannedWords, frequencies ?? null);
    return this.postMessage({ type: 'loaded', loadId: e.data.loadId });
  }
  if (type === 'run') {
    const grid = Grid.unserialize(data);
    const { cellProbas, hasBailed } = getCellProbas(grid);
    if (hasBailed) {
      return postMessage({ type: 'bail-result' });
    }
    postMessage({ type: 'run-result', data: cellProbas });
  }
  if (type === 'search') {
    const { grid: gridJson, coords, dir } = JSON.parse(data);
    const grid = Grid.unserialize(gridJson);
    const wordIndexes = getWordsSimple({ grid, coords, dir });
    postMessage({ type: 'search-result', data: wordIndexes });
  }
  if (type === 'autofill') {
    const { grid: gridJson, words } = JSON.parse(data);
    const grid = Grid.unserialize(gridJson);
    const res = autoFill(grid, words);
    postMessage({ type: 'autofill-result', data: res });
  }
};