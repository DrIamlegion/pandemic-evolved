import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * The issue labels live in `src/labels.json` and three places read them: the two issue forms' YAML,
 * the client bundle (`src/config.ts`, which the crash link and the bug card use) and the nightly
 * chaos reporter. YAML cannot import a JSON file, so the forms hold a copy — and a copy drifts. This
 * suite is the link: it holds both forms to the shared file, and holds the two code paths to reading
 * that file instead of carrying a literal of their own.
 */

const LABELS = JSON.parse(readFileSync(new URL("../src/labels.json", import.meta.url), "utf8"));
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const SCRIPT = fileURLToPath(new URL("./chaos-report.mjs", import.meta.url));

/** The form's own `labels:` line, read as YAML reads it: a flow list of quoted strings. */
function formLabels(file) {
  const line = /^labels:\s*\[(.*)\]\s*$/m.exec(read(`.github/ISSUE_TEMPLATE/${file}`));
  assert.ok(line, `${file} still carries a labels line`);
  return line[1].split(",").map((item) => item.trim().replace(/^["']|["']$/g, ""));
}

const FORMS = {
  "mobile-bug.yml": LABELS.platforms.mobile,
  "desktop-bug.yml": LABELS.platforms.desktop,
};

test("both issue forms carry the shared bug label and their own platform label", () => {
  for (const [file, platform] of Object.entries(FORMS)) {
    const labels = formLabels(file);
    assert.ok(labels.includes(LABELS.bug), `${file} must apply the main bug queue`);
    assert.ok(labels.includes(platform), `${file} must apply its own platform queue`);
    const other = platform === LABELS.platforms.mobile ? LABELS.platforms.desktop : LABELS.platforms.mobile;
    assert.ok(!labels.includes(other), `${file} must not apply the other platform's label`);
  }
});

test("no form names a label the shared file does not carry", () => {
  const known = new Set([LABELS.bug, LABELS.autoBug, ...Object.values(LABELS.platforms), "beta"]);
  for (const file of Object.keys(FORMS)) {
    for (const label of formLabels(file)) {
      assert.ok(known.has(label), `${file} carries ${label}, which is not in src/labels.json`);
    }
  }
});

test("the nightly reporter files with the shared labels", () => {
  // A seeded failure joins both platform queues, so one dry run names every label in the file.
  const dir = mkdtempSync(join(tmpdir(), "labels-test-"));
  const log = join(dir, "chaos.log");
  writeFileSync(log, ["FAIL seed 771001 · day 96 · dna went NaN", "    · dna = NaN after Bank All"].join("\n"));
  try {
    const run = spawnSync(process.execPath, [SCRIPT, `--log=${log}`, "--dry-run"], { encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    assert.ok(
      run.stdout.includes(
        `labels: ${LABELS.bug},${LABELS.autoBug},${LABELS.platforms.desktop},${LABELS.platforms.mobile}`,
      ),
      `the reporter must file with the shared labels, got:\n${run.stdout}`,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the client and the reporter read the shared file instead of a copy of it", () => {
  assert.match(read("src/config.ts"), /from "\.\/labels\.json"/, "config takes its labels from the file");
  // A quoted literal is a second source of truth; the comments may still name a label in words.
  const literal = /["'](?:bug|auto-bug|platform: (?:mobile|desktop))["']/;
  for (const path of ["src/config.ts", "src/game/telemetry.ts", "scripts/chaos-report.mjs"]) {
    assert.doesNotMatch(read(path), literal, `${path} must not hard-code a label`);
  }
});
