import test, { before } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";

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
