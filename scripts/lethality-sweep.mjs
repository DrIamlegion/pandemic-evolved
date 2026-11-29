#!/usr/bin/env node
// Fungus lethality check — the other axis, measured and rejected.
//
// Reach (`spreadMul`, `npm run balance:spread`) is one axis: it fills regions and normal answers it,
// while brutal no longer does (95.8–96.3% across 1.30–1.35, every value within noise of the shipped
// one). Lethality is the axis that does something reach cannot: it creates no new infections at all.
// It decides how many of the infected reach the grave instead of the recovery ward, and each death
// both counts toward the 95% win and takes research capacity with it. That is the mechanism this
// sweep tests as a way to lift normal without handing brutal another way to win.
//
// It does not work, and the LOST AT column is why: fungus's lost normal runs end at 94.3–94.5% dead
// on both origins, a few tenths under the win line. The run is decided at the wire, so the kill rate
// that finishes those losses is a kill rate that finishes brutal's — where fungus already leads. Brutal
// has 6.7 points of headroom on bacteria; normal needs forty.
//
// Measured at --seeds=200 on both origins (precise profile), against the game as it now ships — the
// care fade in `src/game/sim.ts`, the priority cure (`RESEARCH.base` 0.0015) and the 2000-day window.
// Pooled over both origins (400 runs):
//
//   difficulty  bacteria  virus    0      0.1    0.2    0.25   0.5    0.75   1      1.25
//   normal      59%       60%      47.5%  47.8%  50.3%  51.8%  54.8%  58.8%  64.5%  65.0%
//   brutal      93%       87%      95.8%  96.0%  97.8%  96.3%  94.8%  97.0%  96.3%  98.0%
//
// The bacteria column is the reference on both difficulties, and normal bacteria is 59% rather than
// the 88% this note was written around: the priority cure took that column down (`TABLE` is the level
// it is priced against, with the reference genes).
//
// The LOST AT column stays at 94.0–94.8% dead on bacteria and fungus at every value: these runs are
// not shortened by the window, they are decided by the cure arriving with the last half point still
// alive. Virus is the exception on both difficulties (90.1–92.3% on normal, 85.5–86.7% on brutal),
// which is why bacteria and fungus are the columns the claim below is about.
//
// Fungus against bacteria on brutal, per origin, because the significance does not pool cleanly:
// @0 +5.5 / -0.5 pt (p=0.02 / 1.00), @0.1 +5.0 / +0.5 (p=0.04 / 1.00), @0.2 +6.0 / +3.0 (p=0.01 /
// 0.18), @0.25 +6.5 / -0.5 (p=0.002 / 1.00), @0.5 +2.5 / +0.5 (p=0.40 / 1.00), @0.75 +4.0 / +3.5
// (p=0.12 / 0.09), @1 +4.0 / +2.0 (p=0.12 / 0.48), @1.25 +6.5 / +3.0 (p=0.002 / 0.21), westafrica /
// usa. So the old reading — a tenth of a point already bought brutal a significant lead — does not
// survive the cure recalibration: it is significant on one start and not the other, at every value.
//
// What survives is the level and the asymmetry. Normal's fungus cell is only lifted on both origins at
// 1.0 (+20.5 westafrica, p<0.001; +13.5 usa, p=0.006); below that the gain is one origin at a time
// (0.75: 47.5% → 58.8%, p<0.001 westafrica but p=0.30 usa), and at 1.0 brutal's lead over bacteria is
// +4.0 / +2.0 (not established). Meanwhile fungus is already the strongest brutal column at every value — 95.8–98.0
// against bacteria's 93.3 and virus's 87.3, two points above `TABLE`'s 95.3 — so a stat whose whole
// effect is to add deaths makes the one column that is ahead on brutal more ahead, and normal only
// notices at ten times the value that would be needed. That asymmetry, not a significant brutal lead,
// is why the pathogen table carries no innate lethality: this sweep, which lifts the derived stat in
// the harness, is the whole measurement behind that absence.
//
// Everything else is held still: fungus keeps the source reach, bacteria and virus are played
// unchanged.
//
//   npm run balance:lethality
//   npm run balance:lethality -- --seeds=200 --difficulty=normal,brutal --origin=westafrica
//   npm run balance:lethality -- --seeds=200 --difficulty=normal,brutal --origin=usa
//
// Options:
//   --seeds=100                             how many seeds (1..n) or a comma list
//   --difficulty=all|casual,normal,brutal   (default: all)
//   --origin=westafrica                     starting region (default: westafrica)
//   --values=0,0.1,0.25,1                  fungus innate lethality to compare
//   --policy=precise|human-limited          execution profile (default: precise)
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
  const difficulty = opts.difficulty ?? "all";
  const seeds = opts.seeds ?? "100";
  const list = /^\d+$/.test(seeds)
    ? Array.from({ length: Number(seeds) }, (_, i) => i + 1)
    : seeds.split(",").map((s) => Number(s.trim()));
  return {
    difficulties: difficulty === "all" ? ["casual", "normal", "brutal"] : difficulty.split(","),
    seeds: list,
    origin: opts.origin ?? "westafrica",
    values: (opts.values ?? "0,0.1,0.25,1").split(",").map((v) => Number(v.trim())),
    policy: opts.policy ?? "precise",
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

// The engine already derives a `lethality` stat; the only thing it has no player for is a base
// value. Rather than add a field to the pathogen table that all three would set to the same zero,
// this harness lifts the derived stat after every rebuild, which is the exact number the death
// formula reads. Nothing is shipped: the sweep is the only place a base lethality has ever existed.
function withBaseLethality(value) {
  const lift = (st) => (st.stats.lethality += value);
  return {
    ...sim,
    startGame: (cfg) => {
      const st = sim.startGame(cfg);
      lift(st);
      return st;
    },
    buyNode: (st, nodeId) => {
      const ok = sim.buyNode(st, nodeId);
      lift(st);
      return ok;
    },
  };
}

function run(difficulty, pathogen, label, simFor = sim) {
  const runs = opts.seeds.map((seed) => {
    const r = play({
      ...ctx,
      sim: simFor,
      difficulty,
      pathogen,
      seed,
      plan: "none",
      origin: opts.origin,
      policy: opts.policy,
    });
    if (opts.verbose) {
      console.log(
        `  ${difficulty.padEnd(7)} ${pathogen.padEnd(9)} ${label.padEnd(6)} seed ${String(seed).padEnd(3)} ` +
          `${r.win ? "win " : "LOSS"} day ${String(r.day).padStart(3)} dead ${r.dead.toFixed(1)}%`,
      );
    }
    return r;
  });
  const won = runs.filter((r) => r.win).length;
  const losses = runs.filter((r) => !r.win);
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
    // How far from the 95% win line a lost run ends: the diagnostic this sweep exists for.
    lostAt: losses.length
      ? `${mean(losses.map((r) => r.dead)).toFixed(1)}% (${losses.length})`
      : "—",
  };
}

