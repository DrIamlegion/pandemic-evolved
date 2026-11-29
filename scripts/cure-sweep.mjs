#!/usr/bin/env node
// Cure sweep: what the world's purse is worth, played by fixed policies instead of a hand.
//
// The cure side has three levers (`cure.ts`) and one purse (`CURE.income`): money arrives per day,
// scaled by the share of humanity still alive to be taxed, and every purchase spends it. None of those
// four numbers was measured when they shipped. This sweep holds the disease fixed — same simulation,
// same seed, the pathogen played by `autoEvolve` — and plays four fixed policies from the world's chair:
//
//   idle       spends nothing. The baseline: it says how much of every other row is the policy and how
//              much is the outbreak.
//   labs       buys research capacity until the lab is at 100, then stops.
//   vaccinate  never buys capacity; spends everything on the country with the largest share of its
//              people infected, three percent of its population at a time.
//   mixed      capacity to 60, then the same rollout target, with a lockdown on a noticed country that
//              still has its borders open.
//
// The policies are fixed on purpose: they are the reference points a player is measured against, and a
// policy that reads the future would price the constants against a hand no person has. They act every
// day they can afford to, which is the `precise` arm every other sweep in this project reports.
//
// Everything is deterministic per (difficulty, pathogen, seed, policy, config), so the only noise is
// the seed draw, and every row here is pooled over two origins (westafrica, usa) so a single start
// cannot stand in for the map.
//
// The record, 12 seeds × 2 origins = 24 runs a cell, shipped purse (0.6 m/day, $6/$5/$4, a rollout
// covering 15% of a country), day cap 2000. A cell is the world's win rate, and a win is one of two
// endings: the cure reached 100%, or the outbreak was eradicated under `ERADICATION` in `cure.ts` by a
// response that had actually funded something. `idle` wins nothing anywhere.
//
//   difficulty  pathogen   idle              labs                vaccinate          mixed
//   casual      bacteria   0/24  652d 25%    24/24 483d 0%       24/24 282d 0%      24/24 168d 0%
//               virus      0/24  200d 26%    24/24 229d 47%      24/24 404d 79%     24/24 184d 11%
//               fungus     0/24  466d 25%    24/24 386d 0%       24/24 283d 0%      24/24 178d 0%
//   normal      bacteria   0/24  652d 25%    24/24 458d 0%       24/24 239d 0%      24/24 143d 0%
//               virus      0/24  201d 26%    24/24 123d 0%       24/24 170d 8%      24/24 96d 0%
//               fungus     0/24  466d 25%    24/24 366d 0%       24/24 252d 0%      24/24 161d 0%
//   brutal      bacteria   0/24  625d 25%    24/24 394d 0%       24/24 928d 10%     24/24 234d 0%
//               virus      0/24  195d 26%    24/24 107d 0%       24/24 538d 81%     24/24 276d 89%
//               fungus     0/24  443d 25%    24/24 299d 0%       24/24 1068d 41%    24/24 255d 8%
//
// (`days` is the mean over the cell and the percentage is the mean dead toll, read together: a policy
// that wins late has usually buried more people than one that wins early. `idle` spends nothing, so its
// row is the disease's own level — every cell of it is a loss, and not one of them reaches the cap.)
//
// The design changes this sweep measured:
//
//   The chair (`CURE_WORLD`). A cure run's difficulty labels the disease, so the world's passive clock
//   reads its own row: casual responds at normal's speed and detection, brutal funds nothing until the
//   budget builds laboratories, and each lab restores a share of brutal's own programme. Every funded
//   policy now wins every cell; what the chairs separate is the toll and the tempo (brutal vaccination
//   on fungus 1068 days at 41% dead against casual's 283 days at 0%, mixed 234 against 168).
//
//   The clock's plan (`autoEvolve`, `AUTO_REACH`/`AUTO_LETHAL` in `sim.ts`). Cheapest-first bought every
//   tier-one symptom on the tree — severity without lethality — and ran out of DNA at 0% dead, so the
//   disease was a harmless wave nobody had to answer. The clock now buys reach first, then climbs the
//   lethal ladder (pneumonia, inflammation, haemophilia, shock, organ failure) and saves DNA for the
//   next step instead of spending it on filler. That is what makes much of this table a 0% toll: the
//   funded arms stop the wave before it can bury anyone, and the unfunded ones cannot.
//
//   The passive clock (`CURE_WORLD.passiveShare`, `GameState.responseSpent`). A stock of research
//   capacity is not a programme: without a funded response the clock runs at 5% of its rate. It is read
//   off money actually spent, not off the lab count, so vaccination and lockdowns (which buy no labs)
//   keep their pace while `idle` does not.
//
//   The second ending (`ERADICATION`) and the first failure (`BURNOUT`). Eradication — no active cases
//   plus 60% of the living immune — closes the arms that would otherwise hang at the cap (brutal
//   vaccination eradicates 24/24 on virus at 81% dead), but it now needs `responseSpent > 0`: a wave
//   that burned out because nobody answered is not an eradication. `idle` instead ends at 25% dead, on
//   the failure card: those rows used to sit at 43% dead and 0.002% ill on day 2000, unresolved, because
//   the survivors were not immune (the wave stopped for the world's own reasons) and the programme was
//   at 22%. A day-cap ending was rejected: the run's own epidemiology has to say so, not the sweep.
//
//   The last mile (`CURE.latePush`). `priorityFactor` reads an outbreak, so a world that has buried its
//   healthy population falls back to the floor and grinds to the finish. With the cure at 75% and cases
//   down to `share` of the world, the same stock goes up to `boost` times as far — the endgame is
//   case-finding, not a race. It shortens the rows that end by cure without moving an ending: it is
//   measured on the funded arms' long tails (brutal vaccination 1068 days on fungus, 928 on bacteria),
//   and no row in this table reaches the 2000-day cap.
//
// What the constants are worth under this model, 12 seeds × 2 origins a cell:
//
//   income   0.6 is a shoulder for the answer and a dial for the tempo: normal bacteria is 24/24 for
//            the labs and vaccination arms at 0.3, 0.6 and 1.2 alike (p=1.00), while the purse shows in
//            moves — 9.1 at 0.3 against 32.6 at 1.2 — and in days, thirteen sooner at 1.2.
//   rollout  0.15 of a country per dose, up from 0.03, is what makes vaccination an arm: at 0.03 it
//            held brutal bacteria at 17% and virus at 0%, at 0.12 88% on bacteria, at 0.15 96%.
//   prices   decide tempo and what protection the budget can buy, not the outcome: ×0.5, ×1 and ×2 are
//            all 24/24 on normal bacteria (p=1.00), but ×2 wins vaccination at 80% dead with 14.6 moves
//            where ×0.5 does it at 0% dead with 67 moves.
//
// What is still open, and it is design rather than constant:
//
//   Brutal virus is where a funded policy still pays the most: it mutates severity the build never
//   bought, so the cure clock starts early and the doses arrive after the epidemic has decided the run.
//   All three arms win it now, at 28% (labs), 81% (vaccinate) and 89% (mixed) dead — a win with the
//   world largely buried is a legitimate brutal outcome, not a tuning accident.
//   Vaccination without laboratories is a slow win by construction (fungus 1068 days, bacteria 928): it
//   contains, it does not research. That is the choice the two arms are for, but a player who funds
//   nothing else is in for a very long game.
//   A laboratory rush is the strongest line here (brutal bacteria 394 days, no dead): eight labs buy the
//   whole programme, and brutal's own `cure.speed` is the fastest in the game once it is paid for.
//
// This table is the frozen record (`AGENTS.md`): do not move a constant to change a row without a
// request, because the 222/288 pathogen gate in `npm run balance` shares the simulation.
//
//   npm run balance:cure
//   npm run balance:cure -- --seeds=20 --difficulties=normal,brutal
//   npm run balance:cure -- --incomes=0.4,0.6,0.8 --prices=0.75,1,1.5
//   npm run balance:cure -- --verbose --seeds=2
//
// Options:
//   --seeds=12                       seeds per origin (the header's table is this count, 12)
//   --difficulties=all               casual,normal,brutal
//   --pathogens=all                  bacteria,virus,fungus
//   --origins=westafrica,usa         the pool every row is pooled over
//   --policies=idle,labs,vaccinate,mixed
//   --incomes=0.6                    CURE.income values to compare
//   --prices=1                       price multiplier applied to all three levers (1 = shipped)
//   --cap=2000                       day cap for a run that never resolves
//   --verbose                        print every run

