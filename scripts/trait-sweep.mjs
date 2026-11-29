#!/usr/bin/env node
// Trait sweep: does a symptom pay for its own severity?
//
// Every symptom in the plan costs DNA and brings severity, and severity is a liability: it speeds the
// world's research and suppresses contact. A trait is worth taking only if its infectivity and
// lethality are worth more than the severity it hands the world. This measures that directly, one
// trait at a time: play the full plan, then play the same plan with one symptom left out (and every
// trait that requires it, which is unbuildable without it), on the same seeds, in the same cells.
//
// A positive delta means the win rate went UP without the trait — the trait is a net loss, and the
// plan would be stronger without it. A negative delta means the trait earns its keep. Nothing is
// changed in the game: this is a measurement, and the ranking at the bottom is the result.
//
// Only symptoms the plan actually buys are ablated. A trait the plan never reaches cannot have a
// marginal value, and ablating it would compare a run against itself.
//
// An earlier `--mode=add` walked the plan and added one symptom at a time. It was removed: every rung
// before the lethality tail cannot kill anyone, so it produced 0% win rates and 2000-day timeouts
// instead of a ranking — the ladder measured "a pathogen that kills nothing" for its first eight
// rungs. Removal is the question a player actually faces: buy this or not.
//
//   npm run balance:traits
//   npm run balance:traits -- --seeds=200 --origin=westafrica
//   npm run balance:traits -- --seeds=200 --origin=usa --difficulty=normal,brutal
//   npm run balance:traits -- --quick --seeds=20     one cell (normal, precise) as a sanity check
//   npm run balance:traits -- --traits=s_fibrosis,s_organfailure
//
// Options:
//   --seeds=100                       how many seeds (1..n)
//   --difficulty=normal,brutal        (default: both)
//   --origin=westafrica               starting region (default: westafrica)
//   --policies=precise,human-limited  default: both
//   --traits=a,b,c                    ablate only these (default: every symptom in the plan)
//   --quick                           normal + precise only

import { createServer } from "vite";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { play, compare, sign, fmtP, PROFILES, GOOD_BUILD } from "./lib/balance.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const opts = {};
  for (const arg of argv) {
    const m = /^--([\w-]+)(?:=(.*))?$/.exec(arg);
    if (!m) throw new Error(`Unknown argument: ${arg}`);
    opts[m[1]] = m[2] ?? "true";
  }
  const seeds = opts.seeds ?? "100";
  const quick = opts.quick === "true";
  return {
    seeds: /^\d+$/.test(seeds)
      ? Array.from({ length: Number(seeds) }, (_, i) => i + 1)
      : seeds.split(",").map((s) => Number(s.trim())),
    difficulties: (opts.difficulty ?? (quick ? "normal" : "normal,brutal")).split(","),
    policies: (opts.policies ?? (quick ? "precise" : PROFILES.join(","))).split(","),
    origin: opts.origin ?? "westafrica",
    traits: opts.traits ? opts.traits.split(",") : null,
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

/** Everything that cannot be bought without `id`, transitively. */
function unbuildableWithout(id) {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const node of evo.NODES) {
      if (out.has(node.id)) continue;
      if ((node.requires ?? []).some((req) => out.has(req))) {
        out.add(node.id);
        grew = true;
      }
    }
  }
  return out;
}

// Only the symptoms the plan actually buys: the rest have no marginal value to measure.
const planSymptoms = GOOD_BUILD.filter((id) => evo.NODE_BY_ID[id]?.category === "symptom");
const targets = opts.traits ?? planSymptoms;
for (const id of targets) {
  if (!evo.NODE_BY_ID[id]) throw new Error(`Unknown trait: ${id}`);
}

function run(difficulty, policy, build) {
  const wins = [];
  for (const seed of opts.seeds) {
    wins.push(
      play({
        ...ctx,
        difficulty,
        pathogen: "bacteria",
        seed,
        plan: "none",
        origin: opts.origin,
        policy,
        build,
      }),
    );
  }
  const won = wins.filter((r) => r.win).length;
  return {
    won,
    n: wins.length,
    // The ablation is played on the same seeds, so the p-value is a paired one.
    outcomes: wins.map((r) => r.win),
    day: wins.reduce((a, r) => a + r.day, 0) / wins.length,
  };
}

