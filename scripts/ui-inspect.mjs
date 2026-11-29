#!/usr/bin/env node
/**
 * Headless UI inspection for the five screens.
 *
 * Starts the Vite dev server on a free loopback port, drives the installed Chrome/Chromium over
 * the DevTools protocol, opens each screen at 1440×900 and runs the same contract the in-browser
 * toolbar runs (`src/dev/uiContract.ts`, served by Vite as a module). A screenshot per screen and
 * a Markdown verdict land in `.inspector-out/`.
 *
 * The shell is measured where it is told to live: `--layout=open` pins the theatre (a full-bleed
 * map at 1920×911 with the rail deliberately absent) and `--layout=classic` — the default, and
 * what `npm run ui:gate` runs — measures every check of the panelled stage. The layout the run
 * asked for is pinned before the first render and verified afterwards, so a screen measured in
 * the wrong shell can never report a green verdict.
 *
 * No browser library is installed: Node's own WebSocket talks to CDP, and the browser is the one
 * already on the machine (`CHROME_PATH` overrides the search). That keeps `npm run check` from
 * downloading a second copy of Chromium, and means the run measures the same engine the player
 * uses. A failure exits non-zero: the check is a gate, not a report.
 */

import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, ".inspector-out");

// The contract owns the screen list as well as the checks: a screen cannot be inspected against
// one set of requirements and gated against another.
const CONTRACT = JSON.parse(readFileSync(join(ROOT, "ui-contract.json"), "utf8"));
const GATE = process.argv.includes("--gate");
// The theatre fills the window with the map; the classic shell is measured at the contract's size.
const LAYOUT_ARG = process.argv.find((arg) => arg.startsWith("--layout="))?.split("=")[1] ?? "classic";
const LAYOUT = LAYOUT_ARG === "open" || LAYOUT_ARG === "theatre" ? "open" : "classic";
const VIEWPORT = LAYOUT === "open" ? { width: 1920, height: 911 } : CONTRACT.viewport;
const LAYOUT_LABEL = LAYOUT === "open" ? "THEATRE" : "CLASSIC";
const SCREENS = Object.entries(CONTRACT.screens).map(([id, screen]) => ({
  id,
  label: screen.label,
  wait: screen.wait,
  // The theatre has no rail, so its screens mount on the chrome instead of the side tabs.
  waitOpen: screen.waitOpen ?? screen.wait,
  path: screen.path,
}));

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function freePort() {
  return new Promise((done, fail) => {
    const server = createServer();
    server.unref();
    server.on("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => done(port));
    });
  });
}

async function waitForHttp(url, timeoutMs) {
  const end = Date.now() + timeoutMs;
  let last = "";
  while (Date.now() < end) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
      if (response.ok) return true;
      last = `HTTP ${response.status}`;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    await sleep(150);
  }
  throw new Error(`the dev server never answered at ${url} (${last})`);
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    process.platform === "win32"
      ? [
          "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
          "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
          "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
          "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
        ]
      : [],
    process.platform === "darwin"
      ? [
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
          "/Applications/Chromium.app/Contents/MacOS/Chromium",
          "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        ]
      : [],
    process.platform === "linux"
      ? ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge"]
      : [],
  ];
  return candidates.flat().filter(Boolean).find((path) => existsSync(path)) ?? null;
}

function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    return;
  }
  child.kill("SIGTERM");
}

