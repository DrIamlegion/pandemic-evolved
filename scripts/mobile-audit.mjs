#!/usr/bin/env node
/**
 * Phone audit: the start screen, the running world and the orders sheet, measured in the two
 * engines a phone actually runs — Mobile Safari is WebKit, Chrome on Android is Chromium — at the
 * viewports those phones report, portrait and landscape.
 *
 *   npm run test:mobile              build dist/ and audit it
 *   npm run test:mobile -- --no-build  audit the dist/ already on disk
 *
 * `dist/` is served over a loopback static server rather than Vite's dev server, because the phone
 * shell is also the installable PWA: the service worker only registers in a production build, and a
 * dev server would measure a page no phone ever loads. The run is a gate, not a report: one failing
 * check exits 1.
 *
 * What each profile measures:
 *   - zero horizontal overflow on the start screen, the running HUD and the opened sheet,
 *     read as `document.scrollingElement.scrollWidth <= document.documentElement.clientWidth`;
 *   - every control a thumb can hit is at least 44x44 CSS px (buttons, links, tabs, the speed
 *     chips), measured on its rendered box, so a class that shrinks one on a phone is caught;
 *   - the sheet opens over the map and folds back to its grip, and the MapLibre canvas keeps a
 *     band of the window above it that is not only painted but receives the pointer: the run ends
 *     with a real drag on the visible map and counts the pointer events the map surface got.
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { createServer as createPort } from "node:net";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, devices, webkit } from "playwright";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
const BUILD = !process.argv.includes("--no-build");

// The smallest band of map a thumb can still pan on, and the sheet's own ceiling from the phone
// stylesheet: the audit states the same numbers the CSS promises, so a change to one is visible.
const MIN_MAP_BAND = 100;
const SHEET_MAX_SHARE = 0.6;
const MIN_TARGET = 44;
// A layout box is rarely an integer at a 3x device scale factor; 0.5px is below one physical pixel.
const TARGET_TOLERANCE = 0.5;
const TIME_LIMIT = 30000;

const FIXTURE = "/?seed=7&day=90&origin=usa&pathogen=virus&difficulty=normal";

// Every phone in the matrix names the viewport it must measure; a descriptor that disagrees with
// the device it is named after is a failed run, not a quietly different phone.
const MATRIX = [
  {
    id: "wk-por",
    label: "WebKit · iPhone 15 · 393x852 portrait",
    engine: "webkit",
    device: "iPhone 15",
    viewport: { width: 393, height: 852 },
  },
  {
    id: "wk-lan",
    label: "WebKit · iPhone 15 · 852x393 landscape",
    engine: "webkit",
    device: "iPhone 15",
    viewport: { width: 852, height: 393 },
  },
  {
    id: "cr-por",
    label: "Chromium · Pixel 7 · 412x915 portrait",
    engine: "chromium",
    device: "Pixel 7",
    viewport: { width: 412, height: 915 },
  },
  {
    id: "cr-lan",
    label: "Chromium · Pixel 7 · 915x412 landscape",
    engine: "chromium",
    device: "Pixel 7",
    viewport: { width: 915, height: 412 },
  },
];

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
  ".map": "application/json",
};

async function freePort() {
  return new Promise((done, fail) => {
    const server = createPort();
    server.unref();
    server.on("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });
}

function run(command) {
  return new Promise((done) => {
    const child = spawn(command, {
      cwd: ROOT,
      // `npm` is `npm.cmd` on Windows, which Node can only start through a shell. The command is a
      // constant in this file, so the shell never sees anything a page or a user supplied.
      shell: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, NO_COLOR: "1" },
    });
    let log = "";
    child.stdout.on("data", (chunk) => {
      log += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      log += String(chunk);
    });
    child.on("exit", (code) => done({ code, log }));
  });
}

async function buildDist() {
  if (!existsSync(join(ROOT, "node_modules", "vite", "bin", "vite.js"))) {
    throw new Error("dependencies are missing — run npm install first");
  }
  console.log("mobile-audit: building dist/ (npm run build)");
  const started = Date.now();
  const { code, log } = await run("npm run build");
  if (code !== 0) throw new Error(`npm run build exited with ${code}\n${log.trim().slice(-4000)}`);
  console.log(`mobile-audit: dist/ built in ${Math.round((Date.now() - started) / 1000)}s`);
}

// A static server, not Vite: the production bundle is what a phone downloads, and the service
// worker is registered from it. Unknown extensionless paths answer the app shell, the way the
// Pages/Worker hosts do; anything with an extension that is missing stays a 404.
async function serveDist(port) {
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      pathname = "/";
    }
    const file = resolve(DIST, `.${pathname}`);
    const inside = file === DIST || file.startsWith(`${DIST}${sep}`);
    let target = inside ? file : join(DIST, "index.html");
    try {
      if (!inside || (await stat(target)).isDirectory()) throw new Error("directory");
    } catch {
      if (extname(pathname)) {
        response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        response.end("not found");
        return;
      }
      target = join(DIST, "index.html");
    }
    try {
      const body = await readFile(target);
      response.writeHead(200, {
        "Content-Type": MIME[extname(target).toLowerCase()] ?? "application/octet-stream",
        "Content-Length": body.length,
        // The audit always measures the build it just made, never a cached copy from an earlier one.
        "Cache-Control": "no-store",
      });
      response.end(body);
    } catch {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("not found");
    }
  });
  await new Promise((done, fail) => {
    server.once("error", fail);
    server.listen(port, "127.0.0.1", done);
  });
  return server;
}

/** One check, on one profile: the table is built from these and nothing else. */
class Results {
  constructor(profiles) {
    this.profiles = profiles;
    this.order = [];
    this.cells = new Map();
  }