const cells = [];
for (const difficulty of opts.difficulties) {
  for (const policy of opts.policies) cells.push({ difficulty, policy });
}

// The reference build is the same run for every ablation in a cell, so play it once per cell.
const bases = new Map();
for (const cell of cells) {
  bases.set(`${cell.difficulty}/${cell.policy}`, run(cell.difficulty, cell.policy, GOOD_BUILD));
}

const results = [];
for (const trait of targets) {
  const node = evo.NODE_BY_ID[trait];
  const dropped = unbuildableWithout(trait);
  const build = GOOD_BUILD.filter((id) => !dropped.has(id));
  const row = {
    trait,
    name: node.name,
    stats:
      `cost ${node.cost}` +
      (node.infectivity ? ` · inf ${node.infectivity}` : "") +
      (node.severity ? ` · sev ${node.severity}` : "") +
      (node.lethality ? ` · leth ${node.lethality}` : ""),
    cells: {},
  };
  for (const cell of cells) {
    const base = bases.get(`${cell.difficulty}/${cell.policy}`);
    const without = run(cell.difficulty, cell.policy, build);
    const { delta, p } = compare(base, without);
    row.cells[`${cell.difficulty}/${cell.policy}`] = {
      base: `${Math.round((base.won / base.n) * 100)}%`,
      without: `${Math.round((without.won / without.n) * 100)}%`,
      delta,
      p,
    };
  }
  results.push(row);
}

await server.close();

const cellKeys = cells.map((c) => `${c.difficulty}/${c.policy}`);
const header = ["TRAIT", "DATA", ...cellKeys.map((k) => `${k} Δ`)];
const table = [
  header,
  ...results.map((r) => [
    r.trait,
    r.stats,
    ...cellKeys.map((k) => `${sign(r.cells[k].delta)} (p=${fmtP(r.cells[k].p)})`),
  ]),
];
const widths = header.map((_, i) => Math.max(...table.map((row) => row[i].length)));
const line = (row) => row.map((cell, i) => cell.padEnd(widths[i])).join("  ");

console.log(
  `\nTrait sweep — bacteria on ${opts.difficulties.join("+")}, origin ${opts.origin}, ` +
    `${opts.seeds.length} seed(s)\n`,
);
console.log("positive Δ = the plan wins MORE without the trait, so the trait is a net loss\n");
console.log(line(header));
console.log(widths.map((w) => "-".repeat(w)).join("  "));
for (const row of table.slice(1)) console.log(line(row));

console.log("\nper cell, as played: without / with");
for (const cell of cellKeys) {
  console.log(`\n${cell}`);
  console.log("  " + "TRAIT".padEnd(16) + "WITHOUT".padEnd(9) + "WITH".padEnd(9) + "Δ");
  for (const r of results) {
    const c = r.cells[cell];
    console.log(
      "  " + r.trait.padEnd(16) + c.without.padEnd(9) + c.base.padEnd(9) + `${sign(c.delta)} (p=${fmtP(c.p)})`,
    );
  }
}

// The ranking the sweep exists for: mean Δ across the cells, worst first.
const ranked = results
  .map((r) => {
    const ds = cellKeys.map((k) => r.cells[k].delta);
    return {
      ...r,
      mean: ds.reduce((a, b) => a + b, 0) / ds.length,
      min: Math.min(...ds),
      significant: cellKeys.filter((k) => r.cells[k].p < 0.05).length,
    };
  })
  .sort((a, b) => b.mean - a.mean);

console.log("\nranking — mean Δ across the cells, net losses first\n");
for (const r of ranked) {
  const verdict = r.mean > 0 ? "net loss" : r.mean < 0 ? "earns its keep" : "flat";
  console.log(
    `  ${verdict.padEnd(15)} ${r.trait.padEnd(16)} mean ${sign(r.mean).padStart(6)} pt   ` +
      `worst ${sign(r.min).padStart(6)}   significant in ${r.significant}/${cellKeys.length} cells   ` +
      `(${r.stats})`,
  );
}
console.log("");