async function startVite(port) {
  const vite = join(ROOT, "node_modules", "vite", "bin", "vite.js");
  if (!existsSync(vite)) throw new Error("vite is not installed — run npm install first");
  const child = spawn(process.execPath, [vite, "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
    cwd: ROOT,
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
  child.on("exit", (code) => {
    if (code !== null && code !== 0) log += `\nvite exited with ${code}`;
  });
  try {
    await waitForHttp(`http://127.0.0.1:${port}/`, 30000);
  } catch (error) {
    killTree(child);
    throw new Error(`${error.message}\n${log.trim()}`);
  }
  return { child, log: () => log };
}

async function startChrome() {
  const executable = findChrome();
  if (!executable) {
    throw new Error(
      "No Chromium browser found. Install Chrome or Edge, or point CHROME_PATH at a Chromium binary.",
    );
  }
  const profile = await mkdtemp(join(tmpdir(), "pandemic-ui-"));
  const child = spawn(
    executable,
    [
      "--headless=new",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-background-networking",
      "--hide-scrollbars",
      "--force-device-scale-factor=1",
      `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
      `--user-data-dir=${profile}`,
      "--remote-debugging-port=0",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr += String(chunk);
  });

  const portFile = join(profile, "DevToolsActivePort");
  const end = Date.now() + 25000;
  while (Date.now() < end) {
    if (existsSync(portFile)) {
      const [line] = (await readFile(portFile, "utf8")).split("\n");
      const port = Number(line);
      if (Number.isFinite(port) && port > 0) return { child, port, profile };
    }
    if (child.exitCode !== null) break;
    await sleep(100);
  }
  killTree(child);
  throw new Error(`Chrome did not open a debugging port.\n${stderr.trim()}`);
}

class Cdp {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    socket.addEventListener("message", (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!message.id) return;
      const entry = this.pending.get(message.id);
      if (!entry) return;
      this.pending.delete(message.id);
      if (message.error) entry.reject(new Error(`${entry.method}: ${message.error.message}`));
      else entry.resolve(message.result ?? {});
    });
    socket.addEventListener("close", () => {
      for (const [id, entry] of this.pending) {
        this.pending.delete(id);
        entry.reject(new Error(`${entry.method}: the tab closed`));
      }
    });
  }

  static async connect(url) {
    const socket = new WebSocket(url);
    await new Promise((done, fail) => {
      const timer = setTimeout(() => fail(new Error("CDP socket did not open")), 10000);
      socket.addEventListener(
        "open",
        () => {
          clearTimeout(timer);
          done();
        },
        { once: true },
      );
      socket.addEventListener(
        "error",
        () => {
          clearTimeout(timer);
          fail(new Error("CDP socket error"));
        },
        { once: true },
      );
    });
    return new Cdp(socket);
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((done, fail) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        fail(new Error(`${method}: timed out`));
      }, 30000);
      this.pending.set(id, {
        method,
        resolve: (value) => {
          clearTimeout(timer);
          done(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          fail(error);
        },
      });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    try {
      this.socket.close();
    } catch {
      // already closed
    }
  }
}

async function evaluate(cdp, expression, { awaitPromise = false } = {}) {
  const result = await cdp.send("Runtime.evaluate", {
    expression,
    awaitPromise,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    const description =
      result.exceptionDetails.exception?.description ?? result.exceptionDetails.text ?? "evaluation failed";
    throw new Error(description);
  }
  return result.result.value;
}

async function waitForSelector(cdp, selector, timeoutMs) {
  const end = Date.now() + timeoutMs;
  const expression = `Boolean(document.querySelector(${JSON.stringify(selector)}))`;
  while (Date.now() < end) {
    try {
      if (await evaluate(cdp, expression)) return true;
    } catch {
      // The execution context is replaced while the document navigates; ask again.
    }
    await sleep(120);
  }
  return false;
}

async function newTarget(port) {
  const response = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" });
  if (!response.ok) throw new Error(`Chrome refused a new tab: HTTP ${response.status}`);
  return response.json();
}

async function closeTarget(port, id) {
  try {
    await fetch(`http://127.0.0.1:${port}/json/close/${id}`);
  } catch {
    // The tab is closed by the browser teardown if this races it.
  }
}

// Chrome forks after launch, so the spawned pid can exit while the real browser keeps running;
// killing that pid then does nothing. Ask the browser itself to close first, bounded, and let the
// caller's tree kill be the fallback.
async function closeBrowser(port) {
  const closed = (async () => {
    try {
      const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
      if (!version.webSocketDebuggerUrl) return;
      const cdp = await Cdp.connect(version.webSocketDebuggerUrl);
      await cdp.send("Browser.close").catch(() => {});
      cdp.close();
    } catch {
      // Already gone, or the socket closed as the browser went down.
    }
  })();
  await Promise.race([closed, sleep(2500)]);
}

async function inspectScreen(port, base, screen) {
  const target = await newTarget(port);
  const cdp = await Cdp.connect(target.webSocketDebuggerUrl);
  try {
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: VIEWPORT.width,
      height: VIEWPORT.height,
      screenWidth: VIEWPORT.width,
      screenHeight: VIEWPORT.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    // The shell is pinned before the app reads it: the classic stage owns the rail and the
    // legend, the theatre owns a full-bleed map and no rail at all.
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `try { localStorage.setItem("pandemic.layout", ${JSON.stringify(LAYOUT)}); } catch (error) {}`,
    });
    await cdp.send("Page.navigate", { url: `${base}${screen.path}` });

    const waitSelector = LAYOUT === "open" ? screen.waitOpen : screen.wait;
    if (!(await waitForSelector(cdp, waitSelector, 25000))) {
      const body = await evaluate(cdp, "document.body ? document.body.innerText.slice(0, 240) : ''").catch(() => "");
      throw new Error(
        `the ${screen.label} screen never mounted (waiting for ${waitSelector}); body reads: ${String(body)
          .replace(/\s+/g, " ")
          .slice(0, 180)}`,
      );
    }

    // The fonts settle the fixed-width labels; the wait is a bound, not a guess at a build time.
    await evaluate(cdp, "document.fonts.ready.then(() => true)", { awaitPromise: true }).catch(() => {});
    await sleep(250);

    // The contract reads the orders where they live. The toolbar never switches a room; the
    // headless run may, because nobody is reading it.
    await evaluate(
      cdp,
      `(() => {
        const tab = [...document.querySelectorAll(".side-tab")].find((button) => (button.textContent ?? "").trim() === "Actions");
        if (tab && tab.getAttribute("aria-selected") !== "true") tab.click();
        return true;
      })()`,
    );
    await sleep(250);

    const report = await evaluate(
      cdp,
      'import("/src/dev/uiContract.ts").then((module) => module.inspectScreen())',
      { awaitPromise: true },
    );

    const checks = report.checks;
    if (report.screen !== screen.id) {
      checks.push({
        id: "screen.expected",
        label: "the requested screen is the one mounted",
        pass: false,
        detail: `expected ${screen.id}, found ${report.screen}`,
      });
    }
    // The pinned shell is part of the verdict on the screens that own one: the rail checks are
    // only meaningful in classic, so a theatre that mounted by accident must not pass as a
    // classic world (or the other way). Start, lab and the result card have no shell of their own.
    if (report.screen.startsWith("world") && report.layout !== LAYOUT) {
      checks.push({
        id: "layout.active",
        label: `the ${LAYOUT_LABEL} layout is the shell that mounted`,
        pass: false,
        detail: `asked for ${LAYOUT}, measured ${report.layout}`,
        file: "src/App.tsx",
        selector: ".game-open",
        current: report.layout,
        expected: LAYOUT,
        fix: "read pandemic.layout from localStorage in App's layout state, and keep the pinned value stable across the first render",
      });
    }
    const fails = checks.filter((check) => !check.pass).map((check) => `${check.id}: ${check.detail}`);
    const passed = checks.filter((check) => check.pass && !check.skipped).length;
    const skipped = checks.filter((check) => check.skipped).length;
    const final = {
      ...report,
      checks,
      fails,
      pass: fails.length === 0,
      summary: { total: checks.length, passed, failed: fails.length, skipped },
    };

    const shot = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true });
    const shotPath = join(OUT, `${screen.id}.png`);
    const bytes = Buffer.from(shot.data, "base64");
    await writeFile(shotPath, bytes);
    if (bytes.length < 2000) {
      final.checks.push({
        id: "screenshot.captured",
        label: "the screen produced a real screenshot",
        pass: false,
        detail: `${bytes.length} bytes`,
      });
      final.fails = final.checks.filter((check) => !check.pass).map((check) => `${check.id}: ${check.detail}`);
      final.pass = final.fails.length === 0;
      final.summary = {
        total: final.checks.length,
        passed: final.checks.filter((check) => check.pass && !check.skipped).length,
        failed: final.fails.length,
        skipped: final.checks.filter((check) => check.skipped).length,
      };
    }

    return { screen, report: final, screenshot: `${screen.id}.png`, bytes: bytes.length, pass: final.pass };
  } finally {
    cdp.close();
    await closeTarget(port, target.id);
  }
}

