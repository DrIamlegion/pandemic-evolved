#!/usr/bin/env node
/**
 * Turns a failed nightly chaos run into `auto-bug` issues.
 *
 * The fuzzer already prints the whole report — the seed, where it broke, the invariant lines, the last
 * actions and the command that replays it — so this script does not re-derive any of that: it reads
 * the log the workflow teed, groups the failures by signature, and files one issue per signature.
 *
 *   node scripts/chaos-report.mjs --log=chaos.log --base=123456
 *   BASE_SEED=123456 node scripts/chaos-report.mjs --log=chaos.log   (what the workflow does)
 *   node scripts/chaos-report.mjs --log=chaos.log --dry-run   print, file nothing
 *
 * A signature is the failure with its numbers stripped, so tonight's `dna = NaN at day 214` and next
 * week's `dna = NaN at day 991` are the same bug and the second night finds the open issue and adds
 * nothing. Issues carry a `<!-- chaos-signature: … -->` marker for exactly that lookup: searching
 * bodies through the API is index-lagged and would file duplicates; reading the open issues is not.
 *
 * Needs `GH_TOKEN` with `issues: write` — the workflow passes `github.token`.
 */

import { spawnSync } from "node:child_process";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const argv = new Map();
for (const argument of process.argv.slice(2)) {
  const [key, value] = argument.replace(/^--/, "").split("=");
  argv.set(key, value ?? "1");
}

const LOG = argv.get("log") ?? "chaos.log";
/** Prints the issues it would file and touches nothing, so the parser can be tried by hand. */
const DRY_RUN = argv.has("dry-run");
/**
 * `--base` is the flag a hand run passes; the nightly workflow sets `BASE_SEED` in the environment
 * instead, because `npm run test:chaos` is one command for two scripts and npm's trailing arguments
 * would land on the second one. Reading only the flag is why every issue filed from a scheduled run
 * said `Tonight's base seed` to nobody: the range it came from was dropped on the floor.
 */
const BASE = argv.get("base") ?? process.env.BASE_SEED ?? null;
/** A broken night is a handful of bugs, not a backlog: three issues is a signal, thirty is noise. */
/** The one file the issue forms, the client bundle and this reporter share; see scripts/labels.test.mjs. */
const LABELS = JSON.parse(readFileSync(new URL("../src/labels.json", import.meta.url), "utf8"));
const MAX_ISSUES = 3;
const LABEL = LABELS.autoBug;
/** The main bug queue: the label both platform forms and the crash link apply. */
const BUG = LABELS.bug;
const PLATFORM = LABELS.platforms;

/** The thrasher's profile ids name the device: `desktop`, `phone-portrait`, `phone-landscape`. */
function platformOf(profile) {
  return /^phone|mobile|touch/i.test(profile) ? PLATFORM.mobile : PLATFORM.desktop;
}

/**
 * Every queue a filed issue joins: the main bug queue both forms and the crash link set, the fuzzer's
 * own label, and the platform labels `discord-issues.yml` reads into the forum tags. Without `bug` a
 * nightly issue sits outside the queue a player's report lands in; without a platform label it
 * arrives in Discord untagged.
 *
 * A simulation failure has no device — it replays in node — so it joins both platform queues rather
 * than being filed as a desktop bug by default.
 */
function labelsFor(entry) {
  const platforms =
    entry.kind === "ui"
      ? [...new Set(entry.profiles.map(platformOf))]
      : [PLATFORM.desktop, PLATFORM.mobile];
  return [BUG, LABEL, ...platforms];
}

/** Same rule the client uses: numbers out, whitespace flat, lower case. */
function normalise(text) {
  return String(text)
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\b[0-9a-f]{8,}\b/g, "#")
    .replace(/\d+/g, "#")
    .replace(/#{2,}/g, "#")
    .trim();
}

function readLog(path) {
  try {
    return readFileSync(path, "utf8");
  } catch {
    console.log(`chaos-report: no ${path} to read — nothing to file`);
    return null;
  }
}

