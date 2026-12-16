/**
 * Content hash of each dictionary, vector and tagger file in `client/public`,
 * by URL. Injected by `vite build` (see `assetVersions` in `vite.config.ts`);
 * absent in dev and in tests.
 */
declare const __ASSET_VERSIONS__: Record<string, string> | undefined;

/**
 * Those files keep the same name from one deploy to the next, so a browser may
 * go on using the copy it already has. The hash makes a changed file a new URL.
 */
export function assetUrl(
  path: string,
  versions: Record<string, string> = typeof __ASSET_VERSIONS__ === "undefined"
    ? {}
    : __ASSET_VERSIONS__
): string {
  const version = versions[path];
  return version ? `${path}?v=${version}` : path;
}
