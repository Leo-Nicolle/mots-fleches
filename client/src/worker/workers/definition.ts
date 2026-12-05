import { definitionSearch } from '../utils/definition-search';
import { loadFrenchPos, tagTokens } from '../utils/french-pos';

// Bump this token to force a new hashed chunk filename (evicts clients that
// immutable-cached this worker before the COEP headers were fixed).
(globalThis as unknown as Record<string, string>).__workerBuild = 'coep-1';

// Load the Rust/WASM UPOS tagger for disambiguating homonyms during inflection.
// It's optional: if it fails, inflection falls back to heuristics.
const taggerPromise = loadFrenchPos('/fr-upos.wasm', '/fr-upos.bin')
  .then(() => definitionSearch.setTagger(tagTokens))
  .catch((err) => console.warn('[worker] POS tagger unavailable:', err?.message || err));

onmessage = async function (e) {
  const { type, data } = e.data;
  if (e.data.definitions !== undefined) {
    const { definitions, morphalouMap } = e.data as { definitions: string; morphalouMap?: string; };
    definitionSearch.loadDefinitions(definitions, morphalouMap);
    return this.postMessage({ type: 'loaded' });
  }
  if (type === 'searchdefinition') {
    await taggerPromise;
    const res = definitionSearch.getDefinitions(JSON.parse(data));
    postMessage({ type: 'searchdefinition-result', data: res });
  }
  if (type === 'setuserdefinitions') {
    definitionSearch.setUserDefinitions(JSON.parse(data));
    postMessage({ type: 'setuserdefinitions-result' });
  }
};
