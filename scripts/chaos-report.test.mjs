import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * `chaos-report.mjs` turns a nightly chaos log into `auto-bug` issues. One thing it can get wrong
 * without failing: the range the bugs came from. The workflow cannot pass `--base`, because
 * `npm run test:chaos` is one command for two scripts and npm's trailing arguments would land on
 * the second one, so it sets `BASE_SEED` in the environment — and reading only the flag meant every
 * issue filed from a scheduled run silently dropped that line.
 *
 * `--dry-run` prints the body and files nothing, so these run the real script and read its output
 * rather than reaching into its internals.
 */

const SCRIPT = fileURLToPath(new URL("./chaos-report.mjs", import.meta.url));

/** The block the fuzzer prints for one broken seed; the parser reads exactly this shape. */
const LOG = [
  "FAIL seed 771001 · day 96 · dna went NaN",
  "    · dna = NaN after Bank All",
  "    · last actions: bank, evolve, tick",
  "",
  "npm run chaos:sim -- --seed=771001 --verbose",
  "",
].join("\n");

/** A thrasher failure names its profile; the reporter reads the device from that id. */
function uiLog(...profiles) {
  return profiles
    .map((profile) => `FAIL ${profile} · targets — a control is 28px tall`)
    .join("\n");
}

/** Run the real reporter over a throwaway log and return its combined output. */
function report(args, env, text = LOG) {
  const dir = mkdtempSync(join(tmpdir(), "chaos-report-"));
  const log = join(dir, "chaos.log");
  writeFileSync(log, text);
  try {
    const run = spawnSync(process.execPath, [SCRIPT, `--log=${log}`, "--dry-run", ...args], {
      encoding: "utf8",
      env: { ...process.env, BASE_SEED: "", ...env },
    });
    return { status: run.status, out: `${run.stdout}${run.stderr}` };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("the nightly workflow's BASE_SEED reaches the issue body", () => {
  const { status, out } = report([], { BASE_SEED: "424242" });
  assert.equal(status, 0, out);
  assert.match(out, /Tonight's base seed: `424242`\./, out);
  assert.match(out, /--seed=771001 --verbose/, "the replay command still comes from the log");
});

test("a hand run's --base still wins over the environment", () => {
  const { status, out } = report(["--base=777"], { BASE_SEED: "424242" });
  assert.equal(status, 0, out);
  assert.match(out, /Tonight's base seed: `777`\./, out);
  assert.doesNotMatch(out, /424242/, "the environment must not leak past the flag");
});

test("no base seed anywhere leaves the line out rather than printing an empty one", () => {
  const { status, out } = report([], {});
  assert.equal(status, 0, out);
  assert.doesNotMatch(out, /Tonight's base seed/, out);
});

/**
 * The labels are what `discord-issues.yml` turns into forum tags, so an issue without a `platform:`
 * label arrives in Discord untagged. A typed bug report carries one through its form; a nightly
 * issue has to carry it by hand.
 */
test("a seeded simulation bug joins both platform queues", () => {
  const { status, out } = report([], {});
  assert.equal(status, 0, out);
  assert.match(out, /labels: bug,auto-bug,platform: desktop,platform: mobile/, out);
});

test("a phone-only UI bug is filed in the mobile queue", () => {
  const { status, out } = report([], {}, uiLog("phone-portrait", "phone-landscape"));
  assert.equal(status, 0, out);
  assert.match(out, /labels: bug,auto-bug,platform: mobile\r?\n/, out);
});

test("a desktop-only UI bug is filed in the desktop queue", () => {
  const { status, out } = report([], {}, uiLog("desktop"));
  assert.equal(status, 0, out);
  assert.match(out, /labels: bug,auto-bug,platform: desktop\r?\n/, out);
});

test("one check that fails on both profiles joins both queues, once each", () => {
  const { status, out } = report([], {}, uiLog("desktop", "phone-portrait"));
  assert.equal(status, 0, out);
  assert.match(out, /labels: bug,auto-bug,platform: desktop,platform: mobile/, out);
  assert.doesNotMatch(out, /platform: mobile,platform: mobile/, "a label is not repeated");
});
