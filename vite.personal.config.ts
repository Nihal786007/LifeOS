import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

export default defineConfig({
  root: fileURLToPath(new URL("./personal-app", import.meta.url)),
  envDir: false,
  publicDir: false,
  plugins: [react(), tailwindcss()],
  server: { host: "127.0.0.1", port: 5195, strictPort: true },
  preview: { host: "127.0.0.1", port: 5195, strictPort: true },
  build: { outDir: "../dist-personal", emptyOutDir: true },
});
