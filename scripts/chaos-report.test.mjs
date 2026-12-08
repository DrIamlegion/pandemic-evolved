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

/** Run the real reporter over a throwaway log and return its combined output. */
function report(args, env) {
  const dir = mkdtempSync(join(tmpdir(), "chaos-report-"));
  const log = join(dir, "chaos.log");
  writeFileSync(log, LOG);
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