const pipeEscape = (text) => String(text).replace(/\|/g, "\\|").replace(/\n/g, " ");

function screenMarkdown(result) {
  const { screen, report, screenshot } = result;
  const lines = [];
  lines.push(`## ${screen.label} — ${result.pass ? "PASS" : "FAIL"}`);
  lines.push("");
  lines.push(`- route: \`${screen.path}\``);
  lines.push(
    `- screen: \`${report.screen}\` · layout ${report.layout} · viewport ${report.viewport.width}×${report.viewport.height} @${report.viewport.dpr}x`,
  );
  lines.push(
    `- checks: ${report.summary.passed} passed · ${report.summary.failed} failed · ${report.summary.skipped} skipped`,
  );
  lines.push(`- screenshot: [\`${screenshot}\`](${screenshot}) (${Math.round(result.bytes / 1024)} kB)`);
  if (report.fails.length > 0) {
    lines.push("");
    lines.push("**FAIL lines**");
    for (const fail of report.fails) lines.push(`- \`${fail}\``);
  }
  lines.push("");
  lines.push("| check | result | detail |");
  lines.push("| --- | --- | --- |");
  for (const check of report.checks) {
    lines.push(
      `| \`${check.id}\` — ${pipeEscape(check.label)} | ${check.skipped ? "SKIP" : check.pass ? "PASS" : "**FAIL**"} | ${pipeEscape(check.detail)} |`,
    );
  }
  lines.push("");
  lines.push("| box | rect | visible |");
  lines.push("| --- | --- | --- |");
  for (const box of report.boxes) {
    lines.push(
      `| \`${box.selector}\` | ${box.rect ? `${box.rect.width}×${box.rect.height} at ${box.rect.x},${box.rect.y}` : "absent"} | ${box.visible ? "yes" : "no"} |`,
    );
  }
  lines.push("");
  lines.push(`![${screen.label}](${screenshot})`);
  lines.push("");
  return lines.join("\n");
}

