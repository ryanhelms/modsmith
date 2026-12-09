// modsmith's MCP App views: one Vite project, one single-file build per app in
// src/apps/<app>/index.html (build.mjs runs it and writes dist/apps/<app>.html),
// and the Vitest tests.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";
import { defineConfig } from "vitest/config";

const here = dirname(fileURLToPath(import.meta.url));
const pluginRoot = join(here, "..", "..");
const { version } = JSON.parse(readFileSync(join(pluginRoot, ".claude-plugin", "plugin.json"), "utf8")) as { version: string };

// One app, one HTML file: every script and style is inlined, so the app runs
// under a host's default CSP (inline only, no origins) and its resource needs
// no _meta.ui.csp. The server reads dist/apps/<app>.html once at startup.
export default defineConfig({
  root: here,
  define: { __MODSMITH_VERSION__: JSON.stringify(version) },
  plugins: [react(), viteSingleFile({ removeViteModuleLoader: true })],
  build: {
    target: "es2022",
    // A source map would be inlined too, and travel with every resources/read.
    sourcemap: false,
    // esbuild keeps `transparent` as a keyword, which lint_app's contrast-tokens
    // check would otherwise read as a literal colour (#0000).
    cssMinify: "esbuild",
    emptyOutDir: true,
    // build.mjs sets outDir and the input per app.
    outDir: join(pluginRoot, "dist", "apps-build"),
  },
  test: {
    environment: "jsdom",
    include: ["**/*.test.{ts,tsx}"],
  },
});
