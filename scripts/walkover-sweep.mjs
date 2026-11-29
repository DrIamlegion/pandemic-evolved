#!/usr/bin/env node
// Walkover sweep: reads the balance question off the game itself, one lever per row, on both execution
// profiles. A row is a full simulation to a win or a timeout, so it is a measurement of the shipped
// build unless a fix in `FIXES` moves one constant (or, via `FIX_OPTS`, plays the bot differently).
//
// The two questions it exists for. First, the profile gap: on every cell the bot that misses one sitting
// in four (human-limited) must not beat the same bot with nothing missed (`cadence`), because that
// lapse is the only part of the profile meant to be a limit. A gap at or below zero is healthy, and a
// small positive one reads as noise; that line also carries the `verdict` word the gap sweep prints, so
// `noise` here means the sign is not established on these seeds either. The cadence arm is measured whenever human-limited is, because
// without it the gap can only be read against `precise`, which mixes the lapse with a strategy: one
// purchase a day beats `precise` by itself on brutal bacteria and virus (+2.3 and +0.8 points over the
// two-origin pool at 200 seeds each, `npm run balance:walkover -- --seeds=200 --fixes=baseline` once
// per origin), and its own line below shows that. Second, the level: each cell has a
// table win rate it should sit on
// (from `TABLE` in `scripts/lib/table.mjs`), and the shipped result and gap are recorded at the
// constants they calibrated — `cureResist` and `deathCap` in
// `evolution.ts`, `WIN` / `RESEARCH` / `SPORE` in `sim.ts`, and the tree note above the symptom list.
//
// What lives here is only the levers a decision still points at: the rival of a shipped constant (the
// one that was rejected), the reproducer of a rejected mechanic, or an open question. The shipped value
// is the source, so it needs no fix of its own.
//
// Closed in earlier rounds, kept as the record — the numbers sit in the comments of the rules they
// would have changed, which is where a reader meets them. Every figure in this block is a cell those
// levers produced under the flat cure clock; the levers themselves were deleted from `FIXES` when
// their round closed, so the block is the record of a decision and not reproducible under today's
// clock. The rows below it — the ones still in `FIXES` — are measured under the shipped rule.
//   A globally faster or slower cure, dead-share research, a lab-capacity lever and a saturating
//   severity term all trade bacteria for fungus: normal's margin for fungus is a slow cure and
//   bacteria's is a fast kill, so one shared number cannot serve both. A slower cure lifts bacteria;
//   1.30 overcorrects.
//   Fear weighting, "severity costs care" and severity paying DNA (x2.4 / x4 / x6) close or narrow the
//   gap only by lifting every cell into a walkover (fungus 52% -> 54/100/100%, bacteria 62% -> 47/19/1%).
//   A research hump in severity is 36% more research at severity 0.5, where every pathogen lives.
//   The dead counting as reach (`TRANSMISSION.deadSource`) takes the gap to 0.0 in all six cells, but
//   every cell goes to 95-100% and, once the columns are re-trimmed, the gap flips sign (-25...-34).
//   The walkover that started it, normal bacteria, is fixed the way the data wants it: a per-pathogen
//   `cureResist` scoped to that column, shipped as 1.32 in the normal block. Under the priority cure the
//   column reads 58.8% precise / 60.0% human-limited over the two-origin pool at 200 seeds each, gene-free
//   (`npm run balance:walkover -- --seeds=200 --fixes=baseline`, run once per origin). That is below the
//   73.5% `TABLE` target by construction: the target is recorded with `REFERENCE_GENES`, and the same arm
//   with the loadout is `MEASURED`'s 72.8%.
//
//   npm run balance:walkover
//   npm run balance:walkover -- --seeds=200 --origin=westafrica
//   npm run balance:walkover -- --difficulty=brutal --fixes=bv170,dc12
//
// Options:
//   --seeds=100                             how many seeds (1..n)
//   --difficulty=normal,brutal              (default: both)
//   --origin=westafrica                     starting region (default: westafrica)
//   --fixes=baseline,bv170,sporeB           candidates to compare (default: all — a full sweep is slow)
//   --policies=precise,human-limited        default: both; `cadence` (one purchase a day, nothing
//                                           missed) is added automatically when human-limited is
//   --genes=atp,teracyte                    gene loadout the run starts with (default: none); pass
//                                           the same list to `balance:gap` to read one configuration

