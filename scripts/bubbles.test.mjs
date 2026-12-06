import test, { before } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";
import { groupAwards } from "../src/game/awards.ts";

/**
 * DNA awards on the map: how long they stay, what a thumb gets, and what a held clock means.
 *
 * The lifetime is counted in simulation days, never in wall time — that is the whole reason a paused
 * run (the lab page, a card, the briefing) can promise that nothing expires while the player reads.
 * These tests hold that contract from the simulation's side; the app's clock is what stops the days.
 */

const OUT = "node_modules/.cache/pandemic-bubbles";
let sim;

before(async () => {
  await build({
    configFile: false,
    logLevel: "error",
    ssr: { noExternal: true },
    build: {
      ssr: "scripts/evo-harness.ts",
      outDir: OUT,
      emptyOutDir: true,
      target: "node22",
      minify: false,
      rollupOptions: { output: { entryFileNames: "evo-harness.mjs" } },
    },
  });
  sim = await import(pathToFileURL(resolve(OUT, "evo-harness.mjs")).href);
});

/** A player's run: `live` is the flag the app sets, and the one the longer window hangs on. */
const run = (live = true) =>
  sim.startGame({
    diseaseName: "Award Strain",
    pathogen: "bacteria",
    difficulty: "normal",
    origin: "usa",
    seed: 7,
    mode: "pathogen",
    live,
  });

/** A run with at least one award on the plate, and the award it is named by. */
const withBubble = () => {
  const st = run();
  let guard = 0;
  while (st.bubbles.length === 0 && guard++ < 60) sim.stepDay(st);
  assert.ok(st.bubbles.length > 0, "the run should have produced an award");
  return { st, bubble: st.bubbles[0] };
};

test("an award is worth DNA on the plate for its whole lifetime", () => {
  assert.equal(sim.BUBBLE.lifeDays, 2, "the baseline is two days, not one");
  const { st, bubble } = withBubble();
  const purse = st.dna;
  const born = bubble.bornDay;

  // The first tick after it appears: still on the plate, still unbanked.
  sim.stepDay(st);
  assert.equal(st.day, born + 1);
  assert.ok(
    st.bubbles.some((b) => b.id === bubble.id),
    "the award is still tappable a day later",
  );
  assert.equal(st.dna, purse, "and nothing was banked behind the player's back");

  // The second tick: the lifetime is spent, the run banks it.
  sim.stepDay(st);
  assert.equal(
    st.bubbles.some((b) => b.id === bubble.id),
    false,
    "the award leaves the plate at the end of its days",
  );
  assert.ok(st.dna >= purse + bubble.amount, "its DNA is banked, not lost");
});

test("a touch screen gets half again as long", () => {
  assert.equal(sim.BUBBLE.touchLifeDays, sim.BUBBLE.lifeDays * 1.5, "+50% on a thumb");
  assert.equal(run().bubbleLife, sim.BUBBLE.lifeDays, "a fresh run starts at the desk clock");

  // What the app does for a coarse pointer: the run itself carries the longer clock.
  const st = run();
  st.bubbleLife = sim.BUBBLE.touchLifeDays;
  let guard = 0;
  while (st.bubbles.length === 0 && guard++ < 60) sim.stepDay(st);
  const bubble = st.bubbles[0];
  for (let i = 0; i < sim.BUBBLE.lifeDays - 1; i++) sim.stepDay(st);
  assert.ok(
    st.bubbles.some((b) => b.id === bubble.id),
    "a desk run would have banked it by now",
  );

  const resumed = sim.deserializeRun(sim.serializeRun(st));
  assert.equal(resumed.bubbleLife, sim.BUBBLE.touchLifeDays, "the run, not the device, holds it");
});