  add(name, profile, pass, detail) {
    if (!this.order.includes(name)) this.order.push(name);
    if (!this.cells.has(name)) this.cells.set(name, new Map());
    this.cells.get(name).set(profile, { pass, detail });
  }

  fail(name, profile, detail) {
    this.add(name, profile, false, detail);
  }

  get(name, profile) {
    return this.cells.get(name)?.get(profile) ?? null;
  }

  failures() {
    const list = [];
    for (const name of this.order) {
      for (const profile of this.profiles) {
        const cell = this.get(name, profile.id);
        if (!cell) list.push({ name, profile, detail: "not reached" });
        else if (!cell.pass) list.push({ name, profile, detail: cell.detail });
      }
    }
    return list;
  }

  print() {
    const width = Math.max(28, ...this.order.map((name) => name.length));
    const columns = this.profiles.map((profile) => profile.id.padEnd(8));
    console.log("");
    console.log(`${"check".padEnd(width)} ${columns.join(" ")}`);
    console.log(`${"-".repeat(width)} ${columns.map((column) => "-".repeat(column.length)).join(" ")}`);
    for (const name of this.order) {
      const cells = this.profiles.map((profile) => {
        const cell = this.get(name, profile.id);
        const mark = !cell ? "  --  " : cell.pass ? " PASS " : " FAIL ";
        return mark.padEnd(8);
      });
      console.log(`${name.padEnd(width)} ${cells.join(" ")}`);
    }
  }
}

const clean = (text) => String(text).replace(/\s+/g, " ").trim();

async function overflowOf(page) {
  return page.evaluate(() => {
    const root = document.scrollingElement ?? document.documentElement;
    return {
      scrollWidth: root.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      bodyWidth: document.body.scrollWidth,
    };
  });
}

async function checkOverflow(page, results, profile, name, label) {
  const box = await overflowOf(page);
  results.add(
    name,
    profile,
    box.scrollWidth <= box.clientWidth,
    `${label} scrolls ${box.scrollWidth}px inside ${box.clientWidth}px`,
  );
}

// Every control the thumb can land on, on its rendered box. `sr-only` nodes are 1x1 and are not
// controls a finger can hit: they are the spoken copy behind a visible one.
async function smallTargets(page) {
  return page.evaluate(() => {
    const selector =
      'button, a[href], [role="button"], [role="tab"], [role="switch"], input[type="range"], select';
    const small = [];
    for (const element of document.querySelectorAll(selector)) {
      const rect = element.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      const style = getComputedStyle(element);
      if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) continue;
      if (element.closest('[hidden], [inert], [aria-hidden="true"], .sr-only')) continue;
      if (rect.width >= 43.5 && rect.height >= 43.5) continue;
      const text = (element.getAttribute("aria-label") || element.textContent || element.value || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 36);
      const classes = typeof element.className === "string" ? element.className.split(/\s+/).filter(Boolean) : [];
      small.push({
        tag: element.tagName.toLowerCase(),
        selector: `${element.tagName.toLowerCase()}${classes.length ? `.${classes.slice(0, 2).join(".")}` : ""}`,
        text,
        width: Math.round(rect.width * 10) / 10,
        height: Math.round(rect.height * 10) / 10,
      });
    }
    return small;
  });
}