/** The simulator's blocks: `FAIL seed N · where`, then its indented detail and REPRODUCE line. */
function simFailures(lines) {
  const found = [];
  for (let i = 0; i < lines.length; i += 1) {
    const head = /^FAIL seed (\d+) · (.*)$/.exec(lines[i]);
    if (!head) continue;
    const block = [];
    let j = i + 1;
    while (j < lines.length && !/^FAIL seed /.test(lines[j]) && !/^chaos-(sim|ui):/.test(lines[j])) {
      if (/^\s{4,}/.test(lines[j])) block.push(lines[j].trimEnd());
      j += 1;
    }
    found.push({ seed: Number(head[1]), where: head[2].trim(), block });
    i = j - 1;
  }
  return found;
}

/** The thrasher's lines: `FAIL <profile> · <check> — <detail>`, one per broken check. */
function uiFailures(lines) {
  const found = [];
  for (const line of lines) {
    const hit = /^FAIL (\S+) · (.+?) — (.+?)(?: \(screenshot [^)]*\))?$/.exec(line);
    if (hit) found.push({ profile: hit[1], name: hit[2].trim(), detail: hit[3].trim() });
  }
  return found;
}

/** One entry per distinct bug, carrying every seed or profile that showed it. */
function group(sim, ui) {
  const groups = new Map();
  for (const failure of sim) {
    const problem = (failure.block.find((line) => line.trim().startsWith("·")) ?? failure.where)
      .replace(/^\s*·\s*/, "")
      .trim();
    const signature = `chaos-sim: ${normalise(failure.where)} · ${normalise(problem)}`.slice(0, 160);
    const entry = groups.get(signature) ?? { signature, kind: "sim", seeds: [], blocks: [], problems: [] };
    if (!entry.seeds.includes(failure.seed)) entry.seeds.push(failure.seed);
    entry.blocks.push(`FAIL seed ${failure.seed} · ${failure.where}\n${failure.block.join("\n")}`);
    if (!entry.problems.includes(problem)) entry.problems.push(problem);
    groups.set(signature, entry);
  }
  for (const failure of ui) {
    const signature = `chaos-ui: ${normalise(failure.name)}`.slice(0, 160);
    const entry = groups.get(signature) ?? { signature, kind: "ui", profiles: [], blocks: [], problems: [] };
    entry.profiles ??= [];
    const line = `${failure.profile}: ${failure.detail}`;
    if (!entry.profiles.includes(failure.profile)) entry.profiles.push(failure.profile);
    entry.blocks.push(line);
    if (!entry.problems.includes(failure.detail)) entry.problems.push(failure.detail);
    groups.set(signature, entry);
  }
  return [...groups.values()];
}

function runUrl() {
  const server = process.env.GITHUB_SERVER_URL ?? "https://github.com";
  const repo = process.env.GITHUB_REPOSITORY;
  const run = process.env.GITHUB_RUN_ID;
  return repo && run ? `${server}/${repo}/actions/runs/${run}` : null;
}

function body(entry) {
  const reproduce =
    entry.kind === "ui"
      ? [`npm run chaos:ui -- --profile=${entry.profiles[0]}`]
      : entry.seeds.map((seed) => `npm run chaos:sim -- --seed=${seed} --verbose`);
  const where = entry.kind === "ui" ? entry.profiles.join(", ") : `${entry.seeds.length} seed(s)`;
  const lines = [
    `Filed automatically by the nightly chaos fuzzer (**${where}**).`,
    ...(BASE ? ["", `Tonight's base seed: \`${BASE}\`.`] : []),
    ...(runUrl() ? [`Workflow run: ${runUrl()}`] : []),
    "",
    "### Reproduce",
    "",
    "```bash",
    ...reproduce,
    "```",
    "",
    "### Failure",
    "",
    "```",
    ...entry.blocks.slice(0, 4),
    "```",
    "",
    `<!-- ${LABEL}-signature: ${entry.signature} -->`,
    `<!-- ${LABEL}-source: nightly-chaos -->`,
  ];
  return lines.join("\n");
}

