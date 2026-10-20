import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // En local, la SPA y la API comparten el origen como en producción (D-13): Vite reenvía /api a `pnpm dev` de la API.
  server: { port: 5173, strictPort: true, proxy: { "/api": "http://localhost:8080" } },
});
