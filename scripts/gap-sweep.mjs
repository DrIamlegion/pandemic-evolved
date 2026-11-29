#!/usr/bin/env node
// Gap sweep: is the profile gap a real asymmetry over starts, and which half of the human profile
// causes it? `walkover-sweep` answers "does the gap exist in this cell" for one start; this answers
// "does it hold over starts, and is it the cadence or the missed sittings".
//
// Three arms, played on the same seeds and paired seed by seed (McNemar):
//
//   precise     spends the instant a trait is affordable
//   cadence     one purchase per sitting, nothing missed             (the reference arm)
//   human       one purchase per sitting, HUMAN_LIMITS.lapse missed  (the shipped profile)
//
// The two human arms are the same function with only the lapse moved, so the cadence column isolates
// the cadence and the human column isolates the missed sittings. A handicap that raises the win rate is
// a defect in the profile, not a finding about the game, and which of the two rules does it decides
// whether the profile or the table is the thing to change. The VERDICT column reads that off the
// human−cadence pair, so a cell where the lapse gains is not quoted as that cell's level verdict.
//
// Two axes price the same arms under a second set of rules and compare them at the end:
//
//   --tax=global,section   every trait bought (shipped) or only the trait's own section
//                          (Plague Inc: Evolved's surcharge geometry)
//   --cure=priority,global each region's own outbreak funds research, at a 0.4 floor until the world
//                          notices (shipped), or the flat research-capacity stock it replaced
//
// Each question is whether the *rule* moves the waiting payoff, not whether it moves the level: a rule
// that lifts a cell to 100% has answered nothing, because the arms can no longer disagree there.
//
//   npm run balance:gap
//   npm run balance:gap -- --difficulty=normal,brutal   both tables in one run
//   npm run balance:gap -- --seeds=200 --pathogens=bacteria,virus
//   npm run balance:gap -- --pathogens=fungus --lapse=0.15
//   npm run balance:gap -- --tax=global,section         both tax geometries, compared at the end
//   npm run balance:gap -- --cure=global,priority       both cure drivers, compared at the end
//
// Options:
//   --seeds=200                             how many seeds (1..n) or a comma-separated list
//   --difficulty=brutal                     one or more of casual, normal, brutal
//   --origins=westafrica,usa,greenland,centralafrica,eastafrica,middleeast,oceania,russia
//   --pathogens=bacteria,virus,fungus
//   --lapse=0.25                            the shipped HUMAN_LIMITS.lapse, printed in the header
//   --genes=atp,teracyte                    gene loadout the run starts with (default: none, which
//                                           is what every table in lib/table.mjs was measured at)
//   --tax=global                            one or both of global, section (default: global, so a
//                                           cited figure keeps its runtime)
//   --cure=priority                         one or both of global, priority (default: shipped priority)
//   --cure-floor=0.4                        the priority arm's effort floor; 1 makes it level-neutral
//                                           at the start, so only a badly hit region adds effort
//   --research-base=0.0015                  re-derivation lever: RESEARCH.base (shipped 0.0015, shared
//                                           by all difficulties; 0.0006 is the pre-recalibration clock)
//   --cure-speed=4.85,8.4                    re-derivation lever: cure.speed per difficulty, in --difficulty
//                                           order (one value applies to every difficulty run)
//   --infectivity=3                          re-derivation lever: fungus innate infectivity (shipped 2),
//                                           so a claim about a point of it is a command and not an edit

import { createServer } from "vite";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { play, comparePaired, fmtP, sign, verdict, VERDICT_LEGEND, HUMAN_LIMITS } from "./lib/balance.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PATHOGENS = ["bacteria", "virus", "fungus"];
const DIFFICULTIES = ["casual", "normal", "brutal"];
const TAXES = ["global", "section"];
const CURES = ["global", "priority"];
/** Column label → the policy `play()` knows. The label is not the policy: "human" is human-limited. */
const ARMS = [
  ["precise", "precise"],
  ["cadence", "cadence"],
  ["human", "human-limited"],
];
const DEFAULT_ORIGINS = [
  "westafrica",
  "usa",
  "greenland",
  "centralafrica",
  "eastafrica",
  "middleeast",
  "oceania",
  "russia",
];
const HEADER = [
  "ORIGIN",
  "PRECISE",
  "CADENCE",
  "HUMAN",
  "CADENCE−PRECISE",
  "HUMAN−CADENCE",
  "HUMAN−PRECISE",
  "VERDICT",
];

