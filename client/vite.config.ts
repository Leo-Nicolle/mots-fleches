import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

const publicDir = fileURLToPath(new URL("./public/", import.meta.url));

/** Content hash of the files `src/worker/utils/asset-url.ts` versions, by URL. */
function assetVersions(): Record<string, string> {
  return Object.fromEntries(
    readdirSync(publicDir)
      .filter((name) => /\.(zip|vec\.bin|wasm)$|-upos\.bin$/.test(name))
      .map((name) => [
        `/${name}`,
        createHash("sha256").update(readFileSync(publicDir + name)).digest("hex").slice(0, 12),
      ])
  );
}

export default defineConfig(({ command }) => ({
  define:
    command === "build" ? { __ASSET_VERSIONS__: JSON.stringify(assetVersions()) } : {},
  worker: {
    // The app creates workers with `{ type: "module" }`, so the worker bundles
    // must be emitted as ES modules. The default is "iife" (classic workers),
    // which is a format mismatch that breaks workers in the production build.
    format: "es",
  },
  plugins: [
    vue(),
    {
      name: "configure-server",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          // Check cookies to determine whether to apply COEP/COOP headers
          const cookies = req.headers.cookie || "";
          const hasCOEPCookie = cookies.includes(
            "cross-origin-embedder-policy=credentialless"
          );
          const hasCOOPCookie = cookies.includes(
            "cross-origin-opener-policy=same-origin"
          );

          if (hasCOEPCookie && hasCOOPCookie) {
            res.setHeader("Cross-Origin-Embedder-Policy", "credentialless");
            res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
          }

          next();
        });
      },
    },
  ],
  envDir: "envs/",
  server: {
    port: 5173,
  },
}));
