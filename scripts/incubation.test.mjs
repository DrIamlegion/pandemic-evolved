import test, { before } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";

/**
 * Mutation incubation and genetic synergies, as the player sees them: one dish at a time, a
 * deterministic 3–7 day culture, half the DNA back when it is abandoned, and a pair that only pays
 * once both halves were grown. The calibrated tables are the other side of this file: `buyNode` —
 * the clock's purchase and every sweep's — must still land instantly and must never light a synergy.
 */

const OUT = "node_modules/.cache/pandemic-culture";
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

const run = (pathogen = "bacteria", mode = "pathogen") =>
  evo.startGame({
    diseaseName: "Culture Strain",
    pathogen,
    difficulty: "normal",
    origin: "usa",
    seed: 7,
    mode,
  });

const days = (st, n) => {
  for (let i = 0; i < n; i++) evo.stepDay(st);
};

/** A trait's own line, so the test reads the numbers the data carries. */
const inf = (id) => evo.NODE_BY_ID[id].infectivity ?? 0;

test("the culture clock is 3 to 7 days and pathogen-specific", () => {
  const tiers = ["t_air1", "t_air2", "t_air3"];
  for (const id of tiers) {
    const node = evo.NODE_BY_ID[id];
    const virus = evo.incubationDays(node, "virus");
    const bacteria = evo.incubationDays(node, "bacteria");
    const fungus = evo.incubationDays(node, "fungus");
    assert.equal(virus, bacteria - 1, `${id}: a virus grows a day quicker`);
    assert.equal(fungus, bacteria + 1, `${id}: a fungus a day slower`);
    for (const d of [virus, bacteria, fungus]) {
      assert.ok(d >= 3 && d <= 7, `${id}: ${d} days is inside the promised 3–7`);
    }
  }
  // Tier is the other half of the duration: a deeper mutation takes longer.
  assert.equal(evo.incubationDays(evo.NODE_BY_ID.t_air1, "bacteria"), 4);
  assert.equal(evo.incubationDays(evo.NODE_BY_ID.t_air2, "bacteria"), 5);
  assert.equal(evo.incubationDays(evo.NODE_BY_ID.t_air3, "bacteria"), 6);
  assert.equal(evo.incubationDays(evo.NODE_BY_ID.t_air1, "virus"), 3);
  assert.equal(evo.incubationDays(evo.NODE_BY_ID.t_air3, "fungus"), 7);
});

test("a culture reserves the DNA and blocks the second dish", () => {
  const st = run();
  st.dna = 400;
  const before = st.dna;
  assert.ok(evo.startIncubation(st, "t_air1"), "the first culture starts");
  assert.equal(st.incubating.nodeId, "t_air1");
  assert.equal(st.incubating.totalDays, 4);
  assert.equal(st.incubating.daysLeft, 4);
  assert.ok(st.dna < before, "the price is reserved up front");
  assert.equal(st.purchased.t_air1, undefined, "nothing lands on the day it is paid for");
  assert.equal(evo.startIncubation(st, "t_water1"), false, "one mutation at a time");
  assert.equal(st.incubating.nodeId, "t_air1", "the first culture keeps the slot");
});

test("the culture lands on its last day and only then", () => {
  const st = run();
  st.dna = 400;
  evo.startIncubation(st, "t_air1");
  days(st, 3);
  assert.equal(st.incubating.daysLeft, 1);
  assert.equal(st.purchased.t_air1, undefined, "still growing on day three");
  days(st, 1);
  assert.equal(st.incubating, null);
  assert.equal(st.purchased.t_air1, true, "the trait is the strain's on the fourth day");
  assert.equal(st.incubated.t_air1, true, "and it is marked as grown");
  assert.deepEqual(st.lastCulture, { nodeId: "t_air1", day: st.day });
  // The landing is reported where it happened: a news line for the ticker, and one piece of
  // evidence the casefile tab badges until the drawer is opened.
  assert.match(
    st.news.find((n) => /MUTATION STABILIZED/.test(n.text))?.text ?? "",
    /^MUTATION STABILIZED \/\/ AIR 1 EXPRESSED$/,
  );
  assert.equal(st.caseUnread, 1, "one exhibit is waiting in the file");
  assert.equal(evo.markCaseRead(st), true, "opening the drawer clears it");
  assert.equal(st.caseUnread, 0);
  assert.equal(evo.markCaseRead(st), false, "a second open changes nothing");
});

