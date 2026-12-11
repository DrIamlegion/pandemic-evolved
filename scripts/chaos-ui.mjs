#!/usr/bin/env node
/**
 * UI thrasher: the built app with a monkey on the controls.
 *
 * The contract gate proves the five screens look right when a calm player walks through them. This is
 * the other half: a storm of taps, double taps, speed changes, layer opens and closes, rotations and
 * mid-run reloads, on a desktop window and on a phone in both orientations, then the checks that say
 * the storm left nothing behind — no uncaught error, no sideways scroll, no second DNA label, no
 * overlay that cannot be dismissed, a HUD that still answers.
 *
 *   npm run chaos:ui                 build dist/ and thrash it
 *   npm run chaos:ui -- --no-build   thrash the dist/ already on disk
 *   npm run chaos:ui -- --actions=600 --profile=phone-portrait
 *
 * `dist/` is served over loopback exactly as `npm run test:mobile` serves it, so the service worker
 * and the production bundle are what gets thrashed. One failing check exits 1.
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { createServer as createPort } from "node:net";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
const SHOTS = join(ROOT, ".inspector-out", "chaos");

const argv = new Map();
for (const argument of process.argv.slice(2)) {
  const [key, value] = argument.replace(/^--/, "").split("=");
  argv.set(key, value ?? "1");
}
const BUILD = !argv.has("no-build");
const ACTIONS = Number(argv.get("actions") ?? 320);
const ONLY = argv.get("profile") ?? null;
const TIME_LIMIT = 10000;
const STEP_LIMIT = 5000;

// A live run, well past detection: awards on the plate, samples on the map, traits the rail can
// afford. `play=1` keeps the clock running, which is the state the monkey is here to break.
const FIXTURE = "/?seed=11&day=45&origin=usa&pathogen=bacteria&difficulty=normal&play=1";

const PROFILES = [
  { id: "desktop", label: "Chromium · 1440x900", viewport: { width: 1440, height: 900 }, touch: false },
  {
    id: "phone-portrait",
    label: "Chromium · phone 393x852 portrait",
    viewport: { width: 393, height: 852 },
    touch: true,
    mobile: true,
  },
  {
    id: "phone-landscape",
    label: "Chromium · phone 852x393 landscape",
    viewport: { width: 852, height: 393 },
    touch: true,
    mobile: true,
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

const clean = (text) => String(text ?? "").replace(/\s+/g, " ").trim().slice(0, 200);

/** The page's own button list, filtered to what a finger can see and press, then one pressed. */
async function press(page, counter, { double = false, pattern = null } = {}) {
  return page.evaluate(
    ({ tick, twice, filter }) => {
      const match = filter ? new RegExp(filter, "i") : null;
      const buttons = [...document.querySelectorAll("button")].filter((element) => {
        if (element.disabled || element.getAttribute("aria-disabled") === "true") return false;
        if (!match) {
          const rect = element.getBoundingClientRect();
          if (rect.width < 2 || rect.height < 2) return false;
          const style = getComputedStyle(element);
          if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0) return false;
          if (element.closest("[inert]")) return false;
          return true;
        }
        const label = `${element.getAttribute("aria-label") ?? ""} ${element.textContent ?? ""}`;
        return match.test(label);
      });
      if (!buttons.length) return null;
      const index = Math.abs(Math.imul(tick + 1, 2654435761)) % buttons.length;
      const element = buttons[index];
      const label = `${element.getAttribute("aria-label") ?? ""} ${element.textContent ?? ""}`;
      element.click();
      if (twice) element.click();
      return {
        label: label.replace(/\s+/g, " ").trim().slice(0, 60),
        customs: buttons.length,
      };
    },
    { tick: counter, twice: double, filter: pattern ? pattern.source : null },
  );
}

