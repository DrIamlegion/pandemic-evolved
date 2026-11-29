import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { compare, comparePaired, mcnemarExact, policyRules, HUMAN_LIMITS } from "./lib/balance.mjs";
import { gateFloor } from "./lib/table.mjs";

// The paired test decides every gap verdict the sweeps print, so its numbers are checked against
// values that can be written down by hand rather than against a previous run of itself.
const close = (actual, expected, eps = 1e-12) =>
  assert.ok(Math.abs(actual - expected) < eps, `${actual} is not ${expected}`);

/** The first `wins` seeds of `n` won, the rest lost. */
const outcomes = (wins, n) => Array.from({ length: n }, (_, i) => i < wins);

test("identical arms are not a difference", () => {
  const arms = outcomes(7, 10);
  const r = comparePaired(arms, arms);
  assert.equal(r.delta, 0);
  assert.equal(r.p, 1);
  assert.equal(r.lo, 0);
  assert.equal(r.hi, 0);
  assert.deepEqual(r.discordant, { baseOnly: 0, planOnly: 0 });
});

test("ten seeds that flip one way are the exact binomial, not an approximation", () => {
  // 2 x 0.5^10: every discordant pair is in the same direction.
  const r = comparePaired(Array(10).fill(true), Array(10).fill(false));
  assert.equal(r.delta, -100);
  close(r.p, 2 / 1024);
  // With no seed that disagrees the other way, the difference has no spread: the interval is a point.
  assert.equal(r.lo, -100);
  assert.equal(r.hi, -100);
  assert.deepEqual(r.discordant, { baseOnly: 10, planOnly: 0 });
});

test("nine against one is the exact two-sided tail", () => {
  // 2 x (C(10,0) + C(10,1)) / 2^10 = 22/1024.
  // Base wins nine of ten; the plan wins only the seed the base lost, so the pairs split 9 / 1.
  const base = Array.from({ length: 10 }, (_, i) => i < 9);
  const plan = base.map((_, i) => i === 9);
  const r = comparePaired(base, plan);
  assert.equal(r.delta, -80);
  close(r.p, 22 / 1024);
  close(mcnemarExact(9, 1), 22 / 1024);
  // Variance is (discordant - net^2 / n) / n^2 = (10 - 64/10) / 100, so the half-width is
  // 1.96 * sqrt(3.6) / 10 in points.
  close(r.lo, -80 - 1.96 * Math.sqrt(3.6) * 10, 1e-9);
  close(r.hi, -80 + 1.96 * Math.sqrt(3.6) * 10, 1e-9);
});

test("swapping the arms flips the sign and keeps the p", () => {
  const base = outcomes(8, 40);
  const plan = outcomes(13, 40);
  const forward = comparePaired(base, plan);
  const back = comparePaired(plan, base);
  close(forward.delta, -back.delta);
  close(forward.p, back.p);
  close(forward.lo, -back.hi);
  close(forward.hi, -back.lo);
});

test("only the discordant seeds are counted, so agreement is not evidence", () => {
  // 100 seeds both arms win, plus 6 the plan wins and the base loses.
  const base = [...Array(100).fill(true), ...Array(6).fill(false)];
  const plan = [...Array(100).fill(true), ...Array(6).fill(true)];
  const r = comparePaired(base, plan);
  close(r.delta, (6 / 106) * 100, 1e-9);
  close(r.p, 2 / 64);
  assert.deepEqual(r.discordant, { baseOnly: 0, planOnly: 6 });
});

test("the human arm cannot be relabelled into the cadence arm", () => {
  // The bug this replaces: a caller passing "human" matched neither derived flag and played the
  // cadence rules while the column said human, so human−cadence printed 0.0 in every cell.
  assert.throws(() => policyRules("human"), /unknown policy/);
  // A human arm that misses nothing is the cadence arm, not a second measurement of the same rules.
  assert.throws(() => policyRules("human-limited", 0), /is the cadence arm/);
  assert.deepEqual(policyRules("human-limited", 0.25), { oneADay: true, lapse: 0.25 });
  assert.deepEqual(policyRules("cadence"), { oneADay: true, lapse: 0 });
  assert.deepEqual(policyRules("precise"), { oneADay: false, lapse: 0 });
  // The shipped value is read at call time, so a sweep's override is what the guard checks.
  assert.equal(policyRules("human-limited").lapse, HUMAN_LIMITS.lapse);
});

