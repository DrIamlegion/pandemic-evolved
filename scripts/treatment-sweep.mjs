#!/usr/bin/env node
// Treatment-side sweep: the cure, not the kill — the only axis that moves normal.
//
// Reach and lethality are both "fill and kill sooner" axes, and both fail the same way: whatever
// moves a lost normal run the last six tenths of a point to the win line moves brutal's too, where
// bacteria has more headroom. The cure is the other side of that wire. A run ends when research
// hits 100%, so a cure that saves fewer people gives the slow pathogen the days it is short of,
// without letting fungus fill one more region.
//
// Measured at --seeds=200 on both origins (precise profile), against the game as it now ships — the
// care fade plus the 2000-day window. Pooled over both origins (400 runs):
//
//   rescue          normal  bacteria / virus / fungus      brutal  bacteria / virus / fungus
//   ×1.00 (base)    88.3% / 59.0% / 48.8%                   91.5% / 88.5% / 94.8%
//   (normal bacteria is 63.5% now: `normal.cureResist` in `src/game/evolution.ts` speeds research
//    against bacteria alone. Brutal and the other pathogens are byte-identical, so the deltas and
//    the verdicts below stand.)
//   ×0.95           92.8% / 66.0% / 64.8%                   92.3% / 88.8% / 96.5%
//   ×0.90           95.5% / 70.8% / 77.8%                   93.3% / 88.5% / 97.8%
//   ×0.85           98.8% / 74.5% / 89.3%                   93.5% / 88.3% / 98.5%
//   ×0.70           100.0% / 81.3% / 97.0%                  94.5% / 88.5% / 99.5%
//
// Treatment is still the only lever that moves fungus on normal at all, and it moves fungus three to
// five times as far as the others: at ×0.95 fungus gains +16.0 pt (p<0.001) where virus gains +7.0
// and bacteria +4.5, and on brutal the same value costs fungus +1.8 pt against bacteria's +0.8. The
// knee is ×0.95, and it is still not a fix:
//
//   normal  49% → 65%, but still behind virus, while bacteria climbs to 93% — normal gets easier for
//           every pathogen rather than fairer for fungus.
//   brutal  96.5% vs bacteria 92.3%, +4.3 pt (p=0.009) — over the bar that ruled out reach 1.33
//           (+4.0 pt, p=0.03). ×0.70 is +5.0 pt (p=0.002).
//
// Detection timing, the other cure-side knob, is inert. `stepDay` starts the cure clock when
// `ever >= 20e6` as well as on severity, and a severe build passes 20 million infected long before
// any severity threshold binds, so ×1.2 and ×1.4 reproduce the baseline row exactly — every
// pathogen, both difficulties, identical wins, days and dead share. Moving detection would mean
// moving that floor, which is a different change and would need its own measurement.
//
// Nothing is shipped from this sweep. A cure that saves 5% fewer people everywhere is a decision
// about how hard normal should be, not a correction of fungus: it lifts bacteria on normal to 93%
// and still leaves fungus behind it. What did ship is the late end of the same idea — treatment that
// fades as a region buries its people — which is `CARE` in `sim.ts`, measured by
// `npm run balance:care`.
//
// The sweep multiplies each difficulty's own constant, so every mode keeps its identity, and
// replays the same seeds against bacteria and virus played unchanged:
//
//   --axis=rescue      `collapse.rescue`, the share of the cure that actually reaches patients.
//                      ×0.85 means treatment saves 15% fewer of the infected.
//   --axis=detection   `detection`, the severity the world must see before it reacts. ×1.2 means the
//                      outbreak is spotted 20% later, so the cure clock starts later.
//
// The question each row answers is not "does fungus rise" — any weaker cure lifts every pathogen —
// but whether fungus rises *faster* than bacteria and virus, and whether brutal's gap against
// bacteria closes or opens.
//
//   npm run balance:treatment
//   npm run balance:treatment -- --axis=detection --seeds=200 --origin=usa
//
// Options:
//   --cure-mode=priority|global             which cure rule to sweep under (default: shipped priority);
//   --research-base=0.0015                  re-derivation lever: RESEARCH.base (0.0006 reproduces the
//                                           pre-recalibration clock);
//   --cure-speed=4.85,8.4                   re-derivation lever: cure.speed per difficulty, in order;
//   --genes=atp,teracyte                    gene loadout the runs start with;
//   --axis=rescue|detection                 which treatment constant to move (default: rescue);
//                                           detection is inert above the 20M floor, see above
//   --seeds=100                             how many seeds (1..n) or a comma list
//   --difficulty=all|casual,normal,brutal   (default: all)
//   --origin=westafrica                     starting region (default: westafrica)
//   --muls=1,0.85,0.7                       multipliers on the difficulty's own value
//   --policy=precise|human-limited          execution profile (default: precise)
//   --verbose                               print every run

