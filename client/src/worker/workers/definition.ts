import { unzipSync } from 'fflate';
import { WordsSearch } from '../utils/definition-search';
import { frFr, localeProfile, type LocaleProfile } from '../utils/locale-profile';
import { loadPos, releasePos, tagTokens } from '../utils/pos-tagger';

// Bump this token to force a new hashed chunk filename (evicts clients that
// immutable-cached this worker before the COEP headers were fixed).
(globalThis as unknown as Record<string, string>).__workerBuild = 'coep-1';

// The resolver is per locale: its closed-class tables, its note wording and its
// CLUE data all change with the locale. `loadDefinitions` rebuilds the data on
// every locale change, so the instance is replaced only when the profile does.
// `profile` starts null so the *first* load installs the tagger too (a locale
// that happens to be the default would otherwise be skipped).
let search = new WordsSearch(frFr);
let profile: LocaleProfile | null = null;
// The POS tagger (Rust/WASM) disambiguates homonyms during inflection. It is
// optional: if it fails, inflection falls back to the heuristics.
let taggerPromise: Promise<void> = Promise.resolve();
/** Bumped per locale so a slow model load cannot retarget a newer locale. */
let taggerGeneration = 0;

/**
 * Install the locale's POS model, or drop the previous locale's. Only locales
 * that re-inflect need one (a locale whose clues are not agreed has nothing to
 * disambiguate).
 */
function useTagger(next: LocaleProfile) {
  const generation = ++taggerGeneration;
  if (!next.inflect || !next.tagger) {
    releasePos();
    search.setTagger(null);
    taggerPromise = Promise.resolve();
    return;
  }
  const model = next.tagger;
  taggerPromise = loadPos(model)
    .then(() => {
      if (generation === taggerGeneration) search.setTagger(tagTokens);
    })
    .catch((err) =>
      console.warn('[worker] POS tagger unavailable:', err?.message || err)
    );
}

/**
 * Download and unpack the clues and the morphology map. Done here rather than
 * on the main thread: they are ~55 MB of text that only this worker reads.
 *
 * The map is `morphalou-map.txt` for fr-fr (built from Morphalou) and
 * `morpho-map.txt` for a locale built from a UD treebank (es-es, en-en). A
 * locale without either gets no lemma fallback, which the resolver tolerates.
 */
async function fetchDefinitions(url: string) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch definitions: ${response.status} ${response.statusText}`);
  }
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()), {
    filter: ({ name }) => FILES.includes(name),
  });
  const text = (bytes?: Uint8Array) => (bytes ? new TextDecoder().decode(bytes).trim() : '');
  return {
    definitions: text(files['definitions.txt']),
    morphoMap: text(files['morpho-map.txt'] ?? files['morphalou-map.txt']),
  };
}
const FILES = ['definitions.txt', 'morpho-map.txt', 'morphalou-map.txt'];
/** Bumped per load, so that a slow download cannot replace a newer locale's. */
let loadGeneration = 0;

async function load(locale: string, url: string, userDefinitions: string | null) {
  const generation = ++loadGeneration;
  const { definitions, morphoMap } = await fetchDefinitions(url);
  if (generation !== loadGeneration) return;
  const next = localeProfile(locale);
  if (next !== profile) {
    profile = next;
    search = new WordsSearch(next);
    useTagger(next);
  }
  search.loadDefinitions(definitions, morphoMap);
  if (userDefinitions) search.setUserDefinitions(JSON.parse(userDefinitions));
}

onmessage = async function (e) {
  const { type, data } = e.data;
  if (e.data.url) {
    const { locale, url, userDefinitions, loadId } = e.data as {
      locale: string;
      url: string;
      userDefinitions: string | null;
      loadId: number;
    };
    try {
      await load(locale, url, userDefinitions);
      this.postMessage({ type: 'loaded', loadId });
    } catch (err) {
      this.postMessage({ type: 'loaded', loadId, error: err instanceof Error ? err.message : String(err) });
    }
    return;
  }
  if (type === 'searchdefinition') {
    await taggerPromise;
    const res = search.getDefinitions(JSON.parse(data));
    postMessage({ type: 'searchdefinition-result', data: res });
  }
  // Advisory *définition accordée* check of the clues typed on the grid. It uses
  // the same morphology map and tagger as the resolver, so it waits for the POS
  // model exactly like a lookup does.
  if (type === 'checkagreement') {
    await taggerPromise;
    const res = search.checkAgreement(JSON.parse(data));
    postMessage({ type: 'checkagreement-result', data: res });
  }
  if (type === 'setuserdefinitions') {
    search.setUserDefinitions(JSON.parse(data));
    postMessage({ type: 'setuserdefinitions-result' });
  }
};
