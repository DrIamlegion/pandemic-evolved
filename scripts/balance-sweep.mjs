#!/usr/bin/env node
// Headless balance sweep: plays the standard "good build" to an ending on every difficulty and seed
// set, prints the records, and compares each cell with the level that arm is calibrated to reach.
// `npm run check` runs this, so what it refuses has to be a defect.
//
// It used to exit 1 on any loss, which asked the sweep to win every cell — a property the game does not
// have. `TABLE` prices normal bacteria at 73.5 with the reference genes and this gene-free arm reaches
// 60.5 / 59.5 / 44.5 there, so the old rule was red on a calibrated normal whatever the tree said, and
// it only read as a signal because brutal happened to clear every default seed. What a gate can say is
// that no cell has fallen behind its own level: each cell is measured against `GATE` (the level of this
// exact configuration, in `./lib/table.mjs`) less a one-sided 95% binomial band for the seeds it played.
// A few points either way is calibration and passes; a collapse fails and names the cell and its gap.
//
// The band is a tolerance, not a second measurement: the seed lists are fixed, so one tree always scores
// the same and the gate does not flake. Widen the seeds to tighten it — at five seeds a 60% cell cannot
// reject itself (the floor falls to 24%), which is why the default is 40. Casual needs no exception in
// the rule: its level is 100, so its band is zero and a single casual loss is a finding.
//
//   npm run balance
//   npm run balance -- --difficulty=brutal --brutal-seeds=1,2,3
//   npm run balance -- --seeds=7,11,22 --pathogen=virus --origin=usa
//
// Options:
//   --difficulty=all|casual|normal|brutal   (default: all)
//   --pathogen=all|bacteria|virus|fungus    (default: all)
//   --seeds=7,11,22,33,44                   casual/normal seeds (default: 1..40)
//   --brutal-seeds=1,3,5,...                brutal seeds (default: 1,3,5,7,9,11,13,17,22,29,33,37,41,44,50,73)
//   --origin=westafrica                     starting region (default: westafrica — `GATE` is this start)
//   --build=a,b,c                           evolution order (default: the good build below)
//   --skip=t_bioaerosol                     drop nodes from the build, e.g. to test a build without one
//   --verbose                               print every run, not just the summary

import { createServer } from "vite";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { GATE, gateFloor } from "./lib/table.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const GOOD_BUILD = [
  "t_air1", "t_water1", "t_air2", "t_water2",
  "a_drug1", "a_drug2", "a_hard1", "a_hard2",
  "t_bioaerosol",
  "s_fever", "s_inflammation", "s_anaemia", "s_haemophilia", "s_shock",
  "s_coughing", "s_pneumonia", "s_fibrosis", "s_organfailure",
  "a_env", "a_biofilm", "a_cold1", "a_heat1",
];

// 40 seeds, not the five this sweep was written with: a five-seed cell moves twenty points per seed,
// which is wider than the band the gate guards with. Seeds are 1..40 so a level recorded at 200 seeds
// contains this run instead of being a different draw.
const DEFAULT_SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);
const DEFAULT_BRUTAL_SEEDS = [1, 3, 5, 7, 9, 11, 13, 17, 22, 29, 33, 37, 41, 44, 50, 73];
const DIFFICULTIES = ["casual", "normal", "brutal"];
const PATHOGENS = ["bacteria", "virus", "fungus"];

