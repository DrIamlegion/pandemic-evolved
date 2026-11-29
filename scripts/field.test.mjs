import test, { before } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";

/**
 * The map's two player actions: field samples that spoil unless somebody harvests them, and the paid
 * vector corridor through a sealed border. Both are a function of seed and day, and neither may exist in
 * a headless run — that split is the reason the 222/288 gate and the cure sweep cannot move.
 */

const OUT = "node_modules/.cache/pandemic-field";
let evo;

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
  evo = await import(pathToFileURL(resolve(OUT, "evo-harness.mjs")).href);
});

const run = (over = {}) =>
  evo.startGame({
    diseaseName: "Field Strain",
    pathogen: "bacteria",
    difficulty: "normal",
    origin: "usa",
    seed: 7,
    ...over,
  });

/** A wave big enough that field teams would actually land, without ending the run. */
const seeded = (over = {}) => {
  const st = run(over);
  st.regions.usa.infected = 4_000;
  st.regions.mexico.infected = 3_000;
  st.regions.westeurope.infected = 2_600;
  return st;
};

const stepTo = (st, predicate, limit = 90) => {
  for (let i = 0; i < limit; i++) {
    if (predicate(st)) return true;
    evo.stepDay(st);
  }
  return predicate(st);
};

test("a sweep never grows a field sample: only a live run scatters them", () => {
  const sweep = seeded();
  assert.equal(sweep.live, false, "startGame is headless unless the caller asks for a player's run");
  for (let i = 0; i < 60; i++) {
    evo.stepDay(sweep);
    assert.equal(sweep.fieldSamples.length, 0, `day ${sweep.day}: a sweep has no field layer`);
  }

  const live = seeded({ live: true });
  assert.equal(live.live, true);
  assert.ok(stepTo(live, (st) => st.fieldSamples.length > 0), "a live run puts samples on the map");
  assert.ok(live.fieldSamples.length <= evo.FIELD_SAMPLE.max, "never more than two at once");
});

test("a sample spoils after five simulated days unless it is harvested", () => {
  const st = seeded({ live: true });
  assert.ok(stepTo(st, (s) => s.fieldSamples.length > 0));
  const sample = { ...st.fieldSamples[0] };
  assert.equal(sample.daysLeft, evo.FIELD_SAMPLE.life);
  assert.ok(sample.dna >= evo.FIELD_SAMPLE.minDna && sample.dna <= evo.FIELD_SAMPLE.maxDna);
  assert.equal(sample.id, `${sample.day}-${sample.iso}`, "the id names the day and the country");

  for (let i = 1; i <= evo.FIELD_SAMPLE.life - 1; i++) {
    evo.stepDay(st);
    const still = st.fieldSamples.find((entry) => entry.id === sample.id);
    assert.ok(still, `day ${i}: the sample is still in the field`);
    assert.equal(still.daysLeft, evo.FIELD_SAMPLE.life - i);
  }
  evo.stepDay(st);
  assert.equal(
    st.fieldSamples.find((entry) => entry.id === sample.id),
    undefined,
    "the fifth day takes it",
  );
});

test("harvesting pays the sample's DNA once and reports it on the news wire", () => {
  const st = seeded({ live: true });
  assert.ok(stepTo(st, (s) => s.fieldSamples.length > 0));
  const sample = { ...st.fieldSamples[0] };
  const before = st.dna;
  const earned = st.dnaEarned;

  assert.equal(evo.collectFieldSample(st, sample.id), sample.dna);
  assert.equal(st.dna, before + sample.dna);
  assert.equal(st.dnaEarned, earned + sample.dna);
  assert.equal(st.fieldSamples.some((entry) => entry.id === sample.id), false, "it leaves the map");
  assert.equal(st.news[0].milestone, false, "a harvest is atmosphere, not an interruption");
  assert.match(st.news[0].text, /^SAMPLE HARVESTED \/\/ \+\d DNA FROM [A-Z ]+$/);
  assert.equal(evo.collectFieldSample(st, sample.id), 0, "the same sample cannot be banked twice");
  assert.equal(st.dna, before + sample.dna);
});

test("the field layer is a function of seed and day", () => {
  const a = seeded({ live: true });
  const b = seeded({ live: true });
  for (let i = 0; i < 25; i++) {
    evo.stepDay(a);
    evo.stepDay(b);
  }
  assert.deepEqual(a.fieldSamples, b.fieldSamples, "two replays place the same samples");
  assert.ok(a.fieldSamples.length > 0);
});

test("a breach needs a closed border, a vector route, an open corridor and four DNA", () => {
  const st = run();
  assert.equal(evo.breachBlocked(st, "westeurope"), "BORDERS STILL OPEN");

  st.regions.westeurope.bordersClosed = true;
  assert.equal(evo.breachBlocked(st, "westeurope"), "REQUIRES AIR 1, WATER 1 OR BIRD 1");
  // Every one of the three routes is enough on its own.
  for (const id of evo.VECTOR_TRAITS) {
    const route = run();
    route.regions.westeurope.bordersClosed = true;
    route.purchased[id] = true;
    route.dna = 0;
    assert.equal(evo.breachBlocked(route, "westeurope"), "NEED 4 MORE DNA", `${id} opens the corridor`);
  }

  st.purchased.t_bird = true;
  st.dna = 3;
  assert.equal(evo.breachBlocked(st, "westeurope"), "NEED 1 MORE DNA");
  st.dna = 10;
  assert.equal(evo.breachBlocked(st, "westeurope"), null);
  assert.ok(evo.breachTarget(st, "westeurope"), "a neighbour is reachable");

  const cure = run({ mode: "cure" });
  assert.equal(evo.breachBlocked(cure, "westeurope"), "WORLD CHAIR ONLY WATCHES");
});

test("breach containment seeds the neighbour, charges four DNA and holds a ten-day cooldown", () => {
  const st = run();
  st.regions.westeurope.bordersClosed = true;
  st.purchased.t_air1 = true;
  st.dna = 10;
  const target = evo.breachTarget(st, "westeurope");
  const before = st.regions[target].infected;

  assert.equal(evo.breachContainment(st, "westeurope"), null);
  assert.equal(st.dna, 10 - evo.BREACH.cost);
  assert.ok(st.regions[target].infected > before, "the corridor lands cases across the border");
  assert.equal(st.breachDays.westeurope, st.day);
  assert.equal(st.news[0].milestone, true);
  assert.match(st.news[0].text, /^VECTOR BREACH \/\/ WESTERN EUROPE CORRIDOR INTO [A-Z ]+$/);

  assert.equal(evo.breachBlocked(st, "westeurope"), `COOLING DOWN // ${evo.BREACH.cooldown}D`);
  assert.equal(evo.breachContainment(st, "westeurope"), `COOLING DOWN // ${evo.BREACH.cooldown}D`);
  assert.equal(st.dna, 10 - evo.BREACH.cost, "a refused breach spends nothing");

  for (let i = 0; i < evo.BREACH.cooldown; i++) evo.stepDay(st);
  st.dna = 10;
  assert.equal(
    evo.breachBlocked(st, "westeurope"),
    null,
    "the border is ready for another corridor after ten days",
  );
});
