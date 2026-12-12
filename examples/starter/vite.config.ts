import viteSolid from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/solid-start/plugin/vite";
import { defineConfig } from "vite";

export default defineConfig({
  server: { port: 3001 },
  resolve: { tsconfigPaths: true },
  // The workspace packages ship TypeScript source: compile them during server rendering
  // instead of letting Node load them as external modules.
  ssr: { noExternal: [/^@tessera-cms\//] },
  // The Solid plugin must come after Start's.
  plugins: [tailwindcss(), tanstackStart(), viteSolid({ ssr: true })],
});