test("the gate is a seed-count band, so a calibrated cell is not asked to win every seed", () => {
  // A level of 100 has no spread to make room for: casual's cell is all of its seeds, at any count, so
  // the rule needs no special case for the one cell that documents a clean sweep.
  assert.equal(gateFloor(100, 5), 100);
  assert.equal(gateFloor(100, 40), 100);
  // At five seeds a 60% cell cannot reject itself — two wins of five sit above the floor — so a gate on
  // that count passes a build on its way down. It is the reason the sweep plays 40, where the same 40%
  // is below the floor: the band is only as tight as the seed count allows.
  close(gateFloor(60, 5), 23.96, 0.005);
  assert.ok(40 > gateFloor(60, 5));
  close(gateFloor(60, 40), 47.26, 0.005);
  assert.ok(40 < gateFloor(60, 40));
});

test("the diagnostic flags reach the sweep instead of being dropped by its parse", async () => {
  // The bug this holds: `spread-sweep`'s parse rebuilt its result from a fixed field list, so
  // `--infectivity` and `--brutal-late` were already undefined when `applied` read them — every run
  // under those flags measured the shipped value, and the cells the comment quoted were never the
  // flag's. The banner is printed from `applied`, so it is the wiring itself that gets asserted: a
  // cell cannot say this at one seed, and a level that happens to match would say nothing.
  const root = fileURLToPath(new URL("..", import.meta.url));
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [
      "scripts/spread-sweep.mjs",
      "--seeds=1",
      "--difficulty=brutal",
      "--values=1.3",
      "--infectivity=3",
      "--brutal-late=2.0",
    ],
    { cwd: root },
  );
  assert.match(stdout, /infectivity forced to 3/);
  assert.match(stdout, /brutal-late forced to 2\.0/);
});

test("the gap sweep states its levers in its own banner, so a run says how it ran", async () => {
  // Same wiring check as above, for the levers the gap study carries: a run that overrode the cure clock
  // or fungus infectivity has to be tellable from a shipped one in its own log, or a cited figure has
  // lost its provenance. One seed is enough — the banner prints before the first run.
  const root = fileURLToPath(new URL("..", import.meta.url));
  const run = (flags) =>
    promisify(execFile)(
      process.execPath,
      [
        "scripts/gap-sweep.mjs",
        "--seeds=1",
        "--pathogens=fungus",
        "--difficulty=normal",
        "--origins=westafrica",
        ...flags,
      ],
      { cwd: root },
    ).then(({ stdout }) => stdout);
  const overridden = await run(["--infectivity=3", "--research-base=0.0006"]);
  assert.match(overridden, /, base 0\.0006/);
  assert.match(overridden, /, fungus infectivity 3/);
  const shipped = await run([]);
  assert.doesNotMatch(shipped, /fungus infectivity/);
  assert.doesNotMatch(shipped, /, base /);
});

test("the infectivity lever refuses a run it cannot move", async () => {
  // The flag sets fungus's base value only. Accepted on a bacteria run it would label a shipped run as
  // an overridden one, which is the failure this whole pair of tests exists for.
  const root = fileURLToPath(new URL("..", import.meta.url));
  const failure = await promisify(execFile)(
    process.execPath,
    [
      "scripts/gap-sweep.mjs",
      "--seeds=1",
      "--difficulty=normal",
      "--pathogens=bacteria",
      "--infectivity=3",
    ],
    { cwd: root },
  ).then(
    () => null,
    (err) => err,
  );
  assert.ok(failure, "the sweep must refuse the combination");
  assert.match(String(failure.stderr), /--infectivity only moves fungus/);

  const wrongDifficulty = await promisify(execFile)(
    process.execPath,
    [
      "scripts/spread-sweep.mjs",
      "--seeds=1",
      "--difficulty=normal",
      "--brutal-late=2.0",
    ],
    { cwd: root },
  ).then(
    () => null,
    (err) => err,
  );
  assert.ok(wrongDifficulty, "a normal-only run must refuse the brutal lever");
  assert.match(String(wrongDifficulty.stderr), /--brutal-late only applies to brutal/);
});

test("a row with no seed information falls back to the unpaired test", () => {
  const paired = compare({ won: 8, n: 10, outcomes: outcomes(8, 10) }, { won: 9, n: 10, outcomes: outcomes(9, 10) });
  assert.equal(paired.paired, true);
  assert.equal(paired.p, 1);
  const counts = compare({ won: 8, n: 10 }, { won: 9, n: 10 });
  assert.equal(counts.paired, false);
  assert.ok(counts.p > 0.5);
});
