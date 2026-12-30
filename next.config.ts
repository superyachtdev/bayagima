import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
import type { NextConfig } from "next";
import widths from "./src/lib/photo-sizes.json";

// Gives `npm run dev` a local copy of the database. The AI only runs at Cloudflare, so it is left out.
initOpenNextCloudflareForDev({ remoteBindings: false });

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Photos are resized before the build, by scripts/make-photos.mjs.
  images: {
    loader: "custom",
    loaderFile: "./src/lib/photo-loader.ts",
    imageSizes: widths.slice(0, 1),
    deviceSizes: widths.slice(1),
  },
  // Shown small on the payment page, so that a screenshot tells which version a guest had.
  env: { PAGE_VERSION: process.env.WORKERS_CI_COMMIT_SHA?.slice(0, 7) ?? "local" },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      // Cloudflare serves this file itself and reads the same from public/_headers.
      { source: "/staff/sw.js", headers: [{ key: "Service-Worker-Allowed", value: "/staff" }] },
    ];
  },
};

export default nextConfig;