async function checkTargets(page, results, profile, name, screen) {
  const small = await smallTargets(page);
  if (small.length === 0) {
    results.add(name, profile, true, `every ${screen} control is at least 44x44`);
    return;
  }
  const detail = small
    .slice(0, 6)
    .map((item) => `${item.selector}${item.text ? ` "${item.text}"` : ""} ${item.width}x${item.height}`)
    .join(" · ");
  const more = small.length > 6 ? ` (+${small.length - 6} more)` : "";
  results.fail(name, profile, `${small.length} ${screen} control(s) under 44x44: ${detail}${more}`);
}

/**
 * The sheet, the map above it, and whether the pointer reaches the map there. A floating bulletin
 * is part of the composition, so the map is probed on a grid and measured as the share of the band
 * that is actually map: one usable point in a band the news insert covers is not a usable map.
 */
async function mapAndSheet(page) {
  return page.evaluate(() => {
    const sheet = document.querySelector(".game .sidebar");
    const surface = document.querySelector(".game .map-svg");
    const canvas = document.querySelector(".game .map-canvas canvas");
    const grip = document.querySelector(".side-grip");
    if (!sheet || !surface || !canvas) {
      return { ok: false, reason: `sheet=${Boolean(sheet)} surface=${Boolean(surface)} canvas=${Boolean(canvas)}` };
    }
    const sheetBox = sheet.getBoundingClientRect();
    const surfaceBox = surface.getBoundingClientRect();
    const canvasBox = canvas.getBoundingClientRect();
    const viewportHeight = window.innerHeight;
    const bandTop = Math.max(surfaceBox.top, 0);
    const bandBottom = Math.min(sheetBox.top, viewportHeight);
    const band = bandBottom - bandTop;
    const name = (element) =>
      element
        ? `${element.tagName.toLowerCase()}${typeof element.className === "string" && element.className ? `.${element.className.split(/\s+/)[0]}` : ""}`
        : "none";

    // Five rows by nine columns inside the band, corners included: a 40px-wide bulletin in the
    // middle must not be able to hide a 900px-wide map behind it.
    const probes = [];
    if (band > 0) {
      for (let row = 1; row <= 5; row += 1) {
        for (let column = 1; column <= 9; column += 1) {
          const x = Math.round(surfaceBox.left + (surfaceBox.width * column) / 10);
          const y = Math.round(bandTop + (band * row) / 6);
          const hit = document.elementFromPoint(x, y);
          if (!hit) continue;
          probes.push({
            x,
            y,
            map: surface.contains(hit),
            canvas: Boolean(hit.closest(".map-canvas")),
            hit: name(hit),
            inSheet: sheet.contains(hit),
          });
        }
      }
    }
    const mapProbes = probes.filter((probe) => probe.map);
    const best = probes.find((probe) => probe.canvas) ?? mapProbes[0] ?? null;
    return {
      ok: true,
      open: sheet.classList.contains("is-sheet-open"),
      sheetTop: Math.round(sheetBox.top),
      sheetHeight: Math.round(sheetBox.height),
      gripHeight: grip ? Math.round(grip.getBoundingClientRect().height) : 0,
      band: Math.round(band),
      surfaceHeight: Math.round(surfaceBox.height),
      viewportHeight,
      canvasWidth: Math.round(canvasBox.width),
      canvasHeight: Math.round(canvasBox.height),
      canvasTop: Math.round(canvasBox.top),
      canvasVisible: canvasBox.bottom > bandTop && canvasBox.top < (sheetBox.top || viewportHeight),
      view: surface.getAttribute("data-view"),
      pointerEvents: getComputedStyle(canvas).pointerEvents,
      probes: probes.length,
      mapProbes: mapProbes.length,
      mapShare: probes.length ? mapProbes.length / probes.length : 0,
      sample: [...new Set(probes.filter((probe) => !probe.map).map((probe) => probe.hit))].slice(0, 5),
      best,
    };
  });
}

