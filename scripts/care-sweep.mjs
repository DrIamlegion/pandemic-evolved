#!/usr/bin/env node
// Care sweep: the cure's other end — not how fast research runs, but how much of it still reaches a
// patient when the region treating them has buried most of its people.
//
// Reach (`spreadMul`) and lethality are both "fill and kill sooner" axes: every value that moves a
// lost normal run the last half point to the win line moves brutal's too, where bacteria has more
// headroom. The treatment sweep measured the blunt cure-side version of the same idea:
// `collapse.rescue` ×0.95 lifts fungus on normal +24.0 pt and takes every pathogen with it (bacteria
// +8.5, virus +5.0), leaving brutal's gap against bacteria at +3.5 pt (p=0.12) — one number buys the
// normal level and pays the brutal gap at once. This is the sharp version, and it ships.
//
// `survivingCare` fades a region's treatment rollout as its own dead pile up, one code path for every
// pathogen and every difficulty. It separates the two difficulties because they lose differently:
//
//   normal   a lost run ends at 94.1–94.5% dead on bacteria and fungus (90.0–93.4% on virus), deep in
//            the collapsed-care end, so treatment there is exactly what is keeping the last infected
//            alive instead of dead.
//   brutal   the same fade lands on a rescue that is already 0.3, so care that is nearly gone has
//            little left to lose, and its deaths are capped per day: the extra infected cannot be
//            buried any faster than the quota allows.
//
// Two execution profiles are reported, per `.agents/skills/evaluating-gameplay-balance`:
//
//   precise        exact prices, spends the instant a trait is affordable.
//   human-limited  buys at most one trait a day and misses the panel one sitting in four. See
//                  HUMAN_LIMITS in scripts/lib/balance.mjs. Difficulty verdicts rest on this
//                  profile.
//
// Pooled over 200 seeds on westafrica and 200 on usa (400 runs per cell), 2000-day window, under the
// shipped priority cure:
//
//   decay  profile        normal bacteria / virus / fungus    brutal bacteria / virus / fungus
//   0      precise        49.8% / 55.0% / 31.8%               90.5% / 85.5% / 94.5%
//   0.075  precise        58.8% / 59.8% / 47.5%               93.3% / 87.3% / 95.8%
//   0      human-limited  54.8% / 49.8% / 30.0%               95.5% / 90.3% / 86.3%
//   0.075  human-limited  60.0% / 53.8% / 48.3%               96.5% / 91.0% / 88.3%
//
// The reasoning behind 0.075 lives next to the constant in `src/game/sim.ts`. What 0.10 adds is why it
// stays out: normal fungus goes from 58.8 to 61.5 precise and 60.0 to 61.5 human-limited, but brutal's
// fungus — the one column already behind bacteria there, 88.3 against 96.5 — climbs with it, to 89.3.
// The fade is one number for both difficulties, so the extra normal level is paid on the column that
// cannot afford it. The human-limited rows are the difficulty verdict, and they say something the
// precise rows do not: normal bacteria is no walkover any more (60.0%, against the 96.8% this note was
// written on — `normal.cureResist` took that in `src/game/evolution.ts`), while fungus is the column
// the fade is for, +18.3 points human-limited where bacteria gets +5.3.
//
// The realistic shape was measured and rejected: care scaled by the surviving population turns
// normal into a 100% win for all three pathogens, because normal's whole margin is the last half
// point of dead share, which is decided at the wire for every pathogen. A shallow fade is what
// separates them, and fungus gains most because it reaches the wire latest with the most infected.
//
// Three other cure-side levers were measured and rejected: a global `collapse.rescue` cut
// (`npm run balance:treatment`), a daily burial quota on normal (`npm run balance:quota`, which is
// either inert or ruins the slow pathogens), and a cure programme that tires after a year. The last
// one looks ideal — it can only touch long runs, and brutal's end around day 240 — and does nothing:
// a run stuck at 94.4% dead has no infected left to kill, only recovered people it cannot touch, so
// extra days buy no deaths. That is why this rule works earlier, on how many recover at all.
//
//   npm run balance:care
//   npm run balance:care -- --seeds=200 --difficulty=normal,brutal --origin=westafrica
//   npm run balance:care -- --seeds=200 --difficulty=normal,brutal --origin=usa
//   npm run balance:care -- --seeds=100 --policies=human-limited
//
// Options:
//   --seeds=100                             how many seeds (1..n) or a comma list
//   --difficulty=all|casual,normal,brutal   (default: all)
//   --origin=westafrica                     starting region (default: westafrica)
//   --decays=0,0.05,0.075,0.1               care fades to compare (0 = care never fades)
//   --policies=precise,human-limited        execution profiles to report (default: both)
//   --verbose                               print every run