// The two layouts label the same clock differently — the classic HUD prints `1`, the theatre prints
// `×1` — so the chip is matched by the speed it selects, not by one layout's text. The click is
// dispatched on the element itself, and the answer names what happened to it, so a check that fails
// says whether the control is missing, ignores the press, or is covered by something.
async function speedChip(page, value) {
  // The classic HUD prints `0`–`3`, the theatre prints `❚❚`/`×1`–`×3`. Both are the same clock.
  const labels = value === 0 ? ["0", "×0", "❚❚"] : [String(value), `×${value}`];
  const found = await page.evaluate((wanted) => {
    const chips = [...document.querySelectorAll(".speed-btn")];
    const chip = chips.find((element) => wanted.includes(element.textContent?.trim() ?? ""));
    if (!chip) return { ok: false, reason: `no chip for ${wanted[0]}; chips: ${chips.map((element) => element.textContent?.trim()).join(",")}` };
    chip.click();
    return { ok: true };
  }, labels);
  if (!found.ok) return found;
  await sleep(120);
  return page.evaluate((wanted) => {
    const chips = [...document.querySelectorAll(".speed-btn")];
    const chip = chips.find((element) => wanted.includes(element.textContent?.trim() ?? ""));
    if (!chip) return { ok: false, reason: "the chip disappeared after the press" };
    const rect = chip.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    const covered = hit && !chip.contains(hit)
      ? `covered by ${hit.tagName.toLowerCase()}.${String(hit.className).split(" ")[0]}`
      : "uncovered";
    return {
      ok: chip.getAttribute("aria-pressed") === "true",
      reason: `aria-pressed=${chip.getAttribute("aria-pressed")}, ${covered}; chips ${chips
        .map((element) => `${element.textContent?.trim()}:${element.getAttribute("aria-pressed")}`)
        .join(" ")}`,
    };
  }, labels);
}

/** Get back into a running world: a reload lands on the fixture, which boots a live run. */
async function ensureWorld(page, base) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (await page.locator(".game").count().catch(() => 0)) return true;
    await page.goto(`${base}${FIXTURE}`, { waitUntil: "domcontentloaded", timeout: STEP_LIMIT }).catch(() => {});
    await page.waitForSelector(".game", { state: "attached", timeout: STEP_LIMIT }).catch(() => {});
    await sleep(250);
  }
  return page.locator(".game").count().then((count) => count > 0).catch(() => false);
}

async function dismissLayers(page) {
  await page.keyboard.press("Escape").catch(() => {});
  await sleep(60);
  await page.keyboard.press("Escape").catch(() => {});
  await sleep(60);
  await press(page, 7, { pattern: /close|dismiss|skip|back|got it|continue/i });
  await sleep(120);
}

