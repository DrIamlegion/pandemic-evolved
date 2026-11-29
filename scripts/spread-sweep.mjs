#!/usr/bin/env node
// Fungus reach check: fungus spreads through the same `spreadMul` on every difficulty, so one
// value has to hold up on casual, normal and brutal at once. This sweep holds everything else
// still and replays the same seeds at several reach values, next to the other pathogens, so the
// value is measured instead of guessed — and a walkover on brutal shows up as fungus pulling
// ahead of bacteria there.
//
//   npm run balance:spread
//   npm run balance:spread -- --seeds=200 --difficulty=all --origin=westafrica
//   npm run balance:spread -- --seeds=200 --difficulty=all --origin=usa
//   npm run balance:spread -- --seeds=200 --difficulty=normal,brutal \
//     --values=1.3,1.31,1.32,1.33,1.35
//
// Options:
//   --seeds=100                             how many seeds (1..n) or a comma list
//   --difficulty=all|casual,normal,brutal   (default: all)
//   --origin=westafrica                     starting region (default: westafrica)
//   --values=1.3,1.35                       fungus reach values to compare
//   --brutal-late=2.4                       override brutal's late-breakdown multiplier (diagnostic)
//   --infectivity=3                         override fungus base infectivity (diagnostic)
//   --policy=precise|human-limited          execution profile (default: precise)
//   --verbose                               print every run
//
// Measured at --seeds=200 on both origins (precise profile), against the game as it now ships — the
// care fade in `src/game/sim.ts`, the priority cure (`RESEARCH.base` 0.0015) and the 2000-day window.
// Cells are pooled over westafrica and usa, 400 runs each:
//
//   difficulty  bacteria  virus   1.30   1.31   1.32   1.33   1.35
//   normal      59%       60%     47.5%  51.3%  54.8%  57.5%  64.0%
//   brutal      93%       87%     95.8%  95.8%  96.3%  96.3%  95.8%
//
// The bacteria column is the reference and it is not the 88% this note was written around: normal
// bacteria is 59% under the priority cure (60.5% on westafrica alone, `npm run balance:walkover --
// --seeds=200 --fixes=baseline --origin=westafrica`). The fungus columns are what the value is chosen
// on.
//
// Brutal no longer tells the values apart. Fungus against bacteria there, per origin because the two
// disagree — westafrica +5.5 / +2.5 / +4.5 / +4.5 / +4.0 points at 1.30 / 1.31 / 1.32 / 1.33 / 1.35
// (p=0.02 / 0.38 / 0.09 / 0.08 / 0.15), usa -0.5 / +2.5 / +1.5 / +1.5 / +1.0 (p=1.00 / 0.30 / 0.63 /
// 0.63 / 0.82) — so every value in the range leaves brutal within a point of where it ships, and
// the step from 1.30 to 1.32 that this note used to measure on brutal is gone. Reach is not a brutal
// question any more.
//
// Normal is where the values separate, and the direction is the argument for 1.30: 1.31 buys nothing
// over 1.30 (47.5% → 51.3%, +4.0 on westafrica p=0.27 and +3.5 on usa p=0.37), 1.32 is the first value
// with a significant lift on one start (+8.5 westafrica, p=0.02; +6.0 usa, p=0.13), and by 1.35 fungus
// is level with bacteria there (+0.5 on westafrica, +7.0 on usa) where it ships eleven points behind.
// So the tie that used to read "brutal would break" now reads "normal would overshoot": both modes
// still reward filling every region before the cure closes, and 1.30 is the value that keeps normal's
// order. Moving it is a calibration round of its own, not a comment fix.
//
// The sweep's two diagnostics, measured under the shipped clock on westafrica at 200 seeds after the
// parse that collects them was fixed — before that, every `--brutal-late` and `--infectivity` run
// silently measured the shipped value, so the numbers this note used to carry were never the flag's.
// The multiplier behaves as recorded: 2.0 and 2.5 leave normal untouched and widen fungus's lead on
// brutal (+6.0, p=0.01, and +7.5, p=0.001, against +5.5 shipped). Base infectivity does not buy brutal
// a lead — 3 and 4 lift normal fungus from 45.0% to 64.0% and 74.0% while brutal stays at 96.0–97.0%
// — but it overshoots the column it is meant to fix: normal fungus ends level with bacteria at 3
// (+3.0, p=0.57) and 13.5 points ahead at 4 (p=0.002), where it ships eleven points behind. So neither
// decouples the modes, for the same reason: both move the fill race, and the fill race is what normal's
// fungus column is already decided by. Innate lethality, the axis that creates no infections at all,
// was measured separately in `npm run balance:lethality` and fails the same way: normal's fungus cell
// only gains measurably at 1.0, and brutal's lead is at its widest there too.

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
  const difficulty = opts.difficulty ?? "all";
  const difficulties = difficulty === "all" ? ["casual", "normal", "brutal"] : difficulty.split(",");
  // `--brutal-late` sets a brutal-only value, so a normal-only run would print it in the banner having
  // never read it. Refuse the pair where the flag can be named instead of leaving a misleading log.
  if (opts["brutal-late"] !== undefined && !difficulties.includes("brutal")) {
    throw new Error("--brutal-late only applies to brutal: add brutal to --difficulty (or drop the flag)");
  }
  const seeds = opts.seeds ?? "100";
  const list = /^\d+$/.test(seeds)
    ? Array.from({ length: Number(seeds) }, (_, i) => i + 1)
    : seeds.split(",").map((s) => Number(s.trim()));
  return {
    difficulties,
    seeds: list,
    origin: opts.origin ?? "westafrica",
    values: (opts.values ?? "1.3,1.35").split(",").map((v) => Number(v.trim())),
    policy: opts.policy ?? "precise",
    // `applied` reads these through the parsed result, so a flag dropped here silently measures the
    // shipped value instead: both diagnostics were documented and dead until this line existed.
    "brutal-late": opts["brutal-late"],
    infectivity: opts.infectivity,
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
const sourceReach = evo.PATHOGENS.fungus.spreadMul;

const applied = Object.entries({
  "brutal-late": [evo.DIFFICULTIES.brutal.spread, "late"],
  infectivity: [evo.PATHOGENS.fungus, "infectivity"],
})
  .filter(([flag]) => opts[flag] !== undefined)
  .map(([flag, [holder, key]]) => {
    holder[key] = Number(opts[flag]);
    return `${flag} forced to ${opts[flag]}`;
  });

function run(difficulty, pathogen, label) {
  const runs = opts.seeds.map((seed) => {
    const r = play({
      ...ctx,
      difficulty,
      pathogen,
      seed,
      plan: "none",
      origin: opts.origin,
      policy: opts.policy,
    });
    if (opts.verbose) {
      console.log(
        `  ${difficulty.padEnd(7)} ${pathogen.padEnd(9)} ${label.padEnd(9)} seed ${String(seed).padEnd(3)} ` +
          `${r.win ? "win " : "LOSS"} day ${String(r.day).padStart(3)} dead ${r.dead.toFixed(1)}%`,
      );
    }
    return r;
  });
  const won = runs.filter((r) => r.win).length;
  return {
    difficulty,
    pathogen,
    label,
    won,
    n: runs.length,
    outcomes: runs.map((r) => r.win),
    wins: `${won}/${runs.length}`,
    winPct: `${Math.round((won / runs.length) * 100)}%`,
    day: mean(runs.map((r) => r.day)).toFixed(0),
    dead: `${mean(runs.map((r) => r.dead)).toFixed(1)}%`,
  };
}

const rows = [];
for (const difficulty of opts.difficulties) {
  rows.push(run(difficulty, "bacteria", "—"));
  rows.push(run(difficulty, "virus", "—"));
  for (const value of opts.values) {
    // The sweep moves the live constant; the source file is untouched.
    evo.PATHOGENS.fungus.spreadMul = value;
    rows.push(run(difficulty, "fungus", `@${value.toFixed(2)}`));
  }
}

await server.close();

const header = ["DIFFICULTY", "PATHOGEN", "REACH", "WINS", "RATE", "DAYS", "DEAD"];
const table = [
  header,
  ...rows.map((r) => [r.difficulty, r.pathogen, r.label, r.wins, r.winPct, r.day, r.dead]),
];
const widths = header.map((_, i) => Math.max(...table.map((row) => row[i].length)));
const line = (row) => row.map((cell, i) => cell.padEnd(widths[i])).join("  ");

console.log(
  `\nFungus reach sweep — origin ${opts.origin}, ${opts.seeds.length} seed(s), policy ${opts.policy}, ` +
    `source value ${sourceReach}` +
    (applied.length ? `, ${applied.join(", ")}` : "") +
    "\n",
);
console.log(line(header));
console.log(widths.map((w) => "-".repeat(w)).join("  "));
for (const row of table.slice(1)) console.log(line(row));

const at = (difficulty, pathogen, label) =>
  rows.find((r) => r.difficulty === difficulty && r.pathogen === pathogen && r.label === label);

const values = [...opts.values].sort((a, b) => a - b);
console.log(`\nfungus against itself — every value vs ${values[0].toFixed(2)} on the same seeds`);
for (const difficulty of opts.difficulties) {
  const base = at(difficulty, "fungus", `@${values[0].toFixed(2)}`);
  if (!base) continue;
  for (const value of values.slice(1)) {
    const row = at(difficulty, "fungus", `@${value.toFixed(2)}`);
    const { delta, lo, hi, p } = compare(base, row);
    console.log(
      `  ${difficulty.padEnd(7)} @${value.toFixed(2)}  ${sign(delta).padStart(5)} pt   ` +
        `95% CI ${sign(lo)} to ${sign(hi)}   p=${fmtP(p)}   (${base.wins} → ${row.wins})`,
    );
  }
}

console.log("\nfungus vs the better of bacteria and virus — is it a walkover?");
for (const difficulty of opts.difficulties) {
  const best = ["bacteria", "virus"]
    .map((pathogen) => at(difficulty, pathogen, "—"))
    .filter(Boolean)
    .sort((a, b) => b.won / b.n - a.won / a.n)[0];
  if (!best) continue;
  for (const value of values) {
    const fungus = at(difficulty, "fungus", `@${value.toFixed(2)}`);
    const { delta, lo, hi, p } = compare(best, fungus);
    console.log(
      `  ${difficulty.padEnd(7)} @${value.toFixed(2)}  ${sign(delta).padStart(5)} pt vs ` +
        `${best.pathogen} (${best.wins})   95% CI ${sign(lo)} to ${sign(hi)}   p=${fmtP(p)}`,
    );
  }
}

console.log(
  "\nreach is pathogen data, not a difficulty rule: every row is the same code path on all three\n" +
    "difficulties, so a value that wins brutal has to earn it there too.\n",
);