import { createServer } from "vite";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mean, compare, sign, fmtP } from "./lib/balance.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const opts = {};
  for (const arg of argv) {
    const m = /^--([\w-]+)(?:=(.*))?$/.exec(arg);
    if (!m) throw new Error(`Unknown argument: ${arg}`);
    opts[m[1]] = m[2] ?? "true";
  }
  const list = (value, fallback) => (value ?? fallback).split(",").map((v) => v.trim());
  const seeds = Number(opts.seeds ?? 12);
  if (!Number.isInteger(seeds) || seeds < 1) throw new Error("--seeds must be a positive integer");
  return {
    seeds,
    difficulties: opts.difficulties === "all" || !opts.difficulties
      ? ["casual", "normal", "brutal"]
      : list(opts.difficulties),
    pathogens: opts.pathogens === "all" || !opts.pathogens
      ? ["bacteria", "virus", "fungus"]
      : list(opts.pathogens),
    origins: list(opts.origins ?? "westafrica,usa"),
    policies: list(opts.policies ?? "idle,labs,vaccinate,mixed"),
    incomes: list(opts.incomes ?? "0.6").map(Number),
    prices: list(opts.prices ?? "1").map(Number),
    cap: Number(opts.cap ?? 2000),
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
let cure;
let regions;
try {
  sim = await server.ssrLoadModule("/src/game/sim.ts");
  cure = await server.ssrLoadModule("/src/game/cure.ts");
  regions = await server.ssrLoadModule("/src/game/regions.ts");
} catch (err) {
  await server.close();
  console.error("Could not load the simulation:", err);
  process.exit(1);
}

const { REGIONS, TOTAL_POP } = regions;
const { CURE, CURE_ACTIONS } = cure;
const source = {
  income: CURE.income,
  lab: CURE_ACTIONS.lab.cost,
  rollout: CURE_ACTIONS.rollout.cost,
  lockdown: CURE_ACTIONS.lockdown.cost,
};

/** The country with the largest share of its people infected and anyone left to protect. */
function hottest(st) {
  let best = null;
  let bestShare = 0;
  for (const def of REGIONS) {
    const r = st.regions[def.id];
    if (r.infected <= 0) continue;
    if (def.pop - r.dead - r.immune <= 0) continue;
    const share = r.infected / def.pop;
    if (share > bestShare) {
      bestShare = share;
      best = def.id;
    }
  }
  return best;
}

const spend = (st, id, regionId) => sim.runCure(st, id, regionId) === null;

const POLICIES = {
  idle: () => 0,
  labs(st) {
    let moves = 0;
    while (st.researchCapacity < 100 && sim.runCure(st, "lab") === null) moves++;
    return moves;
  },
  vaccinate(st) {
    let moves = 0;
    for (let i = 0; i < 50; i++) {
      const id = hottest(st);
      if (!id || !spend(st, "rollout", id)) break;
      moves++;
    }
    return moves;
  },
  mixed(st) {
    let moves = 0;
    for (let i = 0; i < 50; i++) {
      if (st.researchCapacity < 60 && spend(st, "lab")) {
        moves++;
        continue;
      }
      const id = hottest(st);
      if (!id) break;
      const r = st.regions[id];
      if (!r.bordersClosed && r.alert >= 60 && spend(st, "lockdown", id)) {
        moves++;
        continue;
      }
      if (!spend(st, "rollout", id)) break;
      moves++;
    }
    return moves;
  },
};

for (const policy of opts.policies) {
  if (!POLICIES[policy]) throw new Error(`Unknown policy: ${policy}`);
}

function play({ difficulty, pathogen, seed, origin, policy }) {
  const st = sim.startGame({
    diseaseName: "CURE",
    pathogen,
    difficulty,
    origin,
    seed,
    mode: "cure",
    // Off in the shipped sweep; `--titan` is the ApexStrain calibration arm.
    titan: opts.titan,
  });
  let moves = 0;
  while (st.phase === "playing" && st.day < opts.cap) {
    moves += POLICIES[policy](st);
    sim.stepDay(st);
  }
  const final = st.history[st.history.length - 1];
  const living = Math.max(1, TOTAL_POP - final.dead);
  return {
    // The world's chair wins when the pathogen's own record says it lost: either the cure finished or
    // the outbreak burned out, and `ending` says which. `st.cure >= 100` alone stopped being the
    // definition the moment eradication shipped.
    won: st.phase === "lost",
    ending: st.ending ?? (st.phase === "playing" ? "timeout" : "disease"),
    day: st.day,
    dead: (final.dead / TOTAL_POP) * 100,
    cure: st.cure,
    // Diagnostics for the eradication line: how much of the living the world has protected.
    immune: (final.immune / living) * 100,
    moves,
    timeout: st.phase === "playing",
  };
}

function cell({ difficulty, pathogen, policy, income, price, label }) {
  const runs = [];
  for (const origin of opts.origins) {
    for (let seed = 1; seed <= opts.seeds; seed++) {
      const r = play({ difficulty, pathogen, seed, origin, policy });
      runs.push(r);
      if (opts.verbose) {
        console.log(
          `  ${label.padEnd(18)} ${difficulty.padEnd(7)} ${pathogen.padEnd(9)} ${policy.padEnd(10)} ` +
            `${origin.padEnd(11)} seed ${String(seed).padEnd(3)} ${r.won ? "WORLD" : "disease"} ` +
            `day ${String(r.day).padStart(4)} dead ${r.dead.toFixed(1).padStart(5)}% ` +
            `cure ${r.cure.toFixed(0).padStart(3)}% immune ${r.immune.toFixed(0).padStart(3)}% ` +
            `${r.ending} moves ${r.moves}`,
        );
      }
    }
  }
  const won = runs.filter((r) => r.won).length;
  const losses = runs.filter((r) => !r.won && !r.timeout);
  const timeouts = runs.filter((r) => r.timeout).length;
  const cured = runs.filter((r) => r.ending === "cure").length;
  const eradicated = runs.filter((r) => r.ending === "eradication").length;
  return {
    difficulty,
    pathogen,
    policy,
    income,
    price,
    cfg: label,
    won,
    n: runs.length,
    wins: `${won}/${runs.length}`,
    rate: won / runs.length,
    winPct: `${Math.round((won / runs.length) * 100)}%`,
    day: mean(runs.map((r) => r.day)).toFixed(0),
    dead: `${mean(runs.map((r) => r.dead)).toFixed(1)}%`,
    cure: `${mean(runs.map((r) => r.cure)).toFixed(0)}%`,
    moves: mean(runs.map((r) => r.moves)).toFixed(1),
    timeouts: String(timeouts),
    cured: String(cured),
    eradicated: String(eradicated),
    // Where a lost run ends: the diagnostic for whether the cure was one purchase short or never in
    // the race at all.
    lostAt: losses.length
      ? `${mean(losses.map((r) => r.cure)).toFixed(0)}% cure, ${mean(losses.map((r) => r.dead)).toFixed(0)}% dead`
      : "—",
  };
}

const configs = [];
for (const income of opts.incomes) {
  for (const price of opts.prices) {
    configs.push({
      income,
      price,
      label: `$${income.toFixed(1)}m/d · ×${price}`,
    });
  }
}

const rows = [];
for (const config of configs) {
  CURE.income = config.income;
  for (const id of Object.keys(CURE_ACTIONS)) {
    CURE_ACTIONS[id].cost = source[id] * config.price;
  }
  for (const difficulty of opts.difficulties) {
    for (const pathogen of opts.pathogens) {
      for (const policy of opts.policies) {
        rows.push(cell({ ...config, difficulty, pathogen, policy }));
      }
    }
  }
}
CURE.income = source.income;
for (const id of Object.keys(CURE_ACTIONS)) CURE_ACTIONS[id].cost = source[id];

await server.close();

// The row every other row is read against is the shipped purse, not the first one asked for: a grid
// without the shipped values still needs a reference, and `configs[0]` silently made 0.3 m/day it.
const shipped = configs.find((c) => c.income === source.income && c.price === 1) ?? configs[0];

const header = [
  "CONFIG",
  "DIFFICULTY",
  "PATHOGEN",
  "POLICY",
  "WINS",
  "RATE",
  "DAYS",
  "DEAD",
  "CURE",
  "MOVES",
  "LOST AT",
  "CURED",
  "ERAD",
  "TIMEOUT",
];
const table = [
  header,
  ...rows.map((r) => [
    r.cfg,
    r.difficulty,
    r.pathogen,
    r.policy,
    r.wins,
    r.winPct,
    r.day,
    r.dead,
    r.cure,
    r.moves,
    r.lostAt,
    r.cured,
    r.eradicated,
    r.timeouts,
  ]),
];
const widths = header.map((_, i) => Math.max(...table.map((row) => row[i].length)));
const line = (row) => row.map((cell, i) => cell.padEnd(widths[i])).join("  ");

console.log(
  `\nCure sweep — ${opts.origins.length} origin(s) × ${opts.seeds} seeds, ` +
    `${opts.policies.length} policies, incomes ${opts.incomes.join("/")}, prices ×${opts.prices.join("/")}\n` +
    `shipped: income ${source.income} m/day, lab $${source.lab}m, rollout $${source.rollout}m, ` +
    `lockdown $${source.lockdown}m; the disease is played by autoEvolve, no genes, day cap ${opts.cap}\n`,
);
console.log(line(header));
console.log(widths.map((w) => "-".repeat(w)).join("  "));
for (const row of table.slice(1)) console.log(line(row));

const at = (config, difficulty, pathogen, policy) =>
  rows.find(
    (r) =>
      r.cfg === config.label &&
      r.difficulty === difficulty &&
      r.pathogen === pathogen &&
      r.policy === policy,
  );

console.log(`\n[${shipped.label}] what each policy is worth against doing nothing`);
for (const difficulty of opts.difficulties) {
  for (const pathogen of opts.pathogens) {
    const base = at(shipped, difficulty, pathogen, "idle");
    if (!base) continue;
    const parts = opts.policies
      .filter((p) => p !== "idle")
      .map((policy) => {
        const row = at(shipped, difficulty, pathogen, policy);
        if (!row) return `${policy} —`.padEnd(18);
        const { delta } = compare(base, row);
        return `${policy} ${sign(delta)}`.padEnd(18);
      });
    console.log(`  ${difficulty.padEnd(7)} ${pathogen.padEnd(9)} ${parts.join("")}`);
  }
}

if (configs.length > 1) {
  console.log(`\n[shipped vs the alternatives] every policy, pooled pathogens (world win rate)`);
  for (const config of configs) {
    if (config === shipped) continue;
    const parts = opts.policies.map((policy) => {
      const a = rows.filter((r) => r.cfg === shipped.label && r.policy === policy);
      const b = rows.filter((r) => r.cfg === config.label && r.policy === policy);
      const pooled = (list) =>
        list.reduce(
          (acc, r) => {
            acc.won += r.won;
            acc.n += r.n;
            return acc;
          },
          { won: 0, n: 0 },
        );
      const { delta, lo, hi, p } = compare(pooled(a), pooled(b));
      return `${policy} ${sign(delta)}`.padEnd(18) + ` (p=${fmtP(p)}) `;
    });
    console.log(`  ${config.label.padEnd(18)} ${parts.join("")}`);
  }
}

console.log(
  "\nThe prices and the income are one set: a row is only read against the shipped config, and the\n" +
    "policies are fixed so the difference between two rows is the constant, not a hand. `idle` is the\n" +
    "outbreak's own level — the floor every policy has to beat. A win is one of two endings: CURED (the\n" +
    "programme reached 100%) or ERAD (no active cases left and `ERADICATION.immuneShare` of the living\n" +
    "immune); TIMEOUT is a run still playing at the cap.\n",
);