async function thrash(page, base, profile, index) {
  let counter = index * 7919;
  let action = 0;
  while (action < ACTIONS) {
    action += 1;
    counter += 1;
    const roll = (counter * 2654435761) % 1000;
    const began = Date.now();
    try {
      if (!(await page.locator(".game").count())) {
        await ensureWorld(page, base);
        continue;
      }
      if (roll < 380) {
        // A tap, sometimes a double tap on the same control.
        await press(page, counter, { double: roll < 120 });
        await sleep(25);
      } else if (roll < 480) {
        // The genome rail and the response buttons: buy, fund, incubate, in a burst.
        for (let burst = 0; burst < 4; burst += 1) {
          const hit = await press(page, counter + burst, {
            pattern: /evolve|dna|fund|lab|rollout|lockdown|incubat|devolve|operation|advance|spend/i,
          });
          counter += 1;
          if (!hit) break;
          await sleep(15);
        }
      } else if (roll < 570) {
        // The map: bubbles, samples and regions all listen for a click there. Read the box in one
        // evaluate rather than waiting on a locator, which would sit out a 10s timeout whenever a
        // layer covers the map.
        const box = await page
          .evaluate(() => {
            const surface = document.querySelector(".game .map-svg");
            if (!surface) return null;
            const rect = surface.getBoundingClientRect();
            return rect.width > 4 && rect.height > 4
              ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
              : null;
          })
          .catch(() => null);
        if (box) {
          const x = box.x + box.width * (0.2 + ((counter * 37) % 60) / 100);
          const y = box.y + box.height * (0.2 + ((counter * 53) % 60) / 100);
          if (profile.touch) await page.touchscreen.tap(x, y).catch(() => {});
          else await page.mouse.click(x, y);
        }
        await sleep(20);
      } else if (roll < 650) {
        const keys = ["Escape", "?", "l", "e", "1", "2", "3", "0", "Escape", "m"];
        await page.keyboard.press(keys[(counter * 7) % keys.length]).catch(() => {});
        await sleep(20);
      } else if (roll < 720) {
        await press(page, counter, { pattern: /lab|case|dossier|manual|tutorial|bug|help|status|actions|region/i });
        await sleep(40);
        await press(page, counter, { pattern: /case|dossier|manual|bug|close|back/i });
        await sleep(30);
      } else if (roll < 780) {
        await speedChip(page, (counter * 3) % 4).catch(() => false);
      } else if (roll < 830 && profile.touch) {
        // The rotation itself: the same tab, the other orientation.
        const swapped = { width: profile.viewport.height, height: profile.viewport.width };
        await page.setViewportSize(swapped).catch(() => {});
        await sleep(90);
        await page.setViewportSize(profile.viewport).catch(() => {});
        await sleep(90);
      } else if (roll < 860) {
        // A reload mid-run: the save is either good enough to resume or the setup screen is honest.
        await page.reload({ waitUntil: "domcontentloaded", timeout: STEP_LIMIT }).catch(() => {});
        await sleep(200);
        await page.waitForSelector(".game, .start", { state: "attached", timeout: STEP_LIMIT }).catch(() => {});
        if (await page.locator(".start").count().catch(() => 0)) {
          await press(page, counter, { pattern: /begin|start|outbreak|infect|play/i });
          await sleep(300);
        }
        await ensureWorld(page, base);
      } else if (roll < 880) {
        // Every layer, opened and closed in a burst: the manual, the tutorial, the report card, the
        // dossier and the lab. A layer that cannot be backed out of is the bug this is looking for.
        const steps = [
          () => page.keyboard.press("?"),
          () => page.keyboard.press("Escape"),
          () => press(page, counter + 1, { pattern: /tutorial/i }),
          () => page.keyboard.press("Escape"),
          () => press(page, counter + 2, { pattern: /report a bug|^bug|bug report/i }),
          () => page.keyboard.press("Escape"),
          () => press(page, counter + 3, { pattern: /dossier|case ?file|casefile/i }),
          () => page.keyboard.press("Escape"),
          () => page.keyboard.press("l"),
          () => page.keyboard.press("Escape"),
        ];
        for (const step of steps) {
          await step().catch(() => {});
          await sleep(15);
        }
      } else if (roll < 900) {
        await page.keyboard.press("Shift+L").catch(() => {});
        await sleep(40);
      } else {
        await sleep(30);
      }
    } catch (error) {
      return { action, error: clean(error instanceof Error ? error.message : error) };
    }
    const spent = Date.now() - began;
    if (spent > 500) console.log(`\n  slow action ${action}: ${spent}ms (bucket ${Math.floor(roll / 100)})`);
    if (action % 25 === 0) process.stdout.write(`  ${action}`);
  }
  return { action, error: null };
}

