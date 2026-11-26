import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import type { Plugin } from "vite";
import { LOCAL_SCHEMA_VERSION } from "../../src/data/local/localWorkspaceDatabase";
import { PERSONAL_RELEASE_NOTES, PERSONAL_VERSION } from "./personalVersion";

const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const readAsset = (fileName: string) => readFileSync(new URL(fileName, import.meta.url));
const scope = "/personal/";

export function buildPersonalPwa(channel: "local" | "stable" | "preview"): Plugin {
  return {
    name: "lifeos-personal-pwa",
    enforce: "post",
    generateBundle: {
      order: "post",
      handler(_options, bundle) {
        const staticFiles = ["manifest.webmanifest", "icon-192.png", "icon-512.png", "icon-maskable.png"];
        const files: Record<string, string> = {};
        for (const [path, output] of Object.entries(bundle)) {
          if (path !== "index.html" && !/^assets\/[a-zA-Z0-9_.-]+$/.test(path)) this.error("Unexpected Personal shell output: " + path);
          files[path] = sha256(output.type === "chunk" ? output.code : output.source);
        }
        if (!files["index.html"] || !Object.keys(files).some(name => name.endsWith(".js"))) this.error("Incomplete Personal app shell");
        for (const fileName of staticFiles) {
          const source = readAsset("../pwa-assets/" + fileName);
          files[fileName] = sha256(source);
        }
        const connectors = channel === "local";
        const connector = connectors ? readAsset("connector-frame.js").toString("utf8").replaceAll("\r\n", "\n") : "";
        if (/<\/script/i.test(connector)) this.error("Invalid connector script");
        const scriptHash = createHash("sha256").update(connector).digest("base64");
        const frame = "<!doctype html><meta charset=utf-8><meta name=referrer content=no-referrer>" +
          '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'sha256-' + scriptHash +
          (connectors ? '\'; connect-src https://api.open-meteo.com/v1/forecast https://www.nasa.gov/news-release/feed/ https://www.nasa.gov/feed/; ' :
            '\'; connect-src \'none\'; ') +
          "base-uri 'none'; form-action 'none'; object-src 'none'; frame-src 'none'\">" +
          "<title>LifeOS public information connector</title><script>" + connector + "</script>";
        files["connector-frame.html"] = sha256(frame);
        this.emitFile({ type: "asset", fileName: "connector-frame.html", source: frame });
        const worker = readAsset("worker.js").toString("utf8");
        const release = { scope, schema: LOCAL_SCHEMA_VERSION, version: PERSONAL_VERSION, channel, notes: PERSONAL_RELEASE_NOTES,
          connectors, audio: channel === "local", files };
        const id = sha256(JSON.stringify(release) + worker);
        this.emitFile({ type: "asset", fileName: "service-worker.js",
          source: `const RELEASE = ${JSON.stringify({ ...release, id })};\n${worker}` });
        this.emitFile({ type: "asset", fileName: "personal-release.json", source: JSON.stringify({ ...release, id }) });
      },
    },
    // Vite otherwise guesses the Content-Type of unknown extensions.
    configurePreviewServer(server) {
      server.middlewares.use((req, response, next) => {
        const name = basename(req.url?.split("?")[0] ?? "");
        if (name === "manifest.webmanifest") response.setHeader("Content-Type", "application/manifest+json");
        if (name === "service-worker.js" || name === "personal-release.json" || req.url === scope) {
          response.setHeader("Cache-Control", "no-cache");
        }
        next();
      });
      if (server.config.base !== scope || basename(server.config.build.outDir) !== "dist-personal") {
        throw Error("Personal preview must use the dedicated application scope and output.");
      }
    },
  };
}