function indexMarkdown(results, meta) {
  const passed = results.filter((result) => result.pass).length;
  const lines = [];
  lines.push("# UI inspection report");
  lines.push("");
  lines.push(`- generated: ${meta.generated}`);
  lines.push(`- layout: ${meta.layout} · viewport: ${VIEWPORT.width}×${VIEWPORT.height} @1x`);
  lines.push(`- dev server: ${meta.base}`);
  lines.push(`- browser: \`${meta.browser}\``);
  lines.push(`- screens: ${passed}/${results.length} PASS`);
  lines.push("");
  lines.push("| screen | status | checks | screenshot |");
  lines.push("| --- | --- | --- | --- |");
  for (const result of results) {
    const summary = result.error
      ? "error"
      : `${result.report.summary.passed}/${result.report.summary.total} passed, ${result.report.summary.failed} failed, ${result.report.summary.skipped} skipped`;
    lines.push(
      `| ${result.screen.label} | ${result.pass ? "PASS" : "**FAIL**"} | ${summary} | ${result.error ? "—" : `[\`${result.screen.id}.png\`](${result.screen.id}.png)`} |`,
    );
  }
  lines.push("");
  for (const result of results) {
    if (result.error) {
      lines.push(`## ${result.screen.label} — FAIL`);
      lines.push("");
      lines.push("```");
      lines.push(result.error);
      lines.push("```");
      lines.push("");
      continue;
    }
    lines.push(screenMarkdown(result));
  }
  lines.push("---");
  lines.push("");
  lines.push("Run `npm run ui:gate` after a UI change. The in-browser controller (`?inspect=1` or Ctrl+Shift+I)");
  lines.push("runs the same checks, can pick and edit any element live, and writes the fix order.");
  lines.push("");
  return lines.join("\n");
}