import { createServer } from "vite";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { play, mean, compare, sign, fmtP } from "./lib/balance.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const AXES = {
  rescue: {
    label: "treatment saved",
    defaults: "1,0.85,0.7",
    read: (difficulty) => DIFFICULTIES[difficulty].collapse.rescue,
    write: (difficulty, value) => (DIFFICULTIES[difficulty].collapse.rescue = value),
  },
  detection: {
    label: "detection severity",
    defaults: "1,1.2,1.4",
    read: (difficulty) => DIFFICULTIES[difficulty].detection,
    write: (difficulty, value) => (DIFFICULTIES[difficulty].detection = value),
  },
};

function parseArgs(argv) {
  const opts = {};
  for (const arg of argv) {
    const m = /^--([\w-]+)(?:=(.*))?$/.exec(arg);
    if (!m) throw new Error(`Unknown argument: ${arg}`);
    opts[m[1]] = m[2] ?? "true";
  }
  const axis = opts.axis ?? "rescue";
  if (!AXES[axis]) throw new Error(`Unknown axis: ${axis} (use ${Object.keys(AXES).join(" or ")})`);
  const difficulty = opts.difficulty ?? "all";
  const seeds = opts.seeds ?? "100";
  const list = /^\d+$/.test(seeds)
    ? Array.from({ length: Number(seeds) }, (_, i) => i + 1)
    : seeds.split(",").map((s) => Number(s.trim()));
  return {
    axis,
    difficulties: difficulty === "all" ? ["casual", "normal", "brutal"] : difficulty.split(","),
    seeds: list,
    origin: opts.origin ?? "westafrica",
    muls: (opts.muls ?? AXES[axis].defaults).split(",").map((v) => Number(v.trim())),
    policy: opts.policy ?? "precise",
    verbose: opts.verbose === "true",
    // Re-calibration levers, so the cure axis can be checked under a different cure rule without
    // editing `sim.ts`. Same meaning as in `gap-sweep.mjs`; the default is the shipped rule.
    cureMode: opts["cure-mode"] ?? "priority",
    researchBase: opts["research-base"] === undefined ? undefined : Number(opts["research-base"]),
    cureSpeed:
      opts["cure-speed"] === undefined
        ? undefined
        : opts["cure-speed"].split(",").map((s) => Number(s.trim())),
    genes: (opts.genes ?? "").split(",").map((s) => s.trim()).filter(Boolean),
  };
}

const opts = parseArgs(process.argv.slice(2));
const axis = AXES[opts.axis];

const server = await createServer({
  root: ROOT,
  logLevel: "error",
  appType: "custom",
  server: { middlewareMode: true },
});
let sim;
let evo;
let regions;
let DIFFICULTIES;
try {
  sim = await server.ssrLoadModule("/src/game/sim.ts");
  evo = await server.ssrLoadModule("/src/game/evolution.ts");
  regions = await server.ssrLoadModule("/src/game/regions.ts");
  DIFFICULTIES = evo.DIFFICULTIES;
} catch (err) {
  await server.close();
  console.error("Could not load the simulation:", err);
  process.exit(1);
}

const ctx = { sim, evo, totalPop: regions.TOTAL_POP };

if (opts.researchBase !== undefined) sim.RESEARCH.base = opts.researchBase;
if (opts.cureSpeed) {
  opts.difficulties.forEach((difficulty, i) => {
    evo.DIFFICULTIES[difficulty].cure.speed = opts.cureSpeed[Math.min(i, opts.cureSpeed.length - 1)];
  });
}

