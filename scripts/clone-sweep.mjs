#!/usr/bin/env node
// Scaling check for the cloning bench: does a virus run that buys cultures overtake
// bacteria or fungus on the same seeds? The buyer follows the standard good build and
// takes a culture only with DNA the next trait cannot use ("fill"); "first" is the
// stress case that front-loads the bench.
//
//   npm run balance:clones
//   npm run balance:clones -- --seeds=40 --origin=westafrica
//   npm run balance:clones -- --difficulty=normal --seeds=1,2,3
//   npm run balance:clones -- --quick          bacteria, virus, virus+bench only
//
// Options:
//   --difficulty=all|casual|normal|brutal   (default: normal,brutal)
//   --seeds=40                              how many seeds (1..n) or a comma list
//   --origin=westafrica                     starting region (default: westafrica)
//   --quick                                  skip the fill/free/fungus rows
//   --verbose                               print every run

import { createServer } from "vite";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { GOOD_BUILD, play as playBot, mean, compare, sign, fmtP } from "./lib/balance.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const opts = {};
  for (const arg of argv) {
    const m = /^--([\w-]+)(?:=(.*))?$/.exec(arg);
    if (!m) throw new Error(`Unknown argument: ${arg}`);
    opts[m[1]] = m[2] ?? "true";
  }
  const difficulty = opts.difficulty ?? "normal,brutal";
  const seeds = opts.seeds ?? "40";
  const list = /^\d+$/.test(seeds)
    ? Array.from({ length: Number(seeds) }, (_, i) => i + 1)
    : seeds.split(",").map((s) => Number(s.trim()));
  return {
    difficulties: difficulty === "all" ? ["casual", "normal", "brutal"] : difficulty.split(","),
    seeds: list,
    origin: opts.origin ?? "westafrica",
    quick: opts.quick === "true",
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

const totalPop = regions.TOTAL_POP;
const play = (difficulty, pathogen, seed, plan) =>
  playBot({ sim, evo, totalPop, difficulty, pathogen, seed, plan, origin: opts.origin });
const cases = opts.quick
  ? [
      ["bacteria", "none"],
      ["virus", "none"],
      ["virus", "first"],
    ]
  : [
      ["bacteria", "none"],
      ["virus", "none"],
      ["virus", "fill"],
      ["virus", "first"],
      ["virus", "free"],
      // Fungus is the third pathogen: its own reach (`spreadMul`) carries it past the 95% win
      // threshold on 35–38% of the normal seeds, so the row is a real baseline and not a
      // structural zero. Brutal is a separate question — see `npm run balance:spread`, which also
      // records why 1.30 is the reach value and 1.31–1.35 are not.
      ["fungus", "none"],
    ];

const rows = [];
for (const difficulty of opts.difficulties) {
  for (const [pathogen, plan] of cases) {
    const runs = opts.seeds.map((seed) => {
      const r = play(difficulty, pathogen, seed, plan);
      if (opts.verbose) {
        console.log(
          `  ${difficulty.padEnd(7)} ${pathogen.padEnd(9)} ${plan.padEnd(6)} seed ${String(seed).padEnd(3)} ` +
            `${r.win ? "win " : "LOSS"} day ${String(r.day).padStart(3)} dead ${r.dead.toFixed(1)}%`,
        );
      }
      return r;
    });
    const wins = runs.filter((r) => r.win).length;
    rows.push({
      difficulty,
      pathogen,
      cloning: plan === "none" ? "—" : plan,
      won: wins,
      n: runs.length,
      outcomes: runs.map((r) => r.win),
      wins: `${wins}/${runs.length}`,
      winPct: `${Math.round((wins / runs.length) * 100)}%`,
      day: mean(runs.map((r) => r.day)).toFixed(0),
      dead: `${mean(runs.map((r) => r.dead)).toFixed(1)}%`,
      dna: mean(runs.map((r) => r.dna)).toFixed(0),
      cultures: mean(runs.map((r) => r.clones)).toFixed(1),
    });
  }
}

await server.close();

const header = ["DIFFICULTY", "PATHOGEN", "CLONING", "WINS", "RATE", "DAYS", "DEAD", "DNA", "CULTURES"];
const table = [header, ...rows.map((r) => [
  r.difficulty,
  r.pathogen,
  r.cloning,
  r.wins,
  r.winPct,
  r.day,
  r.dead,
  r.dna,
  r.cultures,
])];
const widths = header.map((_, i) => Math.max(...table.map((row) => row[i].length)));
const line = (row) => row.map((cell, i) => cell.padEnd(widths[i])).join("  ");

console.log(
  `\nClone sweep — origin ${opts.origin}, ${GOOD_BUILD.length}-node build, ` +
    `${opts.seeds.length} seed(s), ${evo.CLONE_INFECTIVITY} infectivity per culture\n`,
);
console.log(line(header));
console.log(widths.map((w) => "-".repeat(w)).join("  "));
for (const row of table.slice(1)) console.log(line(row));

// The question the sweep exists for: a culture costs DNA and buys infectivity, so does the plan
// actually win more often than the same pathogen that never touched the bench?
const effects = rows
  .filter((row) => row.cloning !== "—")
  .map((row) => {
    const base = rows.find(
      (b) => b.difficulty === row.difficulty && b.pathogen === row.pathogen && b.cloning === "—",
    );
    return base ? { row, ...compare(base, row) } : null;
  })
  .filter(Boolean);
if (effects.length) {
  console.log("\nbench vs the same pathogen without a bench — paired on the seeds (McNemar)");
  for (const { row, delta, lo, hi, p } of effects) {
    console.log(
      `  ${row.difficulty.padEnd(7)} ${row.pathogen.padEnd(9)} ${row.cloning.padEnd(6)} ` +
        `${sign(delta).padStart(5)} pt   95% CI ${sign(lo)} to ${sign(hi)}   p=${fmtP(p)}`,
    );
  }
}
console.log(
  "\nfill = a culture is set with DNA the next trait cannot use; first = the bench is bought first.\n" +
    "the bench is closed on brutal, so its three culture rows play as plain virus — that is the rule,\n" +
    "not a missing run. fungus plays without its spore bursts, so its row is the floor for that\n" +
    "pathogen, not the ceiling.\n",
);
