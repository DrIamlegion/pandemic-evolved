import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { defineConfig, loadEnv, type Connect, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import intelHandler from "./api/intel.ts";

/** The file the live picker writes into, and the marked block it owns inside it. Everything
 *  outside the block is the project's own CSS and is never rewritten. */
const CSS_FILE = "src/styles.css";
const BLOCK_START = "/* @ui-inspector:start */";
const BLOCK_END = "/* @ui-inspector:end */";
const MAX_BODY = 64 * 1024;
const MAX_INTEL_BODY = 8 * 1024;

type CssRule = { selector: string; declarations: Array<{ property: string; value: string }> };

const SAFE_SELECTOR = /^[#.:*&[\]="'()>,+~\-0-9a-zA-Z\s]+$/;
const SAFE_PROPERTY = /^(--)?[a-zA-Z][a-zA-Z0-9-]*$/;
const SAFE_VALUE = /^[#a-zA-Z0-9.,%()\s\-_'"/]+$/;

function isSafeRule(value: unknown): value is CssRule {
  if (!value || typeof value !== "object") return false;
  const rule = value as CssRule;
  if (typeof rule.selector !== "string" || rule.selector.length === 0 || rule.selector.length > 300) return false;
  if (!SAFE_SELECTOR.test(rule.selector) || /[{};@]/.test(rule.selector)) return false;
  if (!Array.isArray(rule.declarations) || rule.declarations.length === 0 || rule.declarations.length > 24) return false;
  return rule.declarations.every(
    (declaration) =>
      declaration &&
      typeof declaration.property === "string" &&
      SAFE_PROPERTY.test(declaration.property) &&
      typeof declaration.value === "string" &&
      declaration.value.length <= 160 &&
      SAFE_VALUE.test(declaration.value) &&
      !/[{};<>]/.test(declaration.value),
  );
}

function renderBlock(rules: CssRule[]) {
  const body = rules
    .map(
      (rule) =>
        `${rule.selector} {\n${rule.declarations.map((d) => `  ${d.property}: ${d.value};`).join("\n")}\n}`,
    )
    .join("\n\n");
  return `${BLOCK_START}\n/* Written by the dev UI inspector. Edit above this block: the next save replaces it. */\n${body}\n${BLOCK_END}`;
}

/** Dev-only endpoint behind the toolbar's SAVE button and its "apply safe fixes" action. It is
 *  mounted on the Vite server (loopback) and only accepts selectors and declarations, never
 *  script or at-rules, so a browser tab cannot talk the dev server into editing anything but the
 *  marked block in `src/styles.css`. */
function uiInspectorWriter(): Plugin {
  return {
    name: "ui-inspector-writer",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__dev/save-css", (request, response, next) => {
        if (request.method !== "POST") {
          next();
          return;
        }
        request.setEncoding("utf8");
        let body = "";
        request.on("data", (chunk: string) => {
          body += chunk;
          if (body.length > MAX_BODY) {
            response.statusCode = 413;
            response.setHeader("Content-Type", "application/json");
            response.end(JSON.stringify({ ok: false, error: "payload too large" }));
            request.destroy();
          }
        });
        request.on("end", async () => {
          try {
            const parsed = JSON.parse(body) as { rules?: unknown };
            const rules = Array.isArray(parsed.rules) ? parsed.rules : [];
            if (rules.length === 0 || rules.length > 64 || !rules.every(isSafeRule)) {
              response.statusCode = 400;
              response.setHeader("Content-Type", "application/json");
              response.end(JSON.stringify({ ok: false, error: "expected rules: [{ selector, declarations }]" }));
              return;
            }
            const file = resolve(server.config.root, CSS_FILE);
            const current = await readFile(file, "utf8");
            const block = renderBlock(rules);
            const start = current.indexOf(BLOCK_START);
            const end = current.indexOf(BLOCK_END);
            const nextCss =
              start >= 0 && end > start
                ? `${current.slice(0, start)}${block}${current.slice(end + BLOCK_END.length)}`
                : `${current.trimEnd()}\n\n${block}\n`;
            await writeFile(file, nextCss, "utf8");
            response.statusCode = 200;
            response.setHeader("Content-Type", "application/json");
            response.end(JSON.stringify({ ok: true, file: CSS_FILE, rules: rules.length }));
          } catch (error) {
            response.statusCode = 400;
            response.setHeader("Content-Type", "application/json");
            response.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
          }
        });
      });
    },
  };
}

/**
 * The live news desk's dev/preview route — the same handler the serverless build uses, mounted on
 * the Vite server so `npm run dev` and `npm run preview` behave like production. The key is read
 * from `process.env` on this side only; the browser bundle never sees it. Every "no" (no key, wrong
 * method, oversized or malformed body, a model that missed the 3.5s ceiling) answers `204`, which
 * the client reads as "keep the local bulletin".
 */
function intelEndpoint(): Plugin {
  const handle: Connect.NextHandleFunction = (request, response) => {
    if (request.method !== "POST") {
      response.statusCode = 204;
      response.end();
      return;
    }
    request.setEncoding("utf8");
    let body = "";
    request.on("data", (chunk: string) => {
      body += chunk;
      if (body.length > MAX_INTEL_BODY) request.destroy();
    });
    request.on("end", () => {
      // A failed import used to answer `204` here, which looked exactly like "no key"; log it so a
      // broken desk is visible instead of silently frozen on the local bulletins.
      void intelHandler({ method: "POST", body }, response).catch((error: unknown) => {
        console.warn(
          "[intel] desk failed:",
          error instanceof Error ? error.message : String(error),
        );
        if (!response.writableEnded) {
          response.statusCode = 204;
          response.end();
        }
      });
    });
  };
  return {
    name: "intel-endpoint",
    configureServer(server) {
      server.middlewares.use("/api/intel", handle);
    },
    configurePreviewServer(server) {
      server.middlewares.use("/api/intel", handle);
    },
  };
}

export default defineConfig(({ mode }) => {
  // Only the desk's own key leaves the env files, and only into the Node process: `loadEnv` with an
  // empty prefix is read for that one name, never spread into the client config.
  const env = loadEnv(mode, process.cwd(), "");
  if (!process.env.GEMINI_API_KEY && env.GEMINI_API_KEY) {
    process.env.GEMINI_API_KEY = env.GEMINI_API_KEY;
  }

  return {
    // One `dist/` for both a domain root and GitHub Pages' `/<repo>/`: with a relative base every
    // script, stylesheet and public file is addressed from the document, so the same artifact works
    // at either address. Runtime-built public paths go through `src/assetUrl.ts` for the same reason.
    base: "./",
    plugins: [react(), uiInspectorWriter(), intelEndpoint()],
    // MapLibre's parsing worker is an ES module; keep Vite's worker output in the
    // same format so the explicit `?worker&url` import works in dev and production.
    worker: {
      format: "es",
      rollupOptions: { output: { entryFileNames: "assets/maplibre-gl-worker.mjs" } },
    },
    server: { host: "127.0.0.1", port: 5173, strictPort: false },
  };
});