function gh(args, input) {
  const result = spawnSync("gh", args, { encoding: "utf8", input });
  if (result.error) return { ok: false, error: String(result.error) };
  if (result.status !== 0) return { ok: false, error: (result.stderr || result.stdout || "").trim() };
  return { ok: true, out: (result.stdout || "").trim() };
}

function existingSignatures() {
  const listed = gh([
    "issue",
    "list",
    "--label",
    LABEL,
    "--state",
    "open",
    "--limit",
    "300",
    "--json",
    "number,body",
  ]);
  if (!listed.ok) {
    console.log(`chaos-report: could not list open ${LABEL} issues — ${listed.error}`);
    // Filing blind is worse than filing late: a failed listing would duplicate every known bug.
    return null;
  }
  let issues;
  try {
    issues = JSON.parse(listed.out || "[]");
  } catch {
    return null;
  }
  const signatures = new Map();
  for (const issue of issues) {
    const hit = new RegExp(`<!-- ${LABEL}-signature: (.+?) -->`).exec(issue.body ?? "");
    if (hit) signatures.set(hit[1], issue.number);
  }
  return signatures;
}

function main() {
  const log = readLog(LOG);
  if (!log) return;
  const lines = log.split(/\r?\n/);
  const sim = simFailures(lines);
  const ui = uiFailures(lines);
  const groups = group(sim, ui);
  console.log(
    `chaos-report: ${sim.length} seeded failure(s) and ${ui.length} UI failure(s) in ${groups.length} signature(s)`,
  );
  if (!groups.length) {
    console.log("chaos-report: the log carries no FAIL block — nothing to file");
    return;
  }

  if (DRY_RUN) {
    for (const entry of groups) {
      console.log(`\n--- would file (${entry.signature}) ---`);
      console.log(`[chaos] ${(entry.problems[0] ?? entry.signature).slice(0, 110)}`);
      console.log(`labels: ${labelsFor(entry).join(",")}`);
      console.log(body(entry));
    }
    return;
  }

  const known = existingSignatures();
  if (known === null) {
    console.log("chaos-report: no issue list, so nothing was filed");
    process.exitCode = 1;
    return;
  }

  // The label has to exist before an issue can carry it; `--force` makes the call idempotent, and a
  // token that cannot manage labels still gets to file the issue unlabelled below.
  const label = gh([
    "label",
    "create",
    LABEL,
    "--description",
    "Filed automatically by the nightly chaos fuzzer",
    "--color",
    "B60205",
    "--force",
  ]);
  if (!label.ok) console.log(`chaos-report: could not ensure the ${LABEL} label — ${label.error}`);

  let filed = 0;
  for (const entry of groups) {
    if (known.has(entry.signature)) {
      const issue = known.get(entry.signature);
      console.log(`chaos-report: #${issue} already holds this signature — skipped`);
      continue;
    }
    if (filed >= MAX_ISSUES) {
      console.log(`chaos-report: ${MAX_ISSUES}-issue cap reached, not filing: ${entry.signature}`);
      continue;
    }
    const title = `[chaos] ${entry.problems[0] ?? entry.signature}`.slice(0, 110);
    const path = join(process.env.RUNNER_TEMP ?? tmpdir(), `chaos-issue-${filed}.md`);
    writeFileSync(path, body(entry), "utf8");
    const labels = labelsFor(entry);
    const created = gh([
      "issue",
      "create",
      "--title",
      title,
      "--body-file",
      path,
      ...labels.flatMap((label) => ["--label", label]),
    ]);
    try {
      unlinkSync(path);
    } catch {
      // A leftover temp file is not worth failing the report over.
    }
    if (created.ok) {
      filed += 1;
      console.log(`chaos-report: filed ${created.out}`);
    } else {
      console.log(`chaos-report: could not file "${title}" — ${created.error}`);
      process.exitCode = 1;
    }
  }
  console.log(`chaos-report: ${filed} issue(s) filed`);
}

main();