import { createServer } from "vite";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  play,
  mean,
  compare,
  sign,
  fmtP,
  verdict,
  VERDICT_LEGEND,
  PROFILES,
  CADENCE,
  SPORE_BUILD,
} from "./lib/balance.mjs";
import { TABLE, tableGap, PLAY, playGap } from "./lib/table.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PATHOGENS = ["bacteria", "virus", "fungus"];

const FIXES = {
  baseline: () => {},

  // --- virus reach (decided: transmissionCostMul 1 → 0.9 ships) ----------------------------------
  // Cheaper transmission is the reach axis a late buyer gains most from, and 0.9 is what ships, so
  // `vtr90` is now a no-op row: it reads identical to the baseline in every cell of this sweep. 0.82
  // is the row that still measures something — it drops normal virus from 56.0% to 46.0% precise and
  // 60.0% to 48.0% human-limited, and the profile gap does not pay for it (0.0 against +3.0 shipped) —
  // so it is measured and not shipped.
  vtr90: (evo) => (evo.PATHOGENS.virus.transmissionCostMul = 0.9),
  vtr82: (evo) => (evo.PATHOGENS.virus.transmissionCostMul = 0.82),
  // The other virus reach axis is how fast a seeded region fills, and it does not work: 1.22 lifts
  // normal virus to 60.0% precise but the cadence arm gains more, so the human−cadence gap opens to
  // -14.0 (p=0.04). Only the fast end is kept as the record.
  vsp122: (evo) => (evo.PATHOGENS.virus.spreadMul = 1.22),

  // --- fungus reach (decided: nothing ships) ------------------------------------------------------
  // Cheaper transmission front-loads a plan fungus cannot afford: normal collapses to 0.0% on all
  // three arms at 0.72. Spread is fungus's remaining reach lever and the step is steep — 1.26 takes
  // normal fungus from 39.0% to 32.0% precise, 47.0% to 20.0% human-limited and 54.0% to 33.0%
  // cadence — which is why 1.30 ships rather than anything lower.
  ftr72: (evo) => (evo.PATHOGENS.fungus.transmissionCostMul = 0.72),
  fsp126: (evo) => (evo.PATHOGENS.fungus.spreadMul = 1.26),

  // --- the severity term (decided: RESEARCH.severity stays 0) -------------------------------------
  // 0.001 on a 55-point tree nearly doubles the research rate, so the fair comparison is 0.002 at
  // speeds that halve the rate back — which is what the shipped 0.002 regime was doing anyway.
  sev001: (_evo, sim) => (sim.RESEARCH.severity = 0.001),
  sevM: (evo, sim) => {
    sim.RESEARCH.severity = 0.002;
    evo.DIFFICULTIES.normal.cure.speed = 2.4;
    evo.DIFFICULTIES.brutal.cure.speed = 4.2;
  },

  // --- brutal virus level (decided: 1.74 stays; 88.5 with the gap inside ±3 does not exist) --------
  // The resist ladder walks the level down (1.70: 94.0%, 1.74 shipped: 91.0, 1.75: 89.0, 1.78:
  // 84.0, at +3.0 / +3.0 / +5.0 / +7.0 human−cadence), and the four families below were measured to
  // see whether any of them lowers the level without the gap following it. None does: `bv175` gives
  // 89.0 / +5.0, `sv82` 97.0 / +1.0, `dv72` 94.0 / +4.0, `rv35` 79.0 / +3.0 (and takes bacteria down
  // 7.0 with it), `mu14` 95.0 / +4.0 and `vsp108` 86.0 / +5.0, so every row pays one requirement to
  // buy the other, and the resist is the cheapest lever per point of gap that leaves the other columns
  // alone. The numbers sit in the `cureResist` note in `evolution.ts`; the rows stay here as the record
  // of the search. Every figure here is this sweep's default: one origin, 100 seeds, gene-free, under
  // the shipped priority cure.
  bv170: (evo) => (evo.DIFFICULTIES.brutal.cureResist.virus = 1.7),
  bv178: (evo) => (evo.DIFFICULTIES.brutal.cureResist.virus = 1.78),
  bv175: (evo) => (evo.DIFFICULTIES.brutal.cureResist.virus = 1.75),
  // Care that survives: rescue scales the treatment term by the care a region has left as its dead
  // pile grows. It is the steepest level lever here by an order of magnitude (0.35 takes virus from
  // 91.0 to 79.0 and 0.38 to 69.0) and it pays for that with the whole tier — bacteria 99.0 → 92.0 →
  // 81.0 human-limited — so the virus gap it buys (+3.0 at 0.35, -4.0 at 0.38 against +3.0 shipped) is
  // not a trade one column can make on its own.
  rv35: (evo) => {
    evo.DIFFICULTIES.brutal.collapse.rescue = 0.35;
    evo.DIFFICULTIES.brutal.cureResist.virus = 1.74;
  },
  rv38: (evo) => {
    evo.DIFFICULTIES.brutal.collapse.rescue = 0.38;
    evo.DIFFICULTIES.brutal.cureResist.virus = 1.72;
  },
  // Detection: a lower threshold starts the global clock earlier, taking back the days the late
  // buyer is ahead by. It does nothing measurable: virus lands at 94.0% with a +4.0 gap against the
  // shipped 91.0 / +3.0 (p=0.25 and 0.34), and bacteria is identical to the seed.
  dv72: (evo) => {
    evo.DIFFICULTIES.brutal.detection = 0.72;
    evo.DIFFICULTIES.brutal.cureResist.virus = 1.72;
  },
  // Slower clock with the trim reverted: the level comes from the cure speed instead of the resist.
  // It cancels itself on the other two columns and leaves virus at 97.0% with a +1.0 gap, seven points
  // above the table, which is what a tier-wide lever does: it cannot put one column where the resist
  // had it without moving the tier.
  sv82: (evo) => {
    evo.DIFFICULTIES.brutal.cure.speed = 8.2;
    evo.DIFFICULTIES.brutal.cureResist.virus = 1.7;
  },
  // Genetic drift: a shorter interval gifts more free symptoms. It is virus-only (the other two
  // columns are identical to the seed) and it moves the wrong way — free traits are free lethality,
  // so 14 lifts the level to 95.0 and 13 and 12 take it to 100.0. The gap narrows at 13 and 12 (-1.0)
  // but not at 14 (+4.0 against +3.0 shipped), which is why the row stays: it is the one lever that
  // moved gap and level in the same direction, and the direction is a walkover.
  mu14: (evo) => (evo.PATHOGENS.virus.mutationDays = 14),
  // The level side of the same column: how fast a seeded region fills. It is the sharpest lever on
  // the level (1.08: 86.0, 1.05: 78.0, 1.02: 75.0) and the gap goes with it (+5.0 / +5.0 / +6.0), so
  // the low end is where the column would go if a walkover were the goal.
  vsp108: (evo) => (evo.PATHOGENS.virus.spreadMul = 1.08),
  vsp105: (evo) => (evo.PATHOGENS.virus.spreadMul = 1.05),
  vsp102: (evo) => (evo.PATHOGENS.virus.spreadMul = 1.02),
  mu13: (evo) => (evo.PATHOGENS.virus.mutationDays = 13),
  mu12: (evo) => (evo.PATHOGENS.virus.mutationDays = 12),
  // The two families that could not do it either: brutal's cure speed drags the tier off its table
  // with it (precise bacteria 94.0 → 86.0, virus 91.0 → 85.0, fungus 97.0 → 93.0) and cheaper
  // transmitters on top of the resist push the gap the wrong way instead of closing it (+5.0 against
  // +3.0). `combo85` is at the resist the game ships, so the row reads as the shipped build plus one
  // cheaper transmitter rather than as a bit-exact reproduction of an older 1.78.
  bs870: (evo) => {
    evo.DIFFICULTIES.brutal.cure.speed = 8.7;
    evo.DIFFICULTIES.brutal.cureResist.virus = 1.7;
  },
  combo85: (evo) => (evo.PATHOGENS.virus.transmissionCostMul = 0.85),

  // --- the spore mechanic (decided: not a reach lever, nothing ships) -----------------------------
  // `sporeB` is the shipped build plus the spore line, fired as soon as a charge is ready; `sporeB10`
  // is the same with ten charges. Normal fungus goes 39/47 → 0/3 (precise/human-limited) and brutal
  // 97/92 → 81/80 while bacteria and virus stay identical to the seed, and ten charges give the same
  // rows as six: the cooldown and the clean regions left bind, not the count.
  sporeB: () => {},
  sporeB10: (_evo, sim) => (sim.SPORE.charges = 10),

  // --- the win line (decided: WIN.deadShare stays 0.95) -------------------------------------------
  // A lost run ends at 94.0–94.5% dead on bacteria and fungus (85.5–88.0 on brutal virus), so 0.95
  // sits on the ceiling reach alone can reach: 0.955 costs brutal 6.0–13.0 points of its precise
  // column and 0.96 costs it 14.0–30.0.
  win955: (_evo, sim) => (sim.WIN.deadShare = 0.955),
  win96: (_evo, sim) => (sim.WIN.deadShare = 0.96),

  // --- severity paying DNA (decided: no) ----------------------------------------------------------
  dna84: (_evo, sim) => {
    sim.DNA_BONUS.cap = 1.5;
    sim.DNA_BONUS.scale = 100;
  },

  // --- brutal fungus gap (open: the cure ramp) ----------------------------------------------------
  // `cure.ramp` is how fast brutal's programme accelerates once it is running, so a lower ramp is time
  // the late buyer can still use: if the fungus gap is a cure race, this is the knob that gives the
  // slow profile back a few days at the end without touching the shape of the disease.
  br15: (evo) => (evo.DIFFICULTIES.brutal.cure.ramp = 1.5),
  br16: (evo) => (evo.DIFFICULTIES.brutal.cure.ramp = 1.6),
  br17: (evo) => (evo.DIFFICULTIES.brutal.cure.ramp = 1.7),
  br19: (evo) => (evo.DIFFICULTIES.brutal.cure.ramp = 1.9),

  // --- brutal fungus gap (decided: deathCap stays 0.01) ------------------------------------------
  // `deathCap` is how much of the world brutal can bury a day. It decides the fill race and nothing
  // about fungus: raising it leaves human-limited fungus at 92.0% at 0.012 and 0.014 while bacteria
  // reaches 100.0% and virus 98.0–100.0%, and 0.008 is the only setting that closes the fungus gap at
  // all — by overshooting it, fungus 89.0% against bacteria 85.0%, at the price of virus 68.0%.
  // Fungus's losses are a cure race, not a bury race.
  dc08: (evo) => (evo.DIFFICULTIES.brutal.deathCap = 0.008),
  dc12: (evo) => (evo.DIFFICULTIES.brutal.deathCap = 0.012),
  dc14: (evo) => (evo.DIFFICULTIES.brutal.deathCap = 0.014),
};