test("cancelling gives half the DNA back and frees the dish", () => {
  const st = run();
  st.dna = 400;
  evo.startIncubation(st, "t_air1");
  const paid = st.incubating.paid;
  const purse = st.dna;
  assert.equal(evo.cancelIncubation(st), Math.floor(paid * 0.5));
  assert.equal(st.incubating, null);
  assert.equal(st.dna, purse + Math.floor(paid * 0.5));
  assert.equal(st.purchased.t_air1, undefined, "a cancelled culture leaves no trait");
  assert.ok(evo.startIncubation(st, "t_water1"), "the dish is free again");
});

test("buyNode still lands instantly: the clock and the sweeps are untouched", () => {
  const st = run();
  st.dna = 400;
  assert.ok(evo.buyNode(st, "t_air1"));
  assert.equal(st.purchased.t_air1, true, "no culture, no wait");
  assert.equal(st.incubating, null);
  assert.equal(st.incubated.t_air1, undefined, "a bought trait was never grown");
});

test("a synergy pays only when both halves were grown", () => {
  const st = run();
  st.dna = 900;
  evo.buyNode(st, "t_air1");
  const bought = st.stats.infectivity;
  // The same pair, bought outright, is not a synergy.
  evo.buyNode(st, "t_air2");
  evo.buyNode(st, "s_coughing");
  assert.equal(evo.activeSynergies(st.purchased, st.incubated, st.mode).length, 0);
  assert.equal(
    st.stats.infectivity,
    bought + inf("t_air2") + inf("s_coughing"),
    "the two traits' own lines only",
  );

  // Now grown: the same two halves, in the lab's dish.
  const grown = run();
  grown.dna = 900;
  evo.buyNode(grown, "t_air1");
  evo.startIncubation(grown, "t_air2");
  days(grown, grown.incubating.totalDays);
  const afterFirst = grown.stats.infectivity;
  evo.startIncubation(grown, "s_coughing");
  days(grown, grown.incubating.totalDays);

  const live = evo.activeSynergies(grown.purchased, grown.incubated, grown.mode);
  assert.equal(live.length, 1, "Aerosol Vector is live");
  assert.equal(live[0].name, "Aerosol Vector");
  assert.equal(
    grown.stats.infectivity,
    afterFirst + inf("s_coughing") + 2,
    "coughing's own line plus the pair's two",
  );
  assert.ok(live[0].air === 1 && live[0].infectivity === 2);
});

test("the cure chair reads no synergies of the strain", () => {
  const st = run("bacteria", "cure");
  st.dna = 900;
  evo.buyNode(st, "t_air1");
  evo.startIncubation(st, "t_air2");
  days(st, st.incubating.totalDays);
  evo.startIncubation(st, "s_coughing");
  days(st, st.incubating.totalDays);
  assert.equal(evo.activeSynergies(st.purchased, st.incubated, "cure").length, 0);
});

test("every synergy is a pair of real traits, and no trait pairs with itself", () => {
  assert.ok(
    evo.SYNERGIES.length >= 6 && evo.SYNERGIES.length <= 8,
    "six to eight pairs",
  );
  for (const pair of evo.SYNERGIES) {
    assert.ok(evo.NODE_BY_ID[pair.a], `${pair.id}: ${pair.a} exists`);
    assert.ok(evo.NODE_BY_ID[pair.b], `${pair.id}: ${pair.b} exists`);
    assert.notEqual(pair.a, pair.b, `${pair.id}: two different traits`);
    assert.equal(evo.synergyOf(pair.a).filter((s) => s.id === pair.id).length, 1);
  }
});

/* ================================================ the two optional bench protocols
   Sequence alignment and media titration are hands on a dish, not a rule of the dish: every test here
   also proves the culture lands on the old clock when nobody touches them. */

