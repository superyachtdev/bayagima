import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

const config = {
  // Pages that never change are served as built, without starting Next.js for each visit.
  ...defineCloudflareConfig({
    incrementalCache: staticAssetsIncrementalCache,
    enableCacheInterception: true,
  }),
  // `npm run build` starts OpenNext, so OpenNext has to call Next.js directly.
  buildCommand: "node scripts/make-photos.mjs && npx next build",
};

export default config;