function parseArgs(argv) {
  const opts = {};
  for (const arg of argv) {
    const m = /^--([\w-]+)(?:=(.*))?$/.exec(arg);
    if (!m) throw new Error(`Unknown argument: ${arg}`);
    opts[m[1]] = m[2] ?? "true";
  }
  const skip = (opts.skip ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const build = (opts.build ? opts.build.split(",").map((s) => s.trim()).filter(Boolean) : GOOD_BUILD).filter(
    (id) => !skip.includes(id),
  );
  const pick = (value, allowed, fallback, name) => {
    if (value === undefined || value === "all") return fallback;
    if (!allowed.includes(value)) throw new Error(`--${name} must be one of ${allowed.join(", ")}`);
    return [value];
  };
  const seeds = (value, fallback, name) =>
    value === undefined
      ? fallback
      : value.split(",").map((s) => {
          const n = Number(s.trim());
          if (!Number.isFinite(n)) throw new Error(`--${name} needs comma-separated numbers`);
          return n;
        });

  return {
    difficulties: pick(opts.difficulty, DIFFICULTIES, DIFFICULTIES, "difficulty"),
    pathogens: pick(opts.pathogen, PATHOGENS, PATHOGENS, "pathogen"),
    seeds: seeds(opts.seeds, DEFAULT_SEEDS, "seeds"),
    brutalSeeds: seeds(opts["brutal-seeds"], DEFAULT_BRUTAL_SEEDS, "brutal-seeds"),
    origin: opts.origin ?? "westafrica",
    build,
    titan: opts.titan === "true",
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
let regions;
try {
  sim = await server.ssrLoadModule("/src/game/sim.ts");
  regions = await server.ssrLoadModule("/src/game/regions.ts");
} catch (err) {
  await server.close();
  console.error("Could not load the simulation:", err);
  process.exit(1);
}

const totalPop = regions.TOTAL_POP;

function play(difficulty, pathogen, seed) {
  const st = sim.startGame({
    diseaseName: "Sweep",
    pathogen,
    difficulty,
    origin: opts.origin,
    // An opt-in arm, so `npm run balance` keeps measuring the calibrated baseline.
    titan: opts.titan,
  });
  st.rng = seed;
  // No window smaller than the outbreak: the game has none either (see DAY_LIMIT in lib/balance).
  while (st.phase === "playing" && st.day < 2000) {
    let bought = true;
    while (bought) {
      bought = false;
      for (const id of opts.build) {
        if (!st.purchased[id] && sim.buyNode(st, id)) {
          bought = true;
          break;
        }
      }
    }
    sim.stepDay(st);
  }
  const totals = sim.totals(st);
  return {
    win: st.phase === "won",
    day: st.day,
    cure: Math.round(st.cure),
    deadPct: (totals.dead / totalPop) * 100,
    // What the three social mechanics did in this game, for the health block below.
    social: { ...st.social },
    longestRiot: Math.max(0, ...Object.values(st.regions).map((r) => r.riotDays ?? 0)),
  };
}

const rows = [];
const failures = [];
const allRuns = [];
for (const difficulty of opts.difficulties) {
  const seeds = difficulty === "brutal" ? opts.brutalSeeds : opts.seeds;
  for (const pathogen of opts.pathogens) {
    const runs = seeds.map((seed) => ({ seed, ...play(difficulty, pathogen, seed) }));
    const wins = runs.filter((r) => r.win);
    // The gate: this arm's own level, less the band its seed count allows. Nothing here asks for a
    // sweep without losses — casual's level happens to be 100, and that cell's band is then zero.
    const level = GATE[difficulty][pathogen];
    const floor = gateFloor(level, runs.length);
    const share = runs.length ? (wins.length / runs.length) * 100 : 0;
    const ok = share >= floor - 1e-9;
    if (!ok) failures.push({ difficulty, pathogen, share, floor, level, n: runs.length });
    if (opts.verbose) {
      for (const r of runs) {
        console.log(
          `  ${difficulty.padEnd(7)} ${pathogen.padEnd(9)} seed ${String(r.seed).padEnd(3)} ` +
            `${r.win ? "win " : "LOSS"} day ${String(r.day).padStart(3)} cure ${String(r.cure).padStart(3)}% ` +
            `dead ${r.deadPct.toFixed(2)}%`,
        );
      }
    }
    // A range rather than the list: at forty seeds a cell loses often enough that one line of every
    // loss stops being readable, and the interesting fact is how far from the wire they died.
    const lost = runs.filter((r) => !r.win).map((r) => r.deadPct);
    rows.push({
      difficulty,
      pathogen,
      record: `${wins.length}/${runs.length}`,
      days: runs.length ? `${Math.min(...runs.map((r) => r.day))}–${Math.max(...runs.map((r) => r.day))}` : "—",
      cure: wins.length ? `${Math.min(...wins.map((r) => r.cure))}–${Math.max(...wins.map((r) => r.cure))}%` : "—",
      lostAt: !lost.length
        ? "—"
        : lost.length === 1
          ? `${lost[0].toFixed(2)}%`
          : `${Math.min(...lost).toFixed(2)}–${Math.max(...lost).toFixed(2)}%`,
      gate: ok ? "ok" : `FAIL, floor ${floor.toFixed(1)}%`,
    });
    allRuns.push(...runs);
  }
}

await server.close();

const header = ["DIFFICULTY", "PATHOGEN", "WINS", "DAYS", "CURE AT WIN", "LOST AT", "GATE"];
const table = [header, ...rows.map((r) => [r.difficulty, r.pathogen, r.record, r.days, r.cure, r.lostAt, r.gate])];
const widths = header.map((_, i) => Math.max(...table.map((row) => row[i].length)));
const line = (row) => row.map((cell, i) => cell.padEnd(widths[i])).join("  ");

console.log(
  `\nBalance sweep — origin ${opts.origin}, ${opts.build.length}-node build` +
    (opts.build.length < GOOD_BUILD.length ? ` (skipped ${GOOD_BUILD.filter((id) => !opts.build.includes(id)).join(", ")})` : "") +
    "\n",
);
console.log(line(header));
console.log(widths.map((w) => "-".repeat(w)).join("  "));
for (const row of table.slice(1)) console.log(line(row));

const total = rows.reduce((n, r) => n + Number(r.record.split("/")[1]), 0);
const wins = rows.reduce((n, r) => n + Number(r.record.split("/")[0]), 0);
console.log(`\n${wins}/${total} runs won`);

// Health of the three social mechanics. The gate above asks whether the build still wins; these ask
// whether the parts that make the world feel alive still happen — and whether one of them can trap a
// country forever. Same runs, so a mechanic that has quietly gone dead (or one that fires every other
// day) fails the same command that watches the win rate.
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const longestRiot = Math.max(0, ...allRuns.map((r) => r.longestRiot));
const smuggle = mean(allRuns.map((r) => r.social.smuggling));
const reservoirs = mean(allRuns.map((r) => r.social.reservoirs));
const riots = mean(allRuns.map((r) => r.social.riots));
const health = [
  {
    name: "riot streak",
    ok: longestRiot <= 35,
    detail: `longest ${longestRiot} consecutive day(s), limit 35`,
  },
  {
    name: "smuggling",
    ok: smuggle >= 1 && smuggle <= 8,
    detail: `${smuggle.toFixed(2)} episodes per run, band 1-8`,
  },
  {
    name: "reservoirs",
    ok: reservoirs >= 1 && reservoirs <= 8,
    detail: `${reservoirs.toFixed(2)} events per run, band 1-8`,
  },
];
console.log(`\nSocial mechanics - health over ${allRuns.length} runs\n`);
for (const h of health) console.log(`  ${h.name.padEnd(12)} ${h.ok ? "ok  " : "FAIL"}  ${h.detail}`);
console.log(`  ${`riots`.padEnd(12)} ${riots.toFixed(2)} per run (reported, not gated)`);
const sick = health.filter((h) => !h.ok);
if (sick.length) {
  console.log(
    `\n${sick.length} social mechanic(s) outside their health band: they are either dead or a nuisance, ` +
      "and neither is a world the player can read.",
  );
  process.exitCode = 1;
}
if (failures.length) {
  console.log(
    `${failures.length} cell(s) below the calibrated floor — the build no longer reaches what this configuration does ` +
      `(\`GATE\` in lib/table.mjs, which is a level and not a target):`,
  );
  for (const f of failures) {
    console.log(
      `  ${f.difficulty} ${f.pathogen}: ${f.share.toFixed(1)}% won of ${f.n}, ${(f.level - f.share).toFixed(1)} ` +
        `points behind the ${f.level.toFixed(1)}% level (floor ${f.floor.toFixed(1)}%)`,
    );
  }
  process.exitCode = 1;
} else {
  console.log("Every cell is at or above its calibrated floor: losses inside the band are the level, not a defect.");
}