/** A running dish with a purse big enough for the most expensive trait. */
const dish = (nodeId = "t_air1", seed = 7) => {
  const st = evo.startGame({
    diseaseName: "Culture Strain",
    pathogen: "bacteria",
    difficulty: "normal",
    origin: "usa",
    seed,
    mode: "pathogen",
  });
  st.dna = 900;
  assert.ok(evo.startIncubation(st, nodeId), `${nodeId} starts a dish`);
  return st;
};

test("the alignment board is seeded from the run and the node, not the clock", () => {
  const a = dish("t_air1");
  const again = dish("t_air1");
  const other = dish("t_air1", 99);
  const puzzle = evo.alignmentPuzzle(a);
  assert.deepEqual(evo.alignmentPuzzle(again), puzzle, "same seed, same board");
  assert.notDeepEqual(evo.alignmentPuzzle(other).target, puzzle.target, "a new seed, a new target");
  assert.equal(puzzle.target.length, 3, "three base pairs");
  for (const base of puzzle.target) assert.ok(evo.LAB_PROTOCOL.bases.includes(base), base);
  // The start is never already the answer: there would be nothing to align.
  puzzle.start.forEach((base, i) => assert.notEqual(base, puzzle.target[i]));
  // Nothing is drafted from the run's own rng: the clock's stream is untouched.
  assert.equal(a.rng, evo.startGame({ diseaseName: "x", pathogen: "bacteria", difficulty: "normal", origin: "usa", seed: 7, mode: "pathogen" }).rng);
  assert.equal(evo.alignmentPuzzle({ ...a, incubating: null }), null, "no dish, no board");
});

test("a completed alignment takes one day off the dish, once", () => {
  const st = dish();
  const total = st.incubating.totalDays;
  assert.equal(st.incubating.stabilized, false);
  const puzzle = evo.alignmentPuzzle(st);
  assert.equal(evo.alignSequence(st, puzzle.target), true);
  assert.equal(st.incubating.stabilized, true);
  assert.equal(st.incubating.daysLeft, total - 1, "one day off");
  assert.equal(st.incubating.daysLeft >= 1, true);
  assert.deepEqual(st.labProtocols, [{ day: st.day, nodeId: "t_air1", protocol: "align" }]);
  // Once per dish: a second answer is refused and moves nothing.
  assert.equal(evo.alignSequence(st, puzzle.target), false);
  assert.equal(st.incubating.daysLeft, total - 1);
  assert.equal(st.labProtocols.length, 1);
});

test("alignment never lands the dish on the spot: the last day still runs through stepDay", () => {
  const st = dish();
  st.incubating.daysLeft = 1;
  const puzzle = evo.alignmentPuzzle(st);
  assert.equal(evo.alignSequence(st, puzzle.target), true);
  assert.equal(st.incubating.daysLeft, 1, "a floor of one day");
  assert.equal(st.purchased.t_air1, undefined, "the trait is not bought by aligning");
  days(st, 1);
  assert.equal(st.incubating, null);
  assert.equal(st.purchased.t_air1, true);
});

test("a wrong base changes nothing: the misfit is free", () => {
  const st = dish();
  const left = st.incubating.daysLeft;
  const puzzle = evo.alignmentPuzzle(st);
  const miss = puzzle.target.slice();
  miss[1] = evo.LAB_PROTOCOL.bases[(evo.LAB_PROTOCOL.bases.indexOf(miss[1]) + 1) % 4];
  assert.equal(evo.alignSequence(st, miss), false);
  assert.equal(evo.alignSequence(st, puzzle.target.slice(0, 2)), false, "a short answer is no answer");
  assert.equal(st.incubating.stabilized, false);
  assert.equal(st.incubating.daysLeft, left);
  assert.equal(st.labProtocols.length, 0);
});