function run(difficulty, pathogen) {
  const runs = opts.seeds.map((seed) => {
    const r = play({
      ...ctx,
      difficulty,
      pathogen,
      seed,
      plan: "none",
      origin: opts.origin,
      policy: opts.policy,
      genes: opts.genes,
      cureMode: opts.cureMode,
    });
    if (opts.verbose) {
      console.log(
        `  ${difficulty.padEnd(7)} ${pathogen.padEnd(9)} seed ${String(seed).padEnd(3)} ` +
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
    mul: opts.mul,
    setting: opts.setting,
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
for (const difficulty of opts.difficulties) {
  const base = axis.read(difficulty);
  for (const mul of opts.muls) {
    // The sweep moves the live constant; the source file is untouched.
    axis.write(difficulty, base * mul);
    opts.mul = mul;
    opts.setting = `${mul === 1 ? "base" : `×${mul}`} (${(base * mul).toFixed(2)})`;
    for (const pathogen of ["bacteria", "virus", "fungus"]) rows.push(run(difficulty, pathogen));
  }
  axis.write(difficulty, base);
}

await server.close();

const header = ["DIFFICULTY", "SETTING", "PATHOGEN", "WINS", "RATE", "DAYS", "DEAD", "LOST AT"];
const table = [
  header,
  ...rows.map((r) => [r.difficulty, r.setting, r.pathogen, r.wins, r.winPct, r.day, r.dead, r.lostAt]),
];
const widths = header.map((_, i) => Math.max(...table.map((row) => row[i].length)));
const line = (row) => row.map((cell, i) => cell.padEnd(widths[i])).join("  ");

console.log(
  `\nTreatment sweep — ${axis.label} (${opts.axis}), origin ${opts.origin}, ` +
    `${opts.seeds.length} seed(s), policy ${opts.policy}\n`,
);
console.log(line(header));
console.log(widths.map((w) => "-".repeat(w)).join("  "));
for (const row of table.slice(1)) console.log(line(row));

const at = (difficulty, mul, pathogen) =>
  rows.find((r) => r.difficulty === difficulty && r.mul === mul && r.pathogen === pathogen);

console.log("\nfungus movement against its own baseline");
for (const difficulty of opts.difficulties) {
  const base = at(difficulty, 1, "fungus");
  if (!base) continue;
  for (const mul of opts.muls.filter((m) => m !== 1)) {
    const row = at(difficulty, mul, "fungus");
    const { delta, lo, hi, p } = compare(base, row);
    console.log(
      `  ${difficulty.padEnd(7)} ×${String(mul).padEnd(5)} ${sign(delta).padStart(5)} pt   ` +
        `95% CI ${sign(lo)} to ${sign(hi)}   p=${fmtP(p)}   (${base.wins} → ${row.wins})`,
    );
  }
}

console.log("\nevery pathogen, so the gain can be compared rather than assumed");
for (const difficulty of opts.difficulties) {
  for (const mul of opts.muls.filter((m) => m !== 1)) {
    const parts = ["bacteria", "virus", "fungus"].map((pathogen) => {
      const { delta } = compare(at(difficulty, 1, pathogen), at(difficulty, mul, pathogen));
      return `${pathogen} ${sign(delta)}`.padEnd(16);
    });
    console.log(`  ${difficulty.padEnd(7)} ×${String(mul).padEnd(5)} ${parts.join("")}`);
  }
}

console.log("\nfungus vs the better of bacteria and virus — is it a walkover?");
for (const difficulty of opts.difficulties) {
  for (const mul of opts.muls) {
    const best = ["bacteria", "virus"]
      .map((pathogen) => at(difficulty, mul, pathogen))
      .filter(Boolean)
      .sort((a, b) => b.won / b.n - a.won / a.n)[0];
    const fungus = at(difficulty, mul, "fungus");
    const { delta, lo, hi, p } = compare(best, fungus);
    console.log(
      `  ${difficulty.padEnd(7)} ×${String(mul).padEnd(5)} ${sign(delta).padStart(5)} pt vs ` +
        `${best.pathogen} (${best.wins})   95% CI ${sign(lo)} to ${sign(hi)}   p=${fmtP(p)}`,
    );
  }
}

console.log(
  "\nboth rows of a difficulty share one constant, so a value that helps fungus on normal helps\n" +
    "bacteria and virus there too; the question is which of them gains more.\n",
);
