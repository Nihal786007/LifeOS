import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { buildPersonalPwa } from "./personal-app/pwa/buildPersonalPwa";

const bindings = fileURLToPath(new URL("./personal-app/disconnectedRuntime.ts", import.meta.url));
const cloudBoundaries = /(?:\/auth\/AuthContext|\/data\/account\/AccountDataContext|\/googleCalendar\/GoogleCalendarContext|\/database\/createLifeOSPowerSyncDatabase)(?:\.tsx?)?$/;
const releaseChannel = process.env.LIFEOS_RELEASE_CHANNEL ?? "local";
if (releaseChannel !== "local" && releaseChannel !== "stable" && releaseChannel !== "preview") throw Error("Invalid Personal release channel");

export default defineConfig({
  root: fileURLToPath(new URL("./personal-app", import.meta.url)),
  base: "/personal/",
  envDir: false,
  publicDir: "pwa-assets",
  define: { "import.meta.env.PERSONAL_RELEASE_CHANNEL": JSON.stringify(releaseChannel) },
  plugins: [{
    name: "personal-local-runtime",
    enforce: "pre",
    resolveId(source) {
      if (cloudBoundaries.test(source)) return bindings;
      if (/^@(?:supabase|powersync)\//.test(source)) this.error("A cloud SDK entered Personal Mode");
    },
    generateBundle() {
      const forbidden = /\/(?:src\/(?:auth|data\/(?:cloud|account|database)|atlas\/providers)|node_modules\/(?:@supabase|@powersync))\//;
      for (const id of this.getModuleIds()) if (forbidden.test(id.replaceAll("\\", "/"))) {
        this.error("A cloud module entered Personal Mode");
      }
    },
  }, react(), tailwindcss(), buildPersonalPwa(releaseChannel)],
  server: { host: "127.0.0.1", port: 5196, strictPort: true },
  preview: { host: "127.0.0.1", port: 5196, strictPort: true },
  build: { outDir: "../dist-personal", emptyOutDir: true },
});