test("the titration window is seeded and sits on the dials", () => {
  const a = dish();
  const again = dish();
  const target = evo.titrationTarget(a);
  assert.deepEqual(evo.titrationTarget(again), target, "same seed, same window");
  const { ph, temp } = evo.LAB_PROTOCOL;
  assert.ok(target.ph >= ph.min && target.ph <= ph.max, `pH ${target.ph} on the dial`);
  assert.ok(target.temp >= temp.min && target.temp <= temp.max, `temp ${target.temp} on the dial`);
  // Reachable in whole steps, so a player can actually hit it on a range input.
  const steps = (value, from, step) => (value - from) / step;
  assert.ok(Math.abs(steps(target.ph, ph.from, ph.step) - Math.round(steps(target.ph, ph.from, ph.step))) < 1e-9);
  assert.ok(
    Math.abs(steps(target.temp, temp.from, temp.step) - Math.round(steps(target.temp, temp.from, temp.step))) < 1e-9,
  );
  assert.equal(evo.titrationReading(a, target.ph, target.temp), 100, "dead centre reads 100");
  assert.equal(
    evo.titrationReading(a, target.ph + ph.step, target.temp + temp.step) >= evo.LAB_PROTOCOL.resonance,
    true,
    "one step off still resonates",
  );
  assert.ok(
    evo.titrationReading(a, target.ph + 0.5, target.temp) < evo.LAB_PROTOCOL.resonance,
    "half a pH away is outside",
  );
});

test("titrating in the window pays two DNA out of the sample, once", () => {
  const st = dish();
  const target = evo.titrationTarget(st);
  const purse = st.dna;
  const earned = st.dnaEarned;
  assert.equal(st.incubating.titrated, false);
  assert.equal(evo.titrateCulture(st, target.ph, target.temp), true);
  assert.equal(st.dna, purse + 2, "two DNA");
  assert.equal(st.dnaEarned, earned + 2, "and they count as earned");
  assert.equal(st.incubating.titrated, true);
  assert.deepEqual(st.labProtocols, [{ day: st.day, nodeId: "t_air1", protocol: "titrate" }]);
  assert.equal(evo.titrateCulture(st, target.ph, target.temp), false, "once per dish");
  assert.equal(st.dna, purse + 2);
});

test("a culture outside the window is not titrated and pays nothing", () => {
  const st = dish();
  const target = evo.titrationTarget(st);
  const purse = st.dna;
  assert.equal(evo.titrateCulture(st, target.ph + 0.5, target.temp + 3), false);
  assert.equal(st.dna, purse);
  assert.equal(st.incubating.titrated, false);
  assert.equal(st.labProtocols.length, 0);
});

test("a dish nobody touches lands on the old clock with no protocol evidence", () => {
  const st = dish();
  const total = st.incubating.totalDays;
  days(st, total - 1);
  assert.equal(st.purchased.t_air1, undefined, `still growing on day ${total - 1}`);
  days(st, 1);
  assert.equal(st.purchased.t_air1, true, "the untended culture lands");
  assert.equal(st.incubating, null);
  assert.equal(st.labProtocols.length, 0);
});

test("protocols are per dish: a new culture starts unaligned and untitrated", () => {
  const st = dish();
  assert.equal(evo.alignSequence(st, evo.alignmentPuzzle(st).target), true);
  assert.equal(evo.titrateCulture(st, evo.titrationTarget(st).ph, evo.titrationTarget(st).temp), true);
  evo.cancelIncubation(st);
  assert.ok(evo.startIncubation(st, "t_air1"));
  assert.equal(st.incubating.stabilized, false);
  assert.equal(st.incubating.titrated, false);
  // The drawer keeps what the last dish did, even after the slot moved on.
  assert.equal(st.labProtocols.length, 2);
});

test("the dossier carries the bench work as a quiet exhibit", () => {
  const st = dish();
  const before = evo.caseFile(st);
  evo.alignSequence(st, evo.alignmentPuzzle(st).target);
  evo.titrateCulture(st, evo.titrationTarget(st).ph, evo.titrationTarget(st).temp);
  const file = evo.caseFile(st);
  assert.deepEqual(
    file.protocols.map((p) => [p.name, p.protocol]),
    [
      ["Air 1", "ALIGNMENT"],
      ["Air 1", "TITRATION"],
    ],
  );
  assert.equal(file.total, before.total + 2, "two more exhibits");
  assert.equal(file.protocols[0].day, st.day);
});
