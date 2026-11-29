#!/usr/bin/env node
// Profile probe: why does the human-limited bot beat the precise one, everywhere?
//
// The care sweep, with both execution profiles, shows the gap in all six cells: the bot that buys one
// trait a day and misses one sitting in four beats the bot that spends the instant DNA lands. This
// prints the run's own clock — the day the cure starts, the severity the world reacts to, how much
// research is done, and with --trace the whole curve at checkpoints — so the difference can be
// attributed instead of guessed.
//
//   npm run balance:probe
//   npm run balance:probe -- --seeds=50 --pathogen=bacteria --difficulty=normal --origin=westafrica
//   npm run balance:probe -- --seeds=12 --pathogen=fungus --difficulty=brutal --trace
//
// Options:
//   --seeds=30                              how many seeds (1..n)
//   --pathogen=bacteria|virus|fungus
//   --difficulty=normal|brutal|casual
//   --origin=westafrica
//   --trace                                 also print the curve every --every days
//   --every=50                              days between trace rows (default: 50)
//   --lapse=0.25                            override HUMAN_LIMITS.lapse, to separate "buys one a day"
//                                           from "misses sittings" when the profiles disagree

import { createServer } from "vite";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { play, mean, PROFILES, HUMAN_LIMITS } from "./lib/balance.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const opts = {};
  for (const arg of argv) {
    const m = /^--([\w-]+)(?:=(.*))?$/.exec(arg);
    if (!m) throw new Error(`Unknown argument: ${arg}`);
    opts[m[1]] = m[2] ?? "true";
  }
  const seeds = opts.seeds ?? "30";
  return {
    seeds: /^\d+$/.test(seeds)
      ? Array.from({ length: Number(seeds) }, (_, i) => i + 1)
      : seeds.split(",").map((s) => Number(s.trim())),
    pathogen: opts.pathogen ?? "bacteria",
    difficulty: opts.difficulty ?? "normal",
    origin: opts.origin ?? "westafrica",
    trace: opts.trace === "true",
    every: Number(opts.every ?? 50),
    lapse: opts.lapse === undefined ? null : Number(opts.lapse),
  };
}

const opts = parseArgs(process.argv.slice(2));

const server = await createServer({
  root: ROOT,
  logLevel: "error",
  appType: "custom",
  server: { middlewareMode: true },
});
let sim;
let evo;
let regions;
try {
  sim = await server.ssrLoadModule("/src/game/sim.ts");
  evo = await server.ssrLoadModule("/src/game/evolution.ts");
  regions = await server.ssrLoadModule("/src/game/regions.ts");
} catch (err) {
  await server.close();
  console.error("Could not load the simulation:", err);
  process.exit(1);
}

if (opts.lapse !== null) HUMAN_LIMITS.lapse = opts.lapse;

const ctx = { sim, evo, totalPop: regions.TOTAL_POP };
const rows = [];
const curves = [];

/** Mean of every checkpoint value that exists, per checkpoint day. */
function summarise(perSeed) {
  const out = new Map();
  for (const samples of perSeed) {
    for (const s of samples) {
      const acc = out.get(s.day) ?? { n: 0, dead: 0, severity: 0, cure: 0, purchased: 0 };
      acc.n += 1;
      acc.dead += s.dead;
      acc.severity += s.severity;
      acc.cure += s.cure;
      acc.purchased += s.purchased;
      out.set(s.day, acc);
    }
  }
  return [...out.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([day, a]) => ({
      day,
      dead: a.dead / a.n,
      severity: a.severity / a.n,
      cure: a.cure / a.n,
      purchased: a.purchased / a.n,
    }));
}

for (const policy of PROFILES) {
  const perSeed = [];
  const runs = opts.seeds.map((seed) => {
    const samples = [];
    const r = play({
      ...ctx,
      difficulty: opts.difficulty,
      pathogen: opts.pathogen,
      seed,
      plan: "none",
      origin: opts.origin,
      policy,
      onDay: (st) => {
        if (st.day % opts.every !== 0) return;
        samples.push({
          day: st.day,
          dead: (Object.values(st.regions).reduce((a, r2) => a + r2.dead, 0) / regions.TOTAL_POP) * 100,
          severity: st.stats.severity,
          cure: st.cure,
          purchased: Object.keys(st.purchased).length,
        });
      },
    });
    perSeed.push(samples);
    return r;
  });
  if (opts.trace) curves.push({ policy, points: summarise(perSeed) });
  const found = runs.filter((r) => r.detectedDay !== null);
  rows.push({
    policy,
    wins: `${runs.filter((r) => r.win).length}/${runs.length}`,
    detection: found.length ? mean(found.map((r) => r.detectedDay)).toFixed(0) : "—",
    severity: mean(runs.map((r) => r.severity)).toFixed(0),
    cure: mean(runs.map((r) => r.cure)).toFixed(0) + "%",
    days: mean(runs.map((r) => r.day)).toFixed(0),
    dead: mean(runs.map((r) => r.dead)).toFixed(1) + "%",
    dna: mean(runs.map((r) => r.dna)).toFixed(0),
  });
}

await server.close();

function printTable(header, body, indent = "") {
  const table = [header, ...body];
  const widths = header.map((_, i) => Math.max(...table.map((row) => String(row[i]).length)));
  const line = (row) => indent + row.map((cell, i) => String(cell).padEnd(widths[i])).join("  ");
  console.log(line(header));
  console.log(indent + widths.map((w) => "-".repeat(w)).join("  "));
  for (const row of body) console.log(line(row));
}

console.log(
  `\nProfile probe — ${opts.pathogen} on ${opts.difficulty}, origin ${opts.origin}, ` +
    `${opts.seeds.length} seed(s)\n`,
);
printTable(
  ["POLICY", "WINS", "DETECTED", "SEVERITY", "CURE AT END", "DAYS", "DEAD", "DNA"],
  rows.map((r) => Object.values(r)),
);

if (opts.trace) {
  for (const { policy, points } of curves) {
    console.log(`\n${policy} curve`);
    printTable(
      ["DAY", "TRAITS", "SEVERITY", "DEAD", "CURE"],
      points.map((p) => [
        p.day,
        p.purchased.toFixed(1),
        p.severity.toFixed(0),
        p.dead.toFixed(1) + "%",
        p.cure.toFixed(0) + "%",
      ]),
      "  ",
    );
  }
}

console.log("");