/** A real drag on the visible band: the map surface must receive the pointer, not just be painted. */
async function dragOnMap(page, probe) {
  if (!probe) return null;
  await page.evaluate(() => {
    window.__mobileAuditPointer = { down: 0, move: 0, up: 0 };
    const surface = document.querySelector(".game .map-svg");
    if (!surface || surface.dataset.auditPointer) return;
    surface.dataset.auditPointer = "1";
    const count = (key) => () => {
      window.__mobileAuditPointer[key] += 1;
    };
    surface.addEventListener("pointerdown", count("down"), true);
    surface.addEventListener("pointermove", count("move"), true);
    surface.addEventListener("pointerup", count("up"), true);
  });
  await page.mouse.move(probe.x, probe.y);
  await page.mouse.down();
  await page.mouse.move(probe.x + 40, probe.y + 18, { steps: 6 });
  await page.mouse.up();
  await sleep(120);
  return page.evaluate(() => window.__mobileAuditPointer ?? { down: 0, move: 0, up: 0 });
}

/** A milestone bulletin is a dismissible insert over the plate, not part of the HUD. It can mount
 *  a beat after the run does, so the audit waits for it to appear rather than sampling once. */
async function dismissBulletin(page) {
  const close = page.locator(".news-close").first();
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (await close.isVisible().catch(() => false)) {
      await close.click({ timeout: 2000 }).catch(() => {});
      await sleep(250);
      return true;
    }
    await sleep(200);
  }
  return false;
}

async function waitForStart(page, base) {
  await page.goto(`${base}/`, { waitUntil: "load", timeout: TIME_LIMIT });
  await page.waitForSelector(".start .setup-panel", { state: "visible", timeout: TIME_LIMIT });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await sleep(200);
}

async function waitForWorld(page, base) {
  await page.goto(`${base}${FIXTURE}`, { waitUntil: "load", timeout: TIME_LIMIT });
  await page.waitForSelector(".game .sidebar .side-grip", { state: "visible", timeout: TIME_LIMIT });
  // The sheet's grip is the phone's rail handle; on a desktop-width window it would be display:none
  // and the whole audit would be measuring the wrong shell.
  const grip = await page.locator(".side-grip").isVisible();
  if (!grip) throw new Error("the phone shell did not mount: .side-grip is not visible");
  await dismissBulletin(page);
  await sleep(150);
}

