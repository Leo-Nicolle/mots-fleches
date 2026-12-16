/**
 * Load the shipped `{locale}.zip` the benches run against.
 *
 * Deliberately a module of its own: `bench/profile.ts` runs its benchmark at the
 * top level, so importing `loadZipWords` *from there* (as this used to be done)
 * executed the whole 13×13 profile before the importing bench printed anything —
 * about 20 s of wasted work and noise on stdout. Files under `bench/` stay
 * side-effect free; only a bench's own entry point may run something.
 */
import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";

/**
 * The dictionary of a locale zip, folded the way the app folds it: uppercase,
 * accents/separators stripped, words shorter than 2 letters dropped. The order is
 * `dico.txt` order (length-grouped only later, by `DictionaryIndex`).
 */
export function loadZipWords(locale: string): string[] {
  const path = new URL(`../../client/public/${locale}.zip`, import.meta.url);
  const zip = unzipSync(new Uint8Array(readFileSync(path)));
  return new TextDecoder()
    .decode(zip["dico.txt"])
    .trim()
    .split(",")
    .map((w) =>
      w
        .trim()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[ '-]/g, "")
        .toUpperCase()
    )
    .filter((w) => w.length >= 2);
}
