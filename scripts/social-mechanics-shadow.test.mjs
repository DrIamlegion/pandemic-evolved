import test, { before } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";

/**
 * The three social mechanics against the real simulation: a line across a sealed border, a riot that
 * cannot hold a country forever, and a reservoir left behind where nobody tests. The rules themselves
 * are unit-tested in `social-mechanics.test.mjs`; this file checks that the tick calls them, that the
 * numbers reach the state, and that an old save still opens.
 */

const OUT = "node_modules/.cache/pandemic-social";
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

function config(overrides = {}) {
  return {
    diseaseName: "SOCIAL",
    pathogen: "bacteria",
    difficulty: "normal",
    origin: "usa",
    seed: 11,
    ...overrides,
  };
}

const allRegions = (st) => Object.values(st.regions);

test("a sealed, strained world opens a wave of lines, counted once", () => {
  const st = sim.startGame(config());
  for (const r of allRegions(st)) {
    r.bordersClosed = true;
    r.econStrain = 70;
    r.alert = 80;
  }
  sim.stepDay(st);
  const open = allRegions(st).filter((r) => r.smugglingActive).length;
  assert.ok(open > 10, `a strained closure should open lines everywhere, saw ${open}`);
  assert.equal(st.social.smuggling, 1, "one wave is one episode, not one per country");
  assert.equal(st.social.smugglingOn, true);
});

test("a line closes with the border and counts again when it reopens", () => {
  const st = sim.startGame(config({ seed: 12 }));
  for (const r of allRegions(st)) {
    r.bordersClosed = true;
    r.econStrain = 70;
    r.alert = 80;
  }
  sim.stepDay(st);
  assert.equal(st.social.smuggling, 1);
  for (const r of allRegions(st)) r.bordersClosed = false;
  sim.stepDay(st);
  assert.equal(allRegions(st).some((r) => r.smugglingActive), false, "an open border ends the line");
  assert.equal(st.social.smugglingOn, false);
  for (const r of allRegions(st)) {
    r.bordersClosed = true;
    r.econStrain = 70;
  }
  sim.stepDay(st);
  assert.equal(st.social.smuggling, 2, "a second wave is a second episode");
});

test("a line carries a trickle across a sealed border, not a wave", () => {
  const play = (econStrain) => {
    const st = sim.startGame(config({ seed: 3 }));
    for (const r of allRegions(st)) {
      r.infected = 1_000_000;
      r.dead = 0;
      r.immune = 0;
      r.bordersClosed = true;
      r.alert = 80;
      r.econStrain = econStrain;
    }
    sim.stepDay(st);
    return sim.totals(st);
  };
  const withLine = play(70);
  const noLine = play(40);
  assert.ok(withLine.infected > noLine.infected, "a line should seed the neighbours");
  const extra = withLine.infected - noLine.infected;
  assert.ok(
    extra > 0 && extra < withLine.infected * 0.01,
    `the trickle should stay small next to the outbreak, added ${extra}`,
  );
});

test("a riot holds a country for at most 35 days, then releases it", () => {
  const st = sim.startGame(config({ seed: 9 }));
  const id = "usa";
  let streak = 0;
  let longest = 0;
  for (let day = 0; day < 60; day++) {
    const r = st.regions[id];
    r.unrest = 90;
    r.compliance = 20;
    sim.stepDay(st);
    if (st.regions[id].riotActive) {
      streak += 1;
      longest = Math.max(longest, streak);
    } else {
      streak = 0;
    }
    assert.ok(st.regions[id].riotDays <= 35, "the streak counter is capped by the mechanic");
  }
  assert.ok(longest > 0, "the tick should actually start a riot");
  assert.ok(longest <= 35, `a riot ran ${longest} days in a row`);
  assert.ok(st.social.riots >= 1, "the run should have counted the riot");
});

test("a quiet country nobody tests leaves a reservoir", () => {
  const st = sim.startGame(config({ seed: 11 }));
  for (let day = 0; day < 12; day++) sim.stepDay(st);
  st.cure = 0;
  for (const r of allRegions(st)) {
    r.infected = 0;
    r.dead = 0;
    r.immune = 0;
    r.alert = 0;
    r.fear = 10;
    r.compliance = 80;
  }
  sim.stepDay(st);
  const quiet = allRegions(st).filter((r) => r.dormantReservoir > 0).length;
  assert.ok(quiet > 0, "a country at zero cases with no fear should keep some of them");
  assert.ok(st.social.reservoirs >= 1, "the run should have counted the reservoir");
  assert.ok(st.social.reservoirs <= 6, "no run is allowed to be all reservoirs");
});

test("a state from before the mechanics gains them instead of crashing", () => {
  const st = sim.startGame(config());
  delete st.social;
  for (const r of allRegions(st)) {
    delete r.smugglingActive;
    delete r.riotActive;
    delete r.riotDays;
    delete r.dormantReservoir;
    delete r.reservoirDay;
  }
  sim.stepDay(st);
  assert.equal(st.social.smugglingOn, false);
  assert.equal(st.social.smuggling, 0);
  for (const r of allRegions(st)) {
    assert.equal(typeof r.smugglingActive, "boolean");
    assert.equal(typeof r.riotActive, "boolean");
    assert.equal(r.riotDays, 0);
    assert.equal(r.dormantReservoir, 0);
    assert.equal(r.reservoirDay, 0);
  }
});

test("the mechanics are part of the seed's run, not a second draw", () => {
  const run = () => {
    const st = sim.startGame(config({ seed: 21, pathogen: "virus" }));
    for (let day = 0; day < 45; day++) sim.stepDay(st);
    return st;
  };
  const a = run();
  const b = run();
  assert.deepEqual(a.social, b.social);
  assert.deepEqual(
    allRegions(a).map((r) => [r.smugglingActive, r.riotActive, r.riotDays, r.dormantReservoir]),
    allRegions(b).map((r) => [r.smugglingActive, r.riotActive, r.riotDays, r.dormantReservoir]),
  );
});