test("a calibrated arm keeps the one-day clock the gate was measured at", () => {
  const st = run(false);
  let guard = 0;
  while (st.bubbles.length === 0 && guard++ < 60) sim.stepDay(st);
  const bubble = st.bubbles[0];
  const purse = st.dna;
  sim.stepDay(st);
  assert.equal(
    st.bubbles.some((b) => b.id === bubble.id),
    false,
    "a sweep's award is banked on the next day, exactly as v1.3 did",
  );
  assert.ok(st.dna >= purse + bubble.amount);
});

test("clicking banks the award at once, and only once", () => {
  const { st, bubble } = withBubble();
  const purse = st.dna;
  assert.equal(sim.popBubble(st, bubble.id), bubble.amount);
  assert.equal(st.dna, purse + bubble.amount);
  assert.equal(sim.popBubble(st, bubble.id), 0, "the second click finds nothing");
  assert.equal(st.dna, purse + bubble.amount);
});

test("a country holding two awards is one badge that collects both", () => {
  // Awards spawn per country per day and live for two or three days, so a growing country holds two
  // routinely. Keyed by region, the map drew only the newest and the older one sat unclickable.
  const groups = groupAwards([
    { id: 4, regionId: "usa", amount: 3 },
    { id: 5, regionId: "brazil", amount: 2 },
    { id: 6, regionId: "usa", amount: 1 },
  ]);
  assert.equal(groups.length, 2, "one badge per country, not one per award");
  const usa = groups.find((group) => group.regionId === "usa");
  assert.equal(usa.amount, 4, "the badge shows what the country is holding");
  assert.deepEqual(usa.ids, [4, 6], "oldest first, so one tap banks both");
  assert.deepEqual(groups.find((group) => group.regionId === "brazil").ids, [5]);
  assert.deepEqual(groupAwards([]), [], "an empty plate draws nothing");
});

test("a live run really does hold two awards in one country", () => {
  // The grouping above is only worth anything if the state produces the case; this is the run that
  // did, without a synthetic plate.
  const st = run();
  let seen = false;
  for (let i = 0; i < 120 && st.phase === "playing" && !seen; i++) {
    sim.stepDay(st);
    const counts = new Map();
    for (const bubble of st.bubbles) counts.set(bubble.regionId, (counts.get(bubble.regionId) ?? 0) + 1);
    seen = [...counts.values()].some((count) => count > 1);
  }
  assert.ok(seen, "a growing country holds more than one award at once");
  assert.ok(groupAwards(st.bubbles).length <= st.bubbles.length);
});

test("an award that does not fit on the plate is banked, not deleted", () => {
  const st = run();
  let guard = 0;
  while (st.bubbles.length === 0 && guard++ < 60) sim.stepDay(st);
  // Fill the plate with awards born today: none of them is due this tick, so the only way the purse
  // grows is an award that was pushed while the plate was already full.
  st.bubbles = Array.from({ length: sim.BUBBLE.max }, (_, i) => ({
    id: 10_000 + i,
    regionId: st.origin,
    amount: 1,
    bornAt: 0,
    bornDay: st.day,
  }));
  st.nextDnaAt = 0; // the growth loop awards at least once this tick
  const earned = st.dnaEarned;
  sim.stepDay(st);
  assert.equal(st.bubbles.length, sim.BUBBLE.max, "the plate keeps its width");
  assert.ok(
    st.dnaEarned > earned,
    "the award that could not fit is banked the day the map ran out of room",
  );
});

test("a run set down mid-award comes back with the same awards", () => {
  // The app holds the clock while a card or the lab is open: no day passes, so no lifetime does, and
  // the pending DNA is part of the save rather than something the tab must keep alive.
  const { st } = withBubble();
  const ids = st.bubbles.map((b) => b.id);
  const purse = st.dna;
  const resumed = sim.deserializeRun(sim.serializeRun(st));
  assert.deepEqual(
    resumed.bubbles.map((b) => b.id),
    ids,
    "the plate is unchanged by the round trip",
  );
  assert.equal(resumed.dna, purse);
  assert.equal(resumed.day, st.day, "no day was spent on the way through storage");
});
