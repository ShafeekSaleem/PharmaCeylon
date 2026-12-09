import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";

// The shared package is published as CommonJS with `export *` re-exports, which Rollup cannot
// see through; bundle its TypeScript source instead so named runtime imports resolve.
const shared = { "@pharmaceylon/shared": resolve(__dirname, "../../packages/shared/src/index.ts") };

const screenshotBuild = process.env.POS_SCREENSHOT_BUILD === "1";

// Output goes to dist/ (not electron-vite's default out/) so the root turbo
// `build` task caches it with the same `dist/**` glob the other workspaces use.
export default defineConfig({
  main: {
    resolve: { alias: shared },
    // P7 #53: public settings a release carries (src/main/build-config.ts); unset in other builds.
    define: {
      __POS_BUILD_CONFIG__: JSON.stringify({
        POS_API_BASE_URL: process.env.POS_BUILD_API_BASE_URL || null,
        POS_OFFLINE_AUTHORITY_KEY_ID: process.env.POS_BUILD_OFFLINE_AUTHORITY_KEY_ID || null,
        POS_OFFLINE_AUTHORITY_PUBLIC_KEY: process.env.POS_BUILD_OFFLINE_AUTHORITY_PUBLIC_KEY || null,
      }),
    },
    build: {
      outDir: "dist/main",
      lib: {
        // #166: store backups copy in a worker thread, loaded from its own file beside index.js.
        entry: {
          index: resolve(__dirname, "src/main/index.ts"),
          "backup-worker": resolve(__dirname, "src/main/backup/backup-worker.ts"),
        },
        formats: ["cjs"],
      },
    },
  },
  preload: {
    build: {
      outDir: "dist/preload",
      // A sandboxed preload can only require("electron"), so everything else
      // it imports (the IPC contract and its validators) is bundled in.
      externalizeDeps: false,
      lib: { entry: resolve(__dirname, "src/preload/index.ts"), formats: ["cjs"] },
    },
  },
  renderer: {
    root: resolve(__dirname, "src/renderer"),
    // UI1 #205: the renderer formats dates with DISPLAY_LOCALE from the shared package.
    resolve: { alias: shared },
    plugins: [react()],
    build: {
      outDir: resolve(__dirname, "dist/renderer"),
      rollupOptions: {
        input: screenshotBuild
          ? {
              index: resolve(__dirname, "src/renderer/index.html"),
              screenshot: resolve(__dirname, "src/renderer/screenshot.html"),
            }
          : {
              index: resolve(__dirname, "src/renderer/index.html"),
            },
      },
    },
    server: {
      // The renderer imports the PMS design tokens straight from apps/web.
      fs: { allow: [resolve(__dirname, "../..")] },
    },
  },
});