const rows = [];
for (const difficulty of opts.difficulties) {
  rows.push(run(difficulty, "bacteria", "—"));
  rows.push(run(difficulty, "virus", "—"));
  for (const value of opts.values) {
    // The sweep lifts the stat in the harness; the source file is untouched.
    rows.push(run(difficulty, "fungus", `@${value}`, withBaseLethality(value)));
  }
}

await server.close();

const header = ["DIFFICULTY", "PATHOGEN", "LETHAL", "WINS", "RATE", "DAYS", "DEAD", "LOST AT"];
const table = [
  header,
  ...rows.map((r) => [r.difficulty, r.pathogen, r.label, r.wins, r.winPct, r.day, r.dead, r.lostAt]),
];
const widths = header.map((_, i) => Math.max(...table.map((row) => row[i].length)));
const line = (row) => row.map((cell, i) => cell.padEnd(widths[i])).join("  ");

console.log(
  `\nFungus lethality sweep — origin ${opts.origin}, ${opts.seeds.length} seed(s), ` +
    `policy ${opts.policy}, reach fixed at ${sourceReach}, base lethality injected by this harness\n`,
);
console.log(line(header));
console.log(widths.map((w) => "-".repeat(w)).join("  "));
for (const row of table.slice(1)) console.log(line(row));

const at = (difficulty, pathogen, label) =>
  rows.find((r) => r.difficulty === difficulty && r.pathogen === pathogen && r.label === label);

const values = [...opts.values].sort((a, b) => a - b);
console.log(`\nfungus against itself — every value vs ${values[0]} on the same seeds`);
for (const difficulty of opts.difficulties) {
  const base = at(difficulty, "fungus", `@${values[0]}`);
  if (!base) continue;
  for (const value of values.slice(1)) {
    const row = at(difficulty, "fungus", `@${value}`);
    const { delta, lo, hi, p } = compare(base, row);
    console.log(
      `  ${difficulty.padEnd(7)} @${String(value).padEnd(3)}  ${sign(delta).padStart(5)} pt   ` +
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
    const fungus = at(difficulty, "fungus", `@${value}`);
    const { delta, lo, hi, p } = compare(best, fungus);
    console.log(
      `  ${difficulty.padEnd(7)} @${String(value).padEnd(3)}  ${sign(delta).padStart(5)} pt vs ` +
        `${best.pathogen} (${best.wins})   95% CI ${sign(lo)} to ${sign(hi)}   p=${fmtP(p)}`,
    );
  }
}

console.log(
  "\nlethality is pathogen data, not a difficulty rule: the same number reaches the same death\n" +
    'formula on every difficulty, so a value that wins normal has to earn brutal there too.\n',
);
