#!/usr/bin/env node
// Quota sweep: how many people the world can bury in a day — measured, and it does not work.
//
// Normal is the only difficulty without a daily death ceiling (`deathCap: 0`), and its fastest
// pathogen wins most of its runs by killing its way to the line. The ceiling is neither a new rule
// nor a per-pathogen one: brutal already runs on it — "the world can only bury 1% of its people a
// day" — as a plain difficulty constant. This sweep asks whether normal wants a looser version, to
// hold back the pathogen that outruns the cure while leaving a slow one alone.
//
// It does not. Measured at 200 seeds on westafrica (normal, with the shipped care fade):
//
//   quota      bacteria   virus   fungus
//   none       89%        55%     49%   (bacteria reads 63% since `normal.cureResist`; see below)
//   1%/day     85%        34%     27%
//   2%/day     89%        55%     49%   (identical to none: the ceiling never binds)
//   3%/day     89%        55%     49%
//
// Two and three per cent of the world per day sit above any peak the simulation produces, so they
// change nothing at all. One per cent does bind — and it costs virus 21.5 pt and fungus 22.5 pt to
// take 4 pt off bacteria, because the ceiling binds at the peak of every outbreak, not only the fast
// one. It is a global slowdown wearing a quota. There is no value between "inert" and "ruins the
// slow pathogens", so normal keeps no quota.
//
// The baseline row is the difficulty's own shipped value, so this sweep keeps meaning the same thing
// after a quota ships.
//
//   npm run balance:quota
//   npm run balance:quota -- --seeds=200 --difficulty=normal --caps=0,0.01,0.02,0.03 --origin=westafrica
//   npm run balance:quota -- --seeds=200 --difficulty=normal --caps=0,0.02 --origin=usa
//
// Options:
//   --seeds=100                             how many seeds (1..n) or a comma list
//   --difficulty=normal                     which difficulty's quota to sweep (default: normal)
//   --origin=westafrica                     starting region (default: westafrica)
//   --caps=0,0.01,0.02,0.03                 daily death ceilings as a share of world population
//   --verbose                               print every run

import { createServer } from "vite";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { play, mean, compare, sign, fmtP } from "./lib/balance.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const opts = {};
  for (const arg of argv) {
    const m = /^--([\w-]+)(?:=(.*))?$/.exec(arg);
    if (!m) throw new Error(`Unknown argument: ${arg}`);
    opts[m[1]] = m[2] ?? "true";
  }
  const seeds = opts.seeds ?? "100";
  const list = /^\d+$/.test(seeds)
    ? Array.from({ length: Number(seeds) }, (_, i) => i + 1)
    : seeds.split(",").map((s) => Number(s.trim()));
  return {
    difficulty: opts.difficulty ?? "normal",
    seeds: list,
    origin: opts.origin ?? "westafrica",
    caps: (opts.caps ?? "0,0.01,0.02,0.03").split(",").map((v) => Number(v.trim())),
    verbose: opts.verbose === "true",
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

const ctx = { sim, evo, totalPop: regions.TOTAL_POP };
const difficulty = evo.DIFFICULTIES[opts.difficulty];
if (!difficulty) throw new Error(`Unknown difficulty: ${opts.difficulty}`);
const sourceCap = difficulty.deathCap;
const label = (cap) => `quota ${(cap * 100).toFixed(1)}%/day`;

function run(pathogen, cap) {
  const runs = opts.seeds.map((seed) => {
    const r = play({ ...ctx, difficulty: opts.difficulty, pathogen, seed, plan: "none", origin: opts.origin });
    if (opts.verbose) {
      console.log(
        `  ${opts.difficulty.padEnd(7)} ${pathogen.padEnd(9)} ${label(cap).padEnd(16)} ` +
          `seed ${String(seed).padEnd(3)} ${r.win ? "win " : "LOSS"} day ${String(r.day).padStart(3)} ` +
          `dead ${r.dead.toFixed(1)}%`,
      );
    }
    return r;
  });
  const won = runs.filter((r) => r.win).length;
  const losses = runs.filter((r) => !r.win);
  return {
    pathogen,
    cap,
    cfg: label(cap),
    won,
    n: runs.length,
    outcomes: runs.map((r) => r.win),
    wins: `${won}/${runs.length}`,
    winPct: `${Math.round((won / runs.length) * 100)}%`,
    day: mean(runs.map((r) => r.day)).toFixed(0),
    dead: `${mean(runs.map((r) => r.dead)).toFixed(1)}%`,
    lostAt: losses.length
      ? `${mean(losses.map((r) => r.dead)).toFixed(1)}% (${losses.length})`
      : "—",
  };
}

const rows = [];
for (const cap of opts.caps) {
  // The sweep moves the live constant; the source file is untouched.
  difficulty.deathCap = cap;
  for (const pathogen of ["bacteria", "virus", "fungus"]) rows.push(run(pathogen, cap));
}
difficulty.deathCap = sourceCap;

await server.close();

const header = ["DIFFICULTY", "QUOTA", "PATHOGEN", "WINS", "RATE", "DAYS", "DEAD", "LOST AT"];
const table = [
  header,
  ...rows.map((r) => [opts.difficulty, r.cfg, r.pathogen, r.wins, r.winPct, r.day, r.dead, r.lostAt]),
];
const widths = header.map((_, i) => Math.max(...table.map((row) => row[i].length)));
const line = (row) => row.map((cell, i) => cell.padEnd(widths[i])).join("  ");

console.log(
  `\nQuota sweep — ${opts.difficulty}, origin ${opts.origin}, ${opts.seeds.length} seed(s), ` +
    `shipped quota ${(sourceCap * 100).toFixed(1)}%/day\n`,
);
console.log(line(header));
console.log(widths.map((w) => "-".repeat(w)).join("  "));
for (const row of table.slice(1)) console.log(line(row));

const at = (pathogen, cap) =>
  rows.find((r) => r.pathogen === pathogen && r.cap === cap);

console.log(`\nevery pathogen against the shipped quota (${label(sourceCap)})`);
for (const cap of opts.caps.filter((cap) => cap !== sourceCap)) {
  const parts = ["bacteria", "virus", "fungus"].map((pathogen) => {
    const { delta, p } = compare(at(pathogen, sourceCap), at(pathogen, cap));
    return `${pathogen} ${sign(delta)} (p=${fmtP(p)})`.padEnd(26);
  });
  console.log(`  ${label(cap).padEnd(16)} ${parts.join("")}`);
}

console.log("\nspread across the three pathogens under each quota");
for (const cap of opts.caps) {
  const rates = ["bacteria", "virus", "fungus"].map((pathogen) => at(pathogen, cap).won / at(pathogen, cap).n);
  const spread = (Math.max(...rates) - Math.min(...rates)) * 100;
  console.log(
    `  ${label(cap).padEnd(16)} ${rates.map((r) => `${Math.round(r * 100)}%`).join(" / ").padEnd(20)} ` +
      `spread ${spread.toFixed(0)} pt`,
  );
}

console.log(
  "\nthe quota is the world's rule, not a pathogen's: it is read once per day for every region, so a\n" +
    "value that helps fungus has to help it by holding back the pathogen that outruns the cure.\n",
);