function fixesMarkdown(results) {
  const failed = results.flatMap((result) =>
    result.error
      ? [{ screen: result.screen, error: result.error }]
      : result.report.checks.filter((check) => !check.pass).map((check) => ({ screen: result.screen, check })),
  );
  const lines = ["# UI fix order", "", `- generated: ${new Date().toISOString()}`];
  lines.push(`- contract: \`ui-contract.json\` v${CONTRACT.version}`);
  lines.push(`- failures: ${failed.length}`, "");
  if (failed.length === 0) {
    lines.push("Every screen satisfies the contract. Nothing to repair.");
    return lines.join("\n");
  }
  let index = 0;
  for (const entry of failed) {
    if (entry.error) {
      lines.push(`## ${entry.screen.label} — RUNTIME ERROR`);
      lines.push("", "```", entry.error, "```", "");
      continue;
    }
    index += 1;
    lines.push(`${index}. **${entry.check.id}** — ${entry.check.label}`);
    lines.push(`   - screen: ${entry.screen.label}`);
    lines.push(`   - file: \`${entry.check.file}\``);
    lines.push(`   - selector: \`${entry.check.selector}\``);
    lines.push(`   - current: ${entry.check.current}`);
    lines.push(`   - expected: ${entry.check.expected}`);
    lines.push(`   - fix: ${entry.check.fix}`);
    if (entry.check.apply) {
      lines.push(
        `   - apply: \`${entry.check.apply.selector} { ${entry.check.apply.declarations.map((d) => `${d.property}: ${d.value};`).join(" ")} }\``,
      );
    }
    lines.push("");
  }
  return lines.join("\n");
}

// The gate's output for an agent, not a person: every failure becomes one numbered task with the
// file, selector, current/expected value and an exact CSS edit where the contract has one.
function fixPromptMarkdown(results) {
  const failed = results.flatMap((result) =>
    result.error
      ? [{ screen: result.screen, error: result.error }]
      : result.report.checks.filter((check) => !check.pass).map((check) => ({ screen: result.screen, check })),
  );
  const passed = results.filter((result) => result.pass).length;
  const lines = [
    "# UI repair prompt",
    "",
    "You are a CLI coding agent in this repository. Repair the UI until `npm run ui:gate` prints `5/5 screens pass`.",
    "`ui-contract.json` is the source of truth: do not weaken a check, and do not change simulation constants or the balance gate.",
    "",
    `- generated: ${new Date().toISOString()}`,
    `- contract: \`ui-contract.json\` v${CONTRACT.version} · viewport ${VIEWPORT.width}×${VIEWPORT.height}`,
    `- screens: ${passed}/${results.length} PASS · ${failed.length} failing check(s)`,
    "",
  ];
  if (failed.length === 0) {
    lines.push("No failing checks. Nothing to repair.");
    return lines.join("\n");
  }
  lines.push("## Tasks", "");
  let index = 0;
  for (const entry of failed) {
    index += 1;
    if (entry.error) {
      lines.push(`### ${index}. ${entry.screen.label} — the screen did not mount`);
      lines.push("");
      lines.push("The inspector could not measure this route. Fix the runtime error first:");
      lines.push("", "```", entry.error, "```");
      lines.push("", `Route: \`${entry.screen.path}\``, "");
      continue;
    }
    const { check } = entry;
    lines.push(`### ${index}. \`${check.id}\` — ${check.label}`);
    lines.push("");
    lines.push(`- screen: ${entry.screen.label} (\`${entry.screen.path}\`)`);
    lines.push(`- file: \`${check.file}\``);
    lines.push(`- selector: \`${check.selector}\``);
    lines.push(`- current: ${check.current}`);
    lines.push(`- expected: ${check.expected}`);
    lines.push(`- requested change: ${check.fix}`);
    if (check.apply) {
      lines.push("- exact edit (apply in the named file):", "", "```css");
      lines.push(`${check.apply.selector} {`);
      for (const declaration of check.apply.declarations) lines.push(`  ${declaration.property}: ${declaration.value};`);
      lines.push("}", "```");
    } else {
      lines.push(`- exact edit: no mechanical patch in the contract; apply the requested change at the selector in \`${check.file}\`.`);
    }
    lines.push("");
  }
  lines.push("## Done when", "");
  lines.push("- `npm run ui:gate` prints `5/5 screens pass` and exits 0.");
  lines.push("- `npm run build` passes.");
  lines.push("");
  return lines.join("\n");
}