async function auditProfile(results, browser, profile, base) {
  // The descriptor carries the phone's user agent, DPR and touch input. Its own `viewport` is the
  // area left between Safari's or Chrome's bars, not the screen: the game is played from the home
  // screen, so the audit pins the full 393x852 / 412x915 window the request names instead.
  const descriptor = { ...devices[profile.device] };
  delete descriptor.defaultBrowserType;
  const context = await browser.newContext({
    ...descriptor,
    viewport: profile.viewport,
    screen: profile.viewport,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(TIME_LIMIT);

  const errors = [];
  const collect = (kind) => (message) => {
    errors.push({ kind, text: clean(message) });
  };
  page.on("console", (message) => {
    if (message.type() === "error") collect("console")(message.text());
  });
  page.on("pageerror", (error) => collect("pageerror")(error.message));
  page.on("requestfailed", (request) => {
    const url = request.url();
    const reason = request.failure()?.errorText ?? "failed";
    // A request cancelled when the page goes away (the MapLibre worker at teardown) is the audit
    // closing the tab, not the build failing.
    if (reason.includes("ERR_ABORTED")) return;
    // An external host (the satellite tiles, the CDN) failing is the network, not the page: the
    // audit only owns what it serves. Anything same-origin is a broken build.
    if (!url.startsWith(base)) return;
    collect("request")(`${reason} ${url}`);
  });
  page.on("response", (response) => {
    if (!response.url().startsWith(base) || response.status() < 400) return;
    collect("http")(`HTTP ${response.status()} ${response.url()}`);
  });

  try {
    // ------------------------------------------------------------------ the start screen
    await waitForStart(page, base);
    await checkOverflow(page, results, profile.id, "start:overflow", "the start screen");
    await checkTargets(page, results, profile.id, "start:targets", "start-screen");

    // --------------------------------------------------------------- the running world HUD
    await waitForWorld(page, base);
    await checkOverflow(page, results, profile.id, "hud:overflow", "the world HUD");
    await checkTargets(page, results, profile.id, "hud:targets", "HUD");

    await page
      .waitForSelector('.game .map-svg[data-view="maplibre"]', { state: "attached", timeout: 15000 })
      .catch(() => {});
    const map = await mapAndSheet(page);
    results.add(
      "map:maplibre",
      profile.id,
      map.ok && map.view === "maplibre" && map.canvasWidth > 0 && map.canvasHeight > 0,
      map.ok
        ? `data-view=${map.view} canvas ${map.canvasWidth}x${map.canvasHeight}`
        : `no map surface: ${map.reason}`,
    );

    // --------------------------------------------------------------------- the orders sheet
    await page.locator(".side-grip").click();
    await page.waitForFunction(() => document.querySelector(".game .sidebar")?.classList.contains("is-sheet-open"));
    await sleep(400);
    await dismissBulletin(page);

    const open = await mapAndSheet(page);
    results.add(
      "sheet:opens",
      profile.id,
      open.ok && open.open,
      open.ok ? `sheet ${open.sheetHeight}px tall, class is-sheet-open` : `no sheet: ${open.reason}`,
    );
    await checkOverflow(page, results, profile.id, "sheet:overflow", "the opened sheet");
    await checkTargets(page, results, profile.id, "sheet:targets", "sheet");

    const ceiling = Math.round(open.viewportHeight * SHEET_MAX_SHARE) + 1;
    results.add(
      "sheet:ceiling",
      profile.id,
      open.ok && open.sheetHeight <= ceiling,
      open.ok ? `${open.sheetHeight}px of ${open.viewportHeight}px (max ${ceiling}px)` : "no sheet",
    );
    results.add(
      "sheet:map-band",
      profile.id,
      open.ok && open.band >= MIN_MAP_BAND && open.canvasVisible && open.canvasTop < open.sheetTop,
      open.ok
        ? `${open.band}px of map above the sheet (min ${MIN_MAP_BAND}px), canvas at ${open.canvasTop}px`
        : "no map",
    );
    // A quarter of the band is the floor: the bulletin is allowed to sit over the plate, but not to
    // leave the player a map they can see and cannot touch.
    const reachable = open.ok && open.mapShare >= 0.25 && Boolean(open.best) && open.pointerEvents !== "none";
    results.add(
      "sheet:map-reachable",
      profile.id,
      reachable,
      open.ok
        ? `${open.mapProbes}/${open.probes} probes over the map (${Math.round(open.mapShare * 100)}%), ` +
          `map at ${open.best ? `${open.best.x},${open.best.y} → ${open.best.hit}` : "no point"}, ` +
          `pointer-events: ${open.pointerEvents}` +
          (open.mapProbes === 0 && open.sample.length ? `, covering: ${open.sample.join(", ")}` : "")
        : "no map",
    );

    const drag = await dragOnMap(page, open.best);
    results.add(
      "sheet:map-interactive",
      profile.id,
      Boolean(drag) && drag.down >= 1 && drag.move >= 1,
      drag
        ? `drag on the map above the sheet: ${drag.down} pointerdown, ${drag.move} pointermove, ${drag.up} pointerup`
        : "no reachable point on the map to drag",
    );

    // Fold it back: the map takes the whole stage again and the grip is all that is left.
    await page.locator(".side-grip").click();
    await page.waitForFunction(() => !document.querySelector(".game .sidebar")?.classList.contains("is-sheet-open"));
    await sleep(400);
    const folded = await mapAndSheet(page);
    results.add(
      "sheet:folds",
      profile.id,
      folded.ok && !folded.open && folded.sheetHeight <= Math.max(64, folded.gripHeight + 8),
      folded.ok
        ? `folded to ${folded.sheetHeight}px (grip ${folded.gripHeight}px), map band ${folded.band}px`
        : "no sheet",
    );
    await checkOverflow(page, results, profile.id, "sheet:folded-overflow", "the folded sheet");

    // The production shell registers its service worker on load; a worker that never activates is
    // what turns the second visit into a stale page, and a CORS rejection is logged, not thrown.
    const worker = await page.evaluate(() =>
      Promise.race([
        navigator.serviceWorker?.ready.then((registration) => ({
          active: Boolean(registration.active),
          scope: registration.scope,
        })) ?? Promise.resolve({ active: false, scope: "" }),
        new Promise((done) => setTimeout(() => done({ active: false, scope: "", timedOut: true }), 8000)),
      ]),
    );
    results.add(
      "pwa:worker",
      profile.id,
      Boolean(worker.active),
      worker.active
        ? `service worker active in ${worker.scope}`
        : worker.timedOut
          ? "navigator.serviceWorker.ready never resolved"
          : "no activated service worker",
    );

    // Same-origin failures and anything the engine calls CORS. A 404 from the optional live news
    // desk is not one of them: the static server has no API route and the client keeps its local
    // bulletin by design, so that one request is excluded by name.
    // WebKit raises a pageerror for MapLibre's blob worker scripts once the page is controlled by
    // the production service worker — `…tp://127.0.0.1:<port>/<uuid> due to access control checks`,
    // one per worker, in landscape — while the map itself paints and `map:maplibre` passes on the
    // same profile. It is the engine's cross-origin check on a `blob:` URL created before the
    // worker claim, not anything this build serves. Narrow on purpose: a pageerror, on a WebKit
    // profile, carrying that phrase, about a loopback URL with a worker's UUID; the truncated
    // `ttp://` in the message is why the scheme is matched without its first letter. Every other
    // pageerror still fails the check.
    const webkitBlobWorker = (entry) =>
      profile.id.startsWith("wk") &&
      entry.kind === "pageerror" &&
      /due to access control checks/i.test(entry.text) &&
      /tp:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{8}-[0-9a-f]{4}-/i.test(entry.text);

    const quirk = errors.filter(webkitBlobWorker);
    const owned = errors.filter((entry) => {
      if (/\/api\/intel/.test(entry.text)) return false;
      if (webkitBlobWorker(entry)) return false;
      return entry.kind !== "console" || /cors|cross-origin|access-control|service.?worker/i.test(entry.text);
    });
    results.add(
      "console:clean",
      profile.id,
      owned.length === 0,
      owned.length === 0
        ? `${errors.length} console message(s), none same-origin or CORS${
            quirk.length ? ` (${quirk.length} WebKit blob-worker pageerror(s) ignored)` : ""
          }`
        : owned
            .slice(0, 4)
            .map((entry) => `${entry.kind}: ${entry.text.slice(0, 140)}`)
            .join(" · "),
    );
  } finally {
    await context.close();
  }
}

async function main() {
  if (!BUILD && !existsSync(join(DIST, "index.html"))) {
    throw new Error("dist/index.html is missing — run without --no-build, or build it first");
  }
  if (BUILD) await buildDist();
  if (!existsSync(join(DIST, "index.html"))) throw new Error("dist/index.html is missing after the build");

  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const server = await serveDist(port);
  console.log(`mobile-audit: serving dist/ at ${base}`);
  console.log(`mobile-audit: ${MATRIX.length} profiles — ${MATRIX.map((profile) => profile.label).join(", ")}`);

  const results = new Results(MATRIX);
  const engines = { webkit, chromium };
  const started = new Map();

  try {
    for (const profile of MATRIX) {
      process.stdout.write(`mobile-audit: ${profile.label} … `);
      let browser = started.get(profile.engine);
      if (!browser) {
        browser = await engines[profile.engine].launch({ headless: true });
        started.set(profile.engine, browser);
      }
      try {
        await auditProfile(results, browser, profile, base);
        const failed = results.order.filter((name) => results.get(name, profile.id)?.pass === false).length;
        console.log(failed === 0 ? "PASS" : `FAIL (${failed})`);
      } catch (error) {
        console.log("ERROR");
        results.fail("profile:run", profile.id, clean(error instanceof Error ? error.message : String(error)).slice(0, 300));
      }
    }
  } finally {
    for (const [engine, browser] of started) {
      await browser.close().catch(() => {});
      console.log(`mobile-audit: closed ${engine}`);
    }
    await new Promise((done) => server.close(done));
  }

  results.print();
  const failures = results.failures();
  const total = results.order.length * MATRIX.length;
  console.log("");
  console.log(`mobile-audit: ${total - failures.length}/${total} checks pass across ${MATRIX.length} profiles`);
  if (failures.length > 0) {
    console.log("");
    for (const failure of failures) {
      console.log(`FAIL ${failure.profile.id} · ${failure.name} — ${failure.detail}`);
    }
    console.log("");
    console.error(`mobile-audit: ${failures.length} failing check(s)`);
  }
  // A leaked browser or server handle must never keep the gate from returning its verdict.
  await sleep(100);
  process.exit(failures.length > 0 ? 1 : 0);
}

main().catch(async (error) => {
  console.error(`mobile-audit: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  process.exitCode = 1;
  await sleep(100);
  process.exit(1);
});
