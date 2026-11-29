import test, { before } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";

/**
 * The four social meters in the real simulation: their starting values, their scale, their defaults on
 * an older state and their determinism. They are no longer inert — the three mechanics in
 * `ecosystem.ts` read them (tested in `social-mechanics-shadow.test.mjs`) — so this file does not pin
 * them and claim nothing else moves; the balance gate is what guards the win rate.
 *
 * The harness is the same one `scripts/replay.test.mjs` uses, so the simulation is bundled with the
 * app's own resolution rules instead of a second, slightly different import.
 */

const OUT = "node_modules/.cache/pandemic-eco";
let sim;

before(async () => {
  await build({
    configFile: false,
    logLevel: "error",
    ssr: { noExternal: true },
    build: {
      ssr: "scripts/sim-harness.ts",
      outDir: OUT,
      emptyOutDir: true,
      target: "node22",
      minify: false,
      rollupOptions: { output: { entryFileNames: "sim-harness.mjs" } },
    },
  });
  sim = await import(pathToFileURL(resolve(OUT, "sim-harness.mjs")).href);
});

const METERS = ["fear", "econStrain", "unrest", "compliance"];

function config(overrides = {}) {
  return {
    diseaseName: "SHADOW",
    pathogen: "bacteria",
    difficulty: "normal",
    origin: "usa",
    seed: 11,
    ...overrides,
  };
}

/** Play `days` of a run. */
function play(days, overrides = {}) {
  const st = sim.startGame(config(overrides));
  for (let day = 0; day < days; day++) sim.stepDay(st);
  return st;
}

/** Everything the gate and the cure sweep read, plus the RNG cursor and the day. */
function outcome(st) {
  return {
    day: st.day,
    phase: st.phase,
    rng: st.rng,
    dna: st.dna,
    dnaEarned: st.dnaEarned,
    credits: st.credits,
    cure: st.cure,
    researchCapacity: st.researchCapacity,
    detectedDay: st.detectedDay,
    totals: sim.totals(st),
    regions: Object.keys(st.regions)
      .sort()
      .map((id) => {
        const r = st.regions[id];
        return [id, r.infected, r.dead, r.immune, r.alert, r.dnaTiers, r.bordersClosed];
      }),
  };
}

function meters(st) {
  return Object.keys(st.regions)
    .sort()
    .map((id) => {
      const r = st.regions[id];
      return [id, r.fear, r.econStrain, r.unrest, r.compliance];
    });
}

test("a fresh run starts every country on the calm meters", () => {
  const st = sim.startGame(config());
  const ids = Object.keys(st.regions);
  assert.ok(ids.length > 20, "the world should have its regions");
  for (const id of ids) {
    const r = st.regions[id];
    assert.equal(r.fear, 10, `${id} fear`);
    assert.equal(r.econStrain, 10, `${id} econStrain`);
    assert.equal(r.unrest, 10, `${id} unrest`);
    assert.equal(r.compliance, 80, `${id} compliance`);
  }
});

test("the meters move with the outbreak and stay on their 0–100 scale", () => {
  const st = play(60);
  for (const region of Object.values(st.regions)) {
    for (const name of METERS) {
      const value = region[name];
      assert.ok(Number.isFinite(value), `${name} should be a number, read ${value}`);
      assert.ok(value >= 0 && value <= 100, `${name} should be clamped, read ${value}`);
    }
  }
  const regions = Object.values(st.regions);
  assert.ok(
    regions.some((r) => r.fear > 10),
    "an outbreak should make somebody afraid",
  );
  assert.ok(
    regions.some((r) => r.econStrain >= 10 && r.unrest >= 10),
    "the other meters should have moved too",
  );
});

test("the meters and the mechanics stay part of one deterministic run", () => {
  const a = play(60);
  const b = play(60);
  assert.deepEqual(outcome(a), outcome(b), "the same seed has to play the same game twice");
  assert.deepEqual(meters(a), meters(b));
  assert.deepEqual(a.social, b.social, "the mechanics' tallies are part of the run");
});

test("the cure chair plays the same game twice with the mechanics running", () => {
  assert.deepEqual(outcome(play(50, { mode: "cure" })), outcome(play(50, { mode: "cure" })));
});

test("a state from before this layer gains its meters instead of NaN", () => {
  const st = sim.startGame(config());
  for (const region of Object.values(st.regions)) {
    for (const name of METERS) delete region[name];
  }
  sim.stepDay(st);
  for (const region of Object.values(st.regions)) {
    for (const name of METERS) {
      const value = region[name];
      assert.ok(Number.isFinite(value), `${name} should be restored, read ${value}`);
      assert.ok(value >= 0 && value <= 100, `${name} should be clamped, read ${value}`);
    }
  }
});

test("the meters are part of the seed's run", () => {
  assert.deepEqual(meters(play(40)), meters(play(40)));
});

test("a fixture replays its meters exactly", () => {
  const fixture = sim.readFixture(
    "?seed=7&day=90&origin=usa&pathogen=virus&difficulty=normal",
  );
  assert.ok(fixture, "the fixture should parse");
  const a = sim.replayFixture(fixture);
  const b = sim.replayFixture(fixture);
  assert.deepEqual(meters(a), meters(b));
  assert.equal(a.day, 90, "the fixture should land on the day it names");
});