function parseArgs(argv) {
  const opts = {};
  for (const arg of argv) {
    const m = /^--([\w-]+)(?:=(.*))?$/.exec(arg);
    if (!m) throw new Error(`Unknown argument: ${arg}`);
    opts[m[1]] = m[2] ?? "true";
  }
  const listed = (value, allowed, name) => {
    const items = value.split(",").map((s) => s.trim()).filter(Boolean);
    for (const item of items) {
      if (!allowed.includes(item)) throw new Error(`--${name} must be one of ${allowed.join(", ")}`);
    }
    return items;
  };
  // `policyRules` refuses a human arm with no lapse, because that arm is the cadence column; refusing
  // it here as well names the flag instead of a stack trace from inside the first run.
  const lapse = opts.lapse === undefined ? HUMAN_LIMITS.lapse : Number(opts.lapse);
  if (!(lapse > 0)) throw new Error("--lapse must be above 0: nothing missed is the cadence arm");
  const seeds = opts.seeds ?? "200";
  const pathogens = listed(opts.pathogens ?? PATHOGENS.join(","), PATHOGENS, "pathogens");
  // `--infectivity` sets one pathogen's base value, so running it against the other two would print a
  // banner naming a lever no run read. Refuse it here, where the flag can be named, instead of in a cell.
  if (opts.infectivity !== undefined && !pathogens.includes("fungus")) {
    throw new Error("--infectivity only moves fungus: pass --pathogens=fungus (or drop the flag)");
  }
  return {
    seeds: /^\d+$/.test(seeds)
      ? Array.from({ length: Number(seeds) }, (_, i) => i + 1)
      : seeds.split(",").map((s) => Number(s.trim())),
    difficulties: listed(opts.difficulty ?? "brutal", DIFFICULTIES, "difficulty"),
    origins: (opts.origins ?? DEFAULT_ORIGINS.join(",")).split(",").map((s) => s.trim()).filter(Boolean),
    pathogens,
    taxes: listed(opts.tax ?? "global", TAXES, "tax"),
    cures: listed(opts.cure ?? "priority", CURES, "cure"),
    cureFloor: opts["cure-floor"] === undefined ? undefined : Number(opts["cure-floor"]),
    researchBase: opts["research-base"] === undefined ? undefined : Number(opts["research-base"]),
    infectivity: opts.infectivity === undefined ? undefined : Number(opts.infectivity),
    cureSpeed:
      opts["cure-speed"] === undefined
        ? undefined
        : opts["cure-speed"].split(",").map((s) => Number(s.trim())),
    lapse,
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

const run = (policy, difficulty, origin, pathogen, tax, cure) =>
  opts.seeds.map((seed) =>
    play({
      ...ctx,
      difficulty,
      pathogen,
      seed,
      plan: "none",
      origin,
      policy,
      genes: opts.genes,
      taxScope: tax,
      cureMode: cure,
    }),
  );

// The shipped value; the cadence arm does not read it and `precise` never buys one at a time.
HUMAN_LIMITS.lapse = opts.lapse;
if (opts.cureFloor !== undefined) sim.PRIORITY_CURE.floor = opts.cureFloor;
// Re-calibration levers, so the cure clock can be moved against `TABLE` from the command line instead of
// by editing `sim.ts`. The defaults are the shipped constants; `--research-base=0.0006` with
// `--cure=global` reproduces the pre-recalibration rows. `--cure-speed` is one value per difficulty in
// --difficulty order (a single value applies to all of them).
if (opts.researchBase !== undefined) sim.RESEARCH.base = opts.researchBase;
if (opts.infectivity !== undefined) evo.PATHOGENS.fungus.infectivity = opts.infectivity;
if (opts.cureSpeed) {
  opts.difficulties.forEach((difficulty, i) => {
    evo.DIFFICULTIES[difficulty].cure.speed = opts.cureSpeed[Math.min(i, opts.cureSpeed.length - 1)];
  });
}

// One block per rule set: a run is priced and cured under one pair of rules from its first day.
const data = {};
for (const cure of opts.cures) {
  for (const tax of opts.taxes) {
    const key = `${cure}/${tax}`;
    data[key] = {};
    for (const difficulty of opts.difficulties) {
      data[key][difficulty] = {};
      for (const pathogen of opts.pathogens) {
        data[key][difficulty][pathogen] = {};
        for (const origin of opts.origins) {
          const cell = {};
          for (const [label, policy] of ARMS) cell[label] = run(policy, difficulty, origin, pathogen, tax, cure);
          data[key][difficulty][pathogen][origin] = cell;
        }
      }
    }
  }
}
await server.close();

const wins = (runs) => runs.map((r) => r.win);
const rate = (runs) => (wins(runs).filter(Boolean).length / runs.length) * 100;
const compare = (base, plan) => comparePaired(wins(base), wins(plan));
const show = (r) => `${sign(r.delta).padStart(6)} (p=${fmtP(r.p)})`;

console.log(
  `\nGap sweep — ${opts.difficulties.join("+")}, ${opts.seeds.length} seeds, ${opts.origins.length} origins, ` +
    `shipped lapse ${opts.lapse}, ` +
    `genes ${opts.genes.join("+") || "none"}, tax ${opts.taxes.join("+")}, cure ${opts.cures.join("+")}` +
    (opts.cures.includes("priority") ? ` (priority floor ${opts.cureFloor ?? "shipped"})` : "") +
    (opts.researchBase !== undefined ? `, base ${opts.researchBase}` : "") +
    (opts.cureSpeed ? `, cure speed ${opts.cureSpeed.join("/")}` : "") +
    (opts.infectivity !== undefined ? `, fungus infectivity ${opts.infectivity}` : ""),
);
console.log(`${VERDICT_LEGEND}\n`);

for (const cure of opts.cures) {
  for (const tax of opts.taxes) {
    const key = `${cure}/${tax}`;
    for (const difficulty of opts.difficulties) {
      for (const pathogen of opts.pathogens) {
        const byOrigin = data[key][difficulty][pathogen];
        const pooled = (arm) => opts.origins.flatMap((origin) => byOrigin[origin][arm]);
        const above = opts.origins.filter(
          (origin) => rate(byOrigin[origin].human) > rate(byOrigin[origin].precise),
        ).length;
        const rows = opts.origins.map((origin) => {
          const d = byOrigin[origin];
          const lapseGap = compare(d.cadence, d.human);
          return [
            origin,
            rate(d.precise).toFixed(1),
            rate(d.cadence).toFixed(1),
            rate(d.human).toFixed(1),
            show(compare(d.precise, d.cadence)),
            show(lapseGap),
            show(compare(d.precise, d.human)),
            verdict(lapseGap),
          ];
        });
        const total = compare(pooled("precise"), pooled("human"));
        const pooledLapse = compare(pooled("cadence"), pooled("human"));
        const table = [
          HEADER,
          ...rows,
          [
            "POOLED",
            rate(pooled("precise")).toFixed(1),
            rate(pooled("cadence")).toFixed(1),
            rate(pooled("human")).toFixed(1),
            show(compare(pooled("precise"), pooled("cadence"))),
            show(pooledLapse),
            show(total),
            verdict(pooledLapse),
          ],
        ];
        const w = HEADER.map((_, i) => Math.max(...table.map((row) => row[i].length)));
        const line = (row) => row.map((cell, i) => cell.padEnd(w[i])).join("  ").trimEnd();

        console.log(`${pathogen.toUpperCase()} — ${difficulty} — ${cure} cure, ${tax} tax`);
        console.log(line(HEADER));
        console.log(w.map((x) => "-".repeat(x)).join("  "));
        for (const row of rows) console.log(line(row));
        console.log(line(table[table.length - 1]));
        console.log(
          `  pooled discordant on human−precise: ${total.discordant.planOnly} seeds human only, ` +
            `${total.discordant.baseOnly} precise only; human above precise on ${above}/${opts.origins.length} origins\n`,
        );
      }
    }
  }
}

// A comparison block only makes sense with two rule sets on that axis: one has nothing to compare to.
function comparison(baseKey, armKey, title, baseName, armName) {
  const rows = [];
  for (const difficulty of opts.difficulties) {
    for (const pathogen of opts.pathogens) {
      const cell = (key, arm) => opts.origins.flatMap((origin) => data[key][difficulty][pathogen][origin][arm]);
      const gap = (key) => compare(cell(key, "precise"), cell(key, "cadence"));
      const baseGap = gap(baseKey);
      const armGap = gap(armKey);
      rows.push([
        `${pathogen} ${difficulty}`,
        `${rate(cell(baseKey, "precise")).toFixed(1)} / ${rate(cell(armKey, "precise")).toFixed(1)}`,
        `${rate(cell(baseKey, "cadence")).toFixed(1)} / ${rate(cell(armKey, "cadence")).toFixed(1)}`,
        `${rate(cell(baseKey, "human")).toFixed(1)} / ${rate(cell(armKey, "human")).toFixed(1)}`,
        `${sign(baseGap.delta)} / ${sign(armGap.delta)}`,
        show(compare(cell(baseKey, "precise"), cell(armKey, "precise"))),
        show(compare(cell(baseKey, "cadence"), cell(armKey, "cadence"))),
        sign(armGap.delta - baseGap.delta),
      ]);
    }
  }
  const head = [
    "CELL",
    "PRECISE",
    "CADENCE",
    "HUMAN",
    "CADENCE−PRECISE",
    `${baseName.toUpperCase()}→${armName.toUpperCase()} PRECISE`,
    `${baseName.toUpperCase()}→${armName.toUpperCase()} CADENCE`,
    "GAP SHIFT",
  ];
  const table = [head, ...rows];
  const w = head.map((_, i) => Math.max(...table.map((row) => row[i].length)));
  const line = (row) => row.map((cell, i) => cell.padEnd(w[i])).join("  ").trimEnd();
  console.log(title);
  console.log(line(head));
  console.log(w.map((x) => "-".repeat(x)).join("  "));
  for (const row of rows) console.log(line(row));
  console.log(
    `\n  Rates are ${baseName} / ${armName}. CADENCE−PRECISE is what one purchase per sitting is worth;\n` +
      `  GAP SHIFT is that value under ${armName} minus under ${baseName}, the rule's effect on waiting.\n` +
      `  PRECISE and CADENCE columns are the paired ${baseName}→${armName} move of each arm on the same seeds.\n`,
  );
}

if (opts.cures.length > 1) {
  const [baseCure, armCure] = opts.cures;
  comparison(
    `${baseCure}/${opts.taxes[0]}`,
    `${armCure}/${opts.taxes[0]}`,
    `CURE — ${armCure} against ${baseCure}, same seeds, paired, ${opts.taxes[0]} tax`,
    baseCure,
    armCure,
  );
}
if (opts.taxes.length > 1) {
  const [baseTax, armTax] = opts.taxes;
  comparison(
    `${opts.cures[0]}/${baseTax}`,
    `${opts.cures[0]}/${armTax}`,
    `GEOMETRY — ${armTax} tax against ${baseTax}, same seeds, paired, ${opts.cures[0]} cure`,
    baseTax,
    armTax,
  );
}
