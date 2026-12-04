import { defineConfig } from "vite";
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

export default defineConfig({
  plugins: [react()],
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
      "/telemetry": "http://127.0.0.1:8787",
      "/appflow": "http://127.0.0.1:8787",
    },
  },
});