import { createServer } from "vite";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { play, mean, compare, sign, fmtP, PROFILES, HUMAN_LIMITS } from "./lib/balance.mjs";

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
  const policies = (opts.policies ?? PROFILES.join(",")).split(",").map((p) => p.trim());
  for (const p of policies) {
    if (!PROFILES.includes(p)) throw new Error(`Unknown policy: ${p} (use ${PROFILES.join(" or ")})`);
  }
  return {
    difficulties: difficulty === "all" ? ["casual", "normal", "brutal"] : difficulty.split(","),
    seeds: list,
    origin: opts.origin ?? "westafrica",
    decays: (opts.decays ?? "0,0.05,0.075,0.1").split(",").map((v) => Number(v.trim())),
    policies,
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
const sourceDecay = sim.CARE.decay;
const label = (decay) => `care ${decay.toFixed(3)}`;

function run(difficulty, pathogen, decay, policy) {
  const runs = opts.seeds.map((seed) => {
    const r = play({
      ...ctx,
      difficulty,
      pathogen,
      seed,
      plan: "none",
      origin: opts.origin,
      policy,
    });
    if (opts.verbose) {
      console.log(
        `  ${difficulty.padEnd(7)} ${policy.padEnd(13)} ${pathogen.padEnd(9)} ${label(decay).padEnd(12)} ` +
          `seed ${String(seed).padEnd(3)} ${r.win ? "win " : "LOSS"} day ${String(r.day).padStart(3)} ` +
          `dead ${r.dead.toFixed(1)}%`,
      );
    }
    return r;
  });
  const won = runs.filter((r) => r.win).length;
  const losses = runs.filter((r) => !r.win);
  const timeouts = runs.filter((r) => r.timeout).length;
  return {
    difficulty,
    policy,
    pathogen,
    decay,
    cfg: label(decay),
    won,
    n: runs.length,
    outcomes: runs.map((r) => r.win),
    wins: `${won}/${runs.length}`,
    winPct: `${Math.round((won / runs.length) * 100)}%`,
    day: mean(runs.map((r) => r.day)).toFixed(0),
    dead: `${mean(runs.map((r) => r.dead)).toFixed(1)}%`,
    timeouts: String(timeouts),
    // How far from the 95% win line a lost run ends: the diagnostic this sweep exists for.
    lostAt: losses.length
      ? `${mean(losses.map((r) => r.dead)).toFixed(1)}% (${losses.length})`
      : "—",
  };
}

const rows = [];
for (const difficulty of opts.difficulties) {
  for (const decay of opts.decays) {
    // The sweep moves the live constant; the source file is untouched.
    sim.CARE.decay = decay;
    for (const policy of opts.policies) {
      for (const pathogen of ["bacteria", "virus", "fungus"]) {
        rows.push(run(difficulty, pathogen, decay, policy));
      }
    }
  }
}
sim.CARE.decay = sourceDecay;

await server.close();

const header = [
  "DIFFICULTY",
  "POLICY",
  "CARE",
  "PATHOGEN",
  "WINS",
  "RATE",
  "DAYS",
  "DEAD",
  "LOST AT",
  "TIMEOUT",
];
const table = [
  header,
  ...rows.map((r) => [
    r.difficulty,
    r.policy,
    r.cfg,
    r.pathogen,
    r.wins,
    r.winPct,
    r.day,
    r.dead,
    r.lostAt,
    r.timeouts,
  ]),
];
const widths = header.map((_, i) => Math.max(...table.map((row) => row[i].length)));
const line = (row) => row.map((cell, i) => cell.padEnd(widths[i])).join("  ");

console.log(
  `\nCare sweep — origin ${opts.origin}, ${opts.seeds.length} seed(s), ` +
    `source care ${sourceDecay} (fade at total collapse)\n` +
    `human limits: one purchase per sitting, ${Math.round(HUMAN_LIMITS.lapse * 100)}% lapse\n`,
);
console.log(line(header));
console.log(widths.map((w) => "-".repeat(w)).join("  "));
for (const row of table.slice(1)) console.log(line(row));

const at = (difficulty, policy, pathogen, decay) =>
  rows.find(
    (r) =>
      r.difficulty === difficulty &&
      r.policy === policy &&
      r.pathogen === pathogen &&
      r.decay === decay,
  );

const moved = opts.decays.filter((d) => d !== 0);

for (const policy of opts.policies) {
  console.log(`\n[${policy}] fungus against the game before this rule (care 0)`);
  for (const difficulty of opts.difficulties) {
    const base = at(difficulty, policy, "fungus", 0);
    if (!base) continue;
    for (const decay of moved) {
      const row = at(difficulty, policy, "fungus", decay);
      const { delta, lo, hi, p } = compare(base, row);
      console.log(
        `  ${difficulty.padEnd(7)} ${label(decay).padEnd(12)} ${sign(delta).padStart(5)} pt   ` +
          `95% CI ${sign(lo)} to ${sign(hi)}   p=${fmtP(p)}   (${base.wins} → ${row.wins})`,
      );
    }
  }

  console.log(`\n[${policy}] every pathogen, so the gain can be compared rather than assumed`);
  for (const difficulty of opts.difficulties) {
    for (const decay of moved) {
      const parts = ["bacteria", "virus", "fungus"].map((pathogen) => {
        const { delta } = compare(
          at(difficulty, policy, pathogen, 0),
          at(difficulty, policy, pathogen, decay),
        );
        return `${pathogen} ${sign(delta)}`.padEnd(16);
      });
      console.log(`  ${difficulty.padEnd(7)} ${label(decay).padEnd(12)} ${parts.join("")}`);
    }
  }

  console.log(`\n[${policy}] fungus vs the better of bacteria and virus — is it a walkover?`);
  for (const difficulty of opts.difficulties) {
    for (const decay of opts.decays) {
      const best = ["bacteria", "virus"]
        .map((pathogen) => at(difficulty, policy, pathogen, decay))
        .filter(Boolean)
        .sort((a, b) => b.won / b.n - a.won / a.n)[0];
      const fungus = at(difficulty, policy, "fungus", decay);
      const { delta, lo, hi, p } = compare(best, fungus);
      console.log(
        `  ${difficulty.padEnd(7)} ${label(decay).padEnd(12)} ${sign(delta).padStart(5)} pt vs ` +
          `${best.pathogen} (${best.wins})   95% CI ${sign(lo)} to ${sign(hi)}   p=${fmtP(p)}`,
      );
    }
  }
}

console.log(
  "\ncare is one rule on every row: the same fade reaches the same treatment formula on both\n" +
    "difficulties, so normal's gain and brutal's gap have to be earned by the same number. Difficulty\n" +
    "is read from the human-limited rows; the precise rows show what the rules allow.\n",
);