async function main() {
  await mkdir(OUT, { recursive: true });
  for (const screen of SCREENS) await rm(join(OUT, `${screen.id}.png`), { force: true });

  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  console.log(`ui-inspect: starting the dev server on ${base}`);
  const vite = await startVite(port);
  let chrome = null;
  const results = [];

  try {
    chrome = await startChrome();
    console.log(`ui-inspect: driving Chromium on port ${chrome.port} at ${VIEWPORT.width}×${VIEWPORT.height}`);

    for (const screen of SCREENS) {
      process.stdout.write(`ui-inspect: ${screen.label} … `);
      try {
        const result = await inspectScreen(chrome.port, base, screen);
        results.push(result);
        const shell = result.report.layout.toUpperCase();
        const skipped = result.report.summary.skipped;
        console.log(
          result.pass
            ? `PASS · ${shell}${skipped > 0 ? ` (${skipped} not applicable here)` : ""}`
            : `FAIL (${result.report.summary.failed})\n  shell ${shell}${skipped > 0 ? `, ${skipped} check(s) not applicable in this layout` : ""}`,
        );
        for (const check of result.report.checks.filter((entry) => !entry.pass)) {
          console.log(`  FAIL ${check.id} — ${check.label}`);
          console.log(`       file     ${check.file}`);
          console.log(`       selector ${check.selector}`);
          console.log(`       current  ${check.current}`);
          console.log(`       expected ${check.expected}`);
          console.log(`       fix      ${check.fix}`);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        results.push({ screen, pass: false, error: message });
        console.log(`ERROR\n  ${message}`);
      }
    }
  } finally {
    if (chrome) {
      await closeBrowser(chrome.port);
      killTree(chrome.child);
      await sleep(250);
      await rm(chrome.profile, { recursive: true, force: true }).catch(() => {});
    }
    killTree(vite.child);
  }

  const failures = results.filter((result) => !result.pass).length;
  const report = indexMarkdown(results, {
    generated: new Date().toISOString(),
    base,
    browser: findChrome() ?? "unknown",
    layout: LAYOUT_LABEL,
  });
  await writeFile(join(OUT, "ui-inspection-report.md"), report);
  await writeFile(join(OUT, "ui-fixes.md"), fixesMarkdown(results));
  await writeFile(join(OUT, "fix-prompt.md"), fixPromptMarkdown(results));

  const passed = results.length - failures;
  console.log(`${GATE ? "ui-gate" : "ui-inspect"}: ${passed}/${results.length} screens pass`);
  console.log(`${GATE ? "ui-gate" : "ui-inspect"}: report at .inspector-out/ui-inspection-report.md`);
  if (failures > 0) {
    console.error(
      `${GATE ? "ui-gate" : "ui-inspect"}: ${failures} screen(s) failed the contract — see .inspector-out/ui-fixes.md and .inspector-out/fix-prompt.md`,
    );
  }
  // A leaked browser or dev-server handle must never keep the gate from returning its verdict.
  await sleep(100);
  process.exit(failures > 0 ? 1 : 0);
}

main().catch(async (error) => {
  console.error(`ui-inspect: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  process.exitCode = 1;
  await sleep(100);
  process.exit(1);
});
