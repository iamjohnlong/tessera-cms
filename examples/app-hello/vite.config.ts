import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// One HTML page per Studio location (public/manifest.json lists them).
const page = (name: string) => fileURLToPath(new URL(`${name}.html`, import.meta.url));

// The Studio loads the pages in sandboxed frames, whose origin is opaque ("null"): their module
// scripts are CORS requests from that origin, so the server must allow it.
const cors = { origin: "null" };

export default defineConfig({
  server: { port: 3004, strictPort: true, cors },
  preview: { port: 3004, strictPort: true, cors },
  build: {
    rollupOptions: {
      input: {
        field: page("field"),
        cell: page("cell"),
        sidebar: page("sidebar"),
        action: page("action"),
        page: page("page"),
        bulk: page("bulk"),
      },
    },
  },
});