async function auditProfile(browser, profile, base) {
  const context = await browser.newContext({
    viewport: profile.viewport,
    screen: profile.viewport,
    isMobile: Boolean(profile.mobile),
    hasTouch: Boolean(profile.touch),
    deviceScaleFactor: profile.touch ? 3 : 1,
    userAgent: profile.mobile
      ? "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36"
      : undefined,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(TIME_LIMIT);
  // The bug report and the end-screen share buttons fall back to `window.prompt` for copy. A native
  // dialog blocks every later call until it is answered, so the monkey dismisses them the way a
  // player who did not want to copy would.
  page.on("dialog", (dialog) => dialog.dismiss().catch(() => {}));

  const errors = [];
  const external = [];
  const note = (kind, text) => {
    const line = clean(text);
    if (line) errors.push({ kind, text: line });
  };
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    const source = message.location().url ?? "";
    // The text of "Failed to load resource: … 500" carries no URL; the message's own location does.
    // The audit owns what it serves, so a tile or CDN host answering 500 is counted apart instead of
    // failing the gate — the same rule `requestfailed` and the phone audit already follow. Every
    // script error, and every resource error on the loopback server, still fails it.
    if (source && !source.startsWith(base) && /failed to load resource/i.test(text)) {
      external.push(clean(`${text} — ${source}`));
      return;
    }
    note("console", source ? `${text} (${source})` : text);
  });
  page.on("pageerror", (error) => note("pageerror", error.message));
  page.on("requestfailed", (request) => {
    if (!request.url().startsWith(base)) return;
    const failure = request.failure()?.errorText ?? "failed";
    // A reload or a rotation cancels whatever the document had in flight — usually the MapLibre
    // worker. An aborted request is the navigation doing its job, not the app failing.
    if (failure.includes("ERR_ABORTED")) return;
    note("request", `${failure} ${request.url()}`);
  });
  page.on("response", (response) => {
    if (!response.url().startsWith(base) || response.status() < 400) return;
    note("http", `HTTP ${response.status()} ${response.url()}`);
  });

  const result = { profile, errors, checks: [], storm: null, shot: null };
  const check = (name, pass, detail) => result.checks.push({ name, pass, detail });

  try {
    await page.goto(`${base}${FIXTURE}`, { waitUntil: "domcontentloaded", timeout: TIME_LIMIT });
    await page.waitForSelector(".game", { state: "attached", timeout: TIME_LIMIT });
    await page.evaluate(() => document.fonts.ready.then(() => true)).catch(() => {});
    await sleep(300);
    await dismissLayers(page);

    const storm = await thrash(page, base, profile, 1);
    result.storm = storm;
    check("storm:ran", storm.error === null, storm.error ?? `${storm.action} actions dispatched`);

    // ---- after the storm ---------------------------------------------------------------------
    await ensureWorld(page, base);
    await dismissLayers(page);
    await sleep(200);

    const overflow = await page.evaluate(() => {
      const root = document.scrollingElement ?? document.documentElement;
      return { scrollWidth: root.scrollWidth, clientWidth: document.documentElement.clientWidth };
    });
    check(
      "hud:overflow",
      overflow.scrollWidth <= overflow.clientWidth + 1,
      `scrollWidth ${overflow.scrollWidth}px vs clientWidth ${overflow.clientWidth}px`,
    );

    const dnaLabels = await page.evaluate(() => (document.body.innerText.match(/\[DNA \+/g) ?? []).length);
    check("hud:one-dna-label", dnaLabels <= 1, `${dnaLabels} "[DNA +" string(s) in the document`);

    const dialogs = await page.evaluate(() =>
      [...document.querySelectorAll('[role="dialog"], [aria-modal="true"]')].filter((element) => {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== "hidden";
      }).length,
    );
    check("hud:no-stuck-overlay", dialogs === 0, `${dialogs} visible dialog(s) after Escape`);

    // On a phone the clock lives in the orders sheet, which starts folded to its grip: opening it is
    // what a player does before touching the speed chips, so the check does the same.
    const sheet = page.locator(".game .sidebar");
    const sheetOpen = () => page.evaluate(() => Boolean(document.querySelector(".game .sidebar")?.classList.contains("is-sheet-open")));
    const grip = page.locator(".side-grip");
    if ((await grip.count().catch(() => 0)) > 0 && !(await sheetOpen().catch(() => false))) {
      await grip.first().click({ timeout: 2000 }).catch(() => {});
      await sleep(250);
    }
    let responsive = { ok: false, reason: "the check did not run" };
    try {
      responsive = await speedChip(page, 1);
      if (responsive.ok) responsive = await speedChip(page, 0);
    } catch (error) {
      responsive = { ok: false, reason: clean(error instanceof Error ? error.message : error) };
    }
    if ((await grip.count().catch(() => 0)) > 0 && (await sheetOpen().catch(() => false))) {
      await grip.first().click({ timeout: 2000 }).catch(() => {});
      await sleep(250);
    }
    check(
      "hud:speed-responsive",
      responsive.ok,
      responsive.ok ? "speed 1 and pause answered after the storm" : responsive.reason,
    );

    const reachable = await page.evaluate(() => {
      const surface = document.querySelector(".game .map-svg");
      if (!surface) return "no map surface";
      const box = surface.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      if (!hit) return "nothing at the map's centre";
      return surface.contains(hit) ? null : `the map's centre is covered by ${hit.tagName.toLowerCase()}.${String(hit.className).split(" ")[0]}`;
    });
    check("hud:map-reachable", reachable === null, reachable ?? "the centre of the map takes the pointer");

    const owned = errors.filter((entry) => !/\/api\/intel/.test(entry.text));
    check(
      "console:clean",
      owned.length === 0,
      owned.length === 0
        ? `${errors.length} console message(s), none an error${
            external.length ? ` (${external.length} external resource error(s) ignored: ${external[0]})` : ""
          }`
        : owned.slice(0, 4).map((entry) => `${entry.kind}: ${entry.text}`).join(" · "),
    );

    if (result.checks.some((entry) => !entry.pass)) {
      await mkdir(SHOTS, { recursive: true }).catch(() => {});
      const path = join(SHOTS, `${profile.id}.png`);
      await page.screenshot({ path, fullPage: false }).catch(() => {});
      result.shot = path;
    }
  } finally {
    await context.close();
  }
  return result;
}

async function main() {
  if (BUILD) {
    console.log("chaos-ui: building dist/ (npm run build)");
    const { code, log } = await run("npm run build");
    if (code !== 0) throw new Error(`npm run build exited with ${code}\n${log.trim().slice(-4000)}`);
  }
  if (!existsSync(join(DIST, "index.html"))) throw new Error("dist/index.html is missing — run without --no-build");

  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const server = await serveDist(port);
  const profiles = ONLY ? PROFILES.filter((profile) => profile.id === ONLY) : PROFILES;
  if (!profiles.length) throw new Error(`unknown profile ${ONLY}; one of ${PROFILES.map((p) => p.id).join(", ")}`);
  console.log(`chaos-ui: serving dist/ at ${base}`);
  console.log(`chaos-ui: ${profiles.length} profile(s), ${ACTIONS} actions each`);

  const browser = await chromium.launch({ headless: true });
  const results = [];
  try {
    for (const profile of profiles) {
      process.stdout.write(`chaos-ui: ${profile.label} … `);
      const result = await auditProfile(browser, profile, base);
      results.push(result);
      const failed = result.checks.filter((entry) => !entry.pass).length;
      console.log(failed === 0 ? "PASS" : `FAIL (${failed})`);
    }
  } finally {
    await browser.close().catch(() => {});
    await new Promise((done) => server.close(done));
  }

  const failures = results.flatMap((result) =>
    result.checks.filter((entry) => !entry.pass).map((entry) => ({ ...entry, profile: result.profile, shot: result.shot })),
  );
  const total = results.reduce((sum, result) => sum + result.checks.length, 0);
  console.log("");
  for (const result of results) {
    console.log(`${result.profile.id}:`);
    for (const entry of result.checks) {
      console.log(`  ${entry.pass ? "PASS" : "FAIL"}  ${entry.name.padEnd(22)} ${entry.detail}`);
    }
    if (result.storm) console.log(`        storm                ${result.storm.action} action(s)`);
  }
  console.log("");
  console.log(`chaos-ui: ${total - failures.length}/${total} checks pass across ${results.length} profile(s)`);
  if (failures.length > 0) {
    console.log("");
    for (const failure of failures) {
      console.log(`FAIL ${failure.profile.id} · ${failure.name} — ${failure.detail}${failure.shot ? ` (screenshot ${failure.shot})` : ""}`);
    }
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(`chaos-ui: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  process.exit(1);
});
