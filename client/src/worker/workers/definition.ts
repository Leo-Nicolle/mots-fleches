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

onmessage = async function (e) {
  const { type, data } = e.data;
  if (e.data.definitions !== undefined) {
    const { definitions, morphoMap, locale } = e.data as {
      definitions: string;
      morphoMap?: string;
      locale?: string;
    };
    const next = localeProfile(locale ?? 'fr-fr');
    if (next !== profile) {
      profile = next;
      search = new WordsSearch(next);
      useTagger(next);
    }
    search.loadDefinitions(definitions, morphoMap);
    this.postMessage({ type: 'loaded' });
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