/**
 * Fixes that change how the bot plays rather than a constant. `sporeB` is the same build with the
 * spore line appended and fired; `sporeB10` does the same with ten charges instead of six. Nothing
 * else in the sweep passes these, so every other row is the shipped build played the shipped way.
 */
const FIX_OPTS = {
  sporeB: { build: SPORE_BUILD, spores: true },
  sporeB10: { build: SPORE_BUILD, spores: true },
};

function parseArgs(argv) {
  const opts = {};
  for (const arg of argv) {
    const m = /^--([\w-]+)(?:=(.*))?$/.exec(arg);
    if (!m) throw new Error(`Unknown argument: ${arg}`);
    opts[m[1]] = m[2] ?? "true";
  }
  const seeds = opts.seeds ?? "100";
  const difficulty = opts.difficulty ?? "normal,brutal";
  const policies = (opts.policies ?? PROFILES.join(",")).split(",").map((p) => p.trim());
  // The profile gap is quoted against a cadence-matched arm, so it measures the lapse and nothing else.
  if (policies.includes("human-limited") && !policies.includes(CADENCE)) policies.push(CADENCE);
  const fixes = (opts.fixes ?? Object.keys(FIXES).join(",")).split(",").map((f) => f.trim());
  for (const f of fixes) if (!FIXES[f]) throw new Error(`Unknown fix: ${f}`);
  return {
    seeds: /^\d+$/.test(seeds)
      ? Array.from({ length: Number(seeds) }, (_, i) => i + 1)
      : seeds.split(",").map((s) => Number(s.trim())),
    difficulties: difficulty.split(","),
    origin: opts.origin ?? "westafrica",
    policies,
    fixes,
    genes: (opts.genes ?? "").split(",").map((s) => s.trim()).filter(Boolean),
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
const source = {
  cureSpeed: evo.DIFFICULTIES.normal.cure.speed,
  brutalCureSpeed: evo.DIFFICULTIES.brutal.cure.speed,
  brutalCureResist: { ...evo.DIFFICULTIES.brutal.cureResist },
  brutalDeathCap: evo.DIFFICULTIES.brutal.deathCap,
  brutalCureRamp: evo.DIFFICULTIES.brutal.cure.ramp,
  brutalDetection: evo.DIFFICULTIES.brutal.detection,
  brutalRescue: evo.DIFFICULTIES.brutal.collapse.rescue,
  dnaBonus: { ...sim.DNA_BONUS },
  winDeadShare: sim.WIN.deadShare,
  severity: sim.RESEARCH.severity,
  virusSpread: evo.PATHOGENS.virus.spreadMul,
  virusTrans: evo.PATHOGENS.virus.transmissionCostMul,
  virusMutation: evo.PATHOGENS.virus.mutationDays,
  fungusSpread: evo.PATHOGENS.fungus.spreadMul,
  fungusTrans: evo.PATHOGENS.fungus.transmissionCostMul,
  spore: { ...sim.SPORE },
};

function restore() {
  evo.DIFFICULTIES.normal.cure.speed = source.cureSpeed;
  evo.DIFFICULTIES.brutal.cure.speed = source.brutalCureSpeed;
  evo.DIFFICULTIES.brutal.cureResist = { ...source.brutalCureResist };
  evo.DIFFICULTIES.brutal.deathCap = source.brutalDeathCap;
  evo.DIFFICULTIES.brutal.cure.ramp = source.brutalCureRamp;
  evo.DIFFICULTIES.brutal.detection = source.brutalDetection;
  evo.DIFFICULTIES.brutal.collapse.rescue = source.brutalRescue;
  Object.assign(sim.DNA_BONUS, source.dnaBonus);
  sim.WIN.deadShare = source.winDeadShare;
  sim.RESEARCH.severity = source.severity;
  evo.PATHOGENS.virus.spreadMul = source.virusSpread;
  evo.PATHOGENS.virus.transmissionCostMul = source.virusTrans;
  evo.PATHOGENS.virus.mutationDays = source.virusMutation;
  evo.PATHOGENS.fungus.spreadMul = source.fungusSpread;
  evo.PATHOGENS.fungus.transmissionCostMul = source.fungusTrans;
  Object.assign(sim.SPORE, source.spore);
}

function run(difficulty, pathogen, policy, fix) {
  const wins = [];
  for (const seed of opts.seeds) {
    const r = play({
      ...ctx,
      difficulty,
      pathogen,
      seed,
      plan: "none",
      origin: opts.origin,
      policy,
      build: FIX_OPTS[fix]?.build,
      fireSpores: FIX_OPTS[fix]?.spores ?? false,
      genes: opts.genes,
    });
    wins.push(r);
  }
  const won = wins.filter((r) => r.win).length;
  return {
    fix,
    difficulty,
    policy,
    pathogen,
    won,
    n: wins.length,
    // Same seeds in every row, so `compare` can test the pairs instead of the totals.
    outcomes: wins.map((r) => r.win),
    wins: `${won}/${wins.length}`,
    rate: `${Math.round((won / wins.length) * 100)}%`,
    day: mean(wins.map((r) => r.day)).toFixed(0),
    dead: `${mean(wins.map((r) => r.dead)).toFixed(1)}%`,
    cure: `${mean(wins.map((r) => r.cure)).toFixed(0)}%`,
  };
}

const rows = [];
for (const fix of opts.fixes) {
  restore();
  FIXES[fix](evo, sim);
  for (const difficulty of opts.difficulties) {
    for (const policy of opts.policies) {
      for (const pathogen of PATHOGENS) {
        rows.push(run(difficulty, pathogen, policy, fix));
      }
    }
  }
}
restore();

await server.close();

const header = ["FIX", "DIFFICULTY", "POLICY", "PATHOGEN", "WINS", "RATE", "DAYS", "DEAD", "CURE"];
const table = [
  header,
  ...rows.map((r) => [r.fix, r.difficulty, r.policy, r.pathogen, r.wins, r.rate, r.day, r.dead, r.cure]),
];
const widths = header.map((_, i) => Math.max(...table.map((row) => row[i].length)));
const line = (row) => row.map((cell, i) => cell.padEnd(widths[i])).join("  ");

console.log(
  `\nWalkover sweep — origin ${opts.origin}, ${opts.seeds.length} seed(s), ` +
    `genes ${opts.genes.join("+") || "none"}, ` +
    `shipped normal cure ${source.cureSpeed}, normal bacteria cure ×${evo.DIFFICULTIES.normal.cureResist.bacteria ?? 1}, ` +
    `severity pays 1+min(${source.dnaBonus.cap}, s/${source.dnaBonus.scale}) DNA\n`,
);
console.log(line(header));
console.log(widths.map((w) => "-".repeat(w)).join("  "));
for (const row of table.slice(1)) console.log(line(row));

const at = (fix, difficulty, policy, pathogen) =>
  rows.find(
    (r) =>
      r.fix === fix &&
      r.difficulty === difficulty &&
      r.policy === policy &&
      r.pathogen === pathogen,
  );
/**
 * The three cells of one comparison, formatted for a scoreboard line. Either side may be missing (a
 * difficulty or profile the caller did not run) and prints as a dash rather than throwing.
 */
const cells = (pickA, pickB) =>
  PATHOGENS.map((pathogen) => {
    const a = pickA(pathogen);
    const b = pickB(pathogen);
    if (!a || !b) return "—".padEnd(26);
    const { delta, p } = compare(a, b);
    return `${pathogen} ${sign(delta)} (p=${fmtP(p)})`.padEnd(26);
  }).join("");

// What each fix does against the shipped build, in every cell the run actually contains — the
// difficulty and policy lists are what the caller asked for, so nothing here assumes normal or
// human-limited was measured.
console.log("\neach fix against the shipped build, per cell (delta in points, p paired on the seeds)");
for (const fix of opts.fixes.filter((f) => f !== "baseline")) {
  for (const difficulty of opts.difficulties) {
    for (const policy of opts.policies) {
      const parts = cells(
        (pathogen) => at("baseline", difficulty, policy, pathogen),
        (pathogen) => at(fix, difficulty, policy, pathogen),
      );
      console.log(`  ${fix.padEnd(11)} ${difficulty.padEnd(7)} ${policy.padEnd(13)} ${parts}`);
    }
  }
}

// The profile gap, which is the other half of the question: if the bot that buys a trait at a time
// and misses one sitting in four beats the bot that spends the instant DNA lands, buying late pays.
// A healthy profile pair has a gap at or below zero, or a small positive one that reads as noise.
// The level half of the question, against both tables: `TABLE` for the precise ceiling, `PLAY` for the
// cadence level a deliberate player reaches. A single origin is printed as it is, because `MEASURED`
// and `PLAY` in table.mjs are the two-origin pool and comparing one origin to them would invent a gap.
if (opts.fixes.includes("baseline")) {
  console.log(
    `\nlevel against the tables — one origin (${opts.origin}), ${opts.seeds.length} seeds; ` +
      `TABLE (precise) and PLAY (cadence) in scripts/lib/table.mjs`,
  );
  console.log(
    "  not MEASURED or PLAY: both records are the westafrica+usa pool, so read the delta here, " +
      "never the level as if it were the pool",
  );
  const levelLine = (difficulty, policy, table, gap) =>
    PATHOGENS.map((pathogen) => {
      const row = at("baseline", difficulty, policy, pathogen);
      const target = table[difficulty]?.[pathogen];
      if (!row || target === undefined) return "—".padEnd(30);
      const rate = (row.won / row.n) * 100;
      return `${pathogen} ${rate.toFixed(1)} vs ${target} (${sign(gap(difficulty, pathogen, rate))})`.padEnd(30);
    }).join("");
  for (const difficulty of opts.difficulties) {
    console.log(`  ${difficulty.padEnd(8)} precise ${levelLine(difficulty, "precise", TABLE, tableGap)}`);
    if (opts.policies.includes(CADENCE)) {
      console.log(`  ${difficulty.padEnd(8)} cadence ${levelLine(difficulty, CADENCE, PLAY, playGap)}`);
    }
  }
}

/**
 * One gap line per fix and difficulty: each cell of `to` against `from`, in points and paired p. With
 * `mark`, a second line names the same cells with the `verdict` word the gap sweep prints, so the two
 * studies are read the same way.
 */
const gap = (title, from, to, mark = false) => {
  console.log(`\n${title}`);
  if (mark) {
    console.log(VERDICT_LEGEND);
    // 100 seeds on one origin need a swing of ~10 points to clear p<0.05, so `noise` here is "not
    // settled", never "the lapse is free".
    console.log(
      `  one origin (${opts.origin}), ${opts.seeds.length} seeds per arm: \`noise\` means the sign is not\n` +
        "  settled here, not that the lapse is free; the level verdict comes from `npm run balance:gap`\n" +
        "  (eight origins at 200 seeds).",
    );
  }
  for (const fix of opts.fixes) {
    for (const difficulty of opts.difficulties) {
      const pickA = (pathogen) => at(fix, difficulty, from, pathogen);
      const pickB = (pathogen) => at(fix, difficulty, to, pathogen);
      console.log(`  ${fix.padEnd(11)} ${difficulty.padEnd(7)} ${cells(pickA, pickB)}`);
      if (!mark) continue;
      const marks = PATHOGENS.map((pathogen) => {
        const a = pickA(pathogen);
        const b = pickB(pathogen);
        return `${pathogen} ${a && b ? verdict(compare(a, b)) : "—"}`;
      }).join(" · ");
      console.log(`  ${fix.padEnd(11)} ${difficulty.padEnd(7)} ${marks}`);
    }
  }
};

if (opts.policies.includes("human-limited")) {
  gap(
    "human-limited minus cadence, per cell (positive means missing a sitting still pays): the profile\n" +
      "gap, read against the same bot with nothing missed",
    CADENCE,
    "human-limited",
    true,
  );
  gap(
    "cadence minus precise, per cell (positive means one purchase a day pays): a strategy question, not\n" +
      "a profile one",
    "precise",
    CADENCE,
  );
}

console.log(
  "\nevery row uses the same seeds; the only thing that moves is the lever, and where `FIX_OPTS` says " +
    "so, the bot's build with it.\n",
);
