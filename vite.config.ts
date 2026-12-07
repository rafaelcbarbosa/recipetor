import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { execSync } from "node:child_process";

/** Short git commit for the build label (DESIGN.md 3.15, 5.1). The server builds after each pull. */
function shortCommit() {
  try {
    return execSync("git rev-parse --short HEAD", { encoding: "utf-8" }).trim();
  } catch {
    return "";
  }
}

/**
 * Standalone pages built from the same CSS as the app (DESIGN.md applies to every page).
 * The server serves them at /telemetry and /appflow; in dev this maps those paths the same way.
 */
const PAGES: Record<string, string> = { "/telemetry": "/telemetry.html", "/appflow": "/appflow.html" };
function standalonePages(): Plugin {
  return {
    name: "recipetor-standalone-pages",
    configureServer(server) {
      server.middlewares.use((request: { url?: string }, _response: unknown, next: () => void) => {
        const path = request.url?.split("?")[0] ?? "";
        if (PAGES[path]) request.url = PAGES[path];
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), standalonePages()],
  build: {
    rollupOptions: {
      input: { main: "index.html", telemetry: "telemetry.html", appflow: "appflow.html" },
      // The interface text (src/i18n, DESIGN.md 2.9) in its own file, loaded alongside the app.
      output: { manualChunks: (id) => (id.includes("/src/i18n/") ? "i18n" : undefined) },
    },
  },
  define: { __COMMIT__: JSON.stringify(shortCommit()) },
  server: {
    proxy: {
      "/api": "http://127.0.0.1:8787",
      "/media": "http://127.0.0.1:8787",
      "/r": "http://127.0.0.1:8787",
      "/join": "http://127.0.0.1:8787",
      "/classes": "http://127.0.0.1:8787",
      "/discover": "http://127.0.0.1:8787",
      "/notifications": "http://127.0.0.1:8787",
      "/admin": "http://127.0.0.1:8787",
      "/privacy": "http://127.0.0.1:8787",
    },
  },
});
