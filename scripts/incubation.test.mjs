import test, { before } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";

/**
 * Mutation incubation and genetic synergies, as the player sees them: one dish per free slot, a
 * deterministic 3–7 day culture, half the DNA back when it is abandoned, a matrix that widens for
 * DNA, and a pair that only pays once both halves were grown. The calibrated tables are the other
 * side of this file: `buyNode` — the clock's purchase and every sweep's — must still land instantly
 * and must never light a synergy.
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

/** The dish under the bench lens, which is where a single-culture run keeps its only one. */
const bench = (st) => evo.benchCulture(st);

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

test("a culture reserves the DNA and the single starting dish blocks the second", () => {
  const st = run();
  st.dna = 400;
  const before = st.dna;
  assert.ok(evo.startIncubation(st, "t_air1"), "the first culture starts");
  assert.equal(bench(st).nodeId, "t_air1");
  assert.equal(bench(st).totalDays, 4);
  assert.equal(bench(st).daysLeft, 4);
  assert.ok(st.dna < before, "the price is reserved up front");
  assert.equal(st.purchased.t_air1, undefined, "nothing lands on the day it is paid for");
  assert.equal(evo.startIncubation(st, "t_water1"), false, "one dish, one mutation");
  assert.equal(st.cultures.length, 1, "the first culture keeps the dish");
});

test("the matrix widens twice for DNA and stops at three dishes", () => {
  const st = run();
  st.dna = 400;
  evo.startIncubation(st, "t_air1");
  assert.equal(evo.slotCapacity(st), 1, "the run starts where v1.3 left it");
  assert.equal(evo.slotCost(st), evo.INCUBATOR.costs[0]);

  const purse = st.dna;
  const first = evo.slotCost(st);
  assert.equal(evo.expandIncubator(st), true);
  assert.equal(st.dna, purse - first, "the dish is paid for out of the purse");
  assert.equal(evo.slotCapacity(st), 2);
  assert.ok(evo.startIncubation(st, "t_water1"), "the second dish takes the second culture");
  assert.equal(st.cultures.length, 2, "two dishes, two traits growing");

  st.dna = 400;
  assert.equal(evo.slotCost(st), evo.INCUBATOR.costs[1], "the third dish costs more");
  assert.equal(evo.expandIncubator(st), true);
  assert.equal(evo.slotCapacity(st), 3);
  assert.equal(evo.slotCost(st), null, "there is no fourth dish");
  assert.equal(evo.expandIncubator(st), false, "a full matrix refuses the purchase");
  assert.equal(st.incubatorUpgrades, 2);
});

test("a dish nobody can afford is not sold, and a trait cannot grow twice", () => {
  const st = run();
  st.dna = 5;
  assert.equal(evo.expandIncubator(st), false, "the purse is short");
  assert.equal(st.incubatorUpgrades, 0, "a refused purchase changes nothing");
  assert.equal(st.dna, 5);

  st.dna = 400;
  evo.startIncubation(st, "t_air1");
  assert.equal(evo.expandIncubator(st), true);
  const purse = st.dna;
  assert.equal(evo.startIncubation(st, "t_air1"), false, "one dish per trait");
  assert.equal(st.cultures.length, 1);
  assert.equal(st.dna, purse, "and the refusal costs nothing");
});

test("the culture lands on its last day and only then", () => {
  const st = run();
  st.dna = 400;
  evo.startIncubation(st, "t_air1");
  days(st, 3);
  assert.equal(bench(st).daysLeft, 1);
  assert.equal(st.purchased.t_air1, undefined, "still growing on day three");
  days(st, 1);
  assert.equal(st.cultures.length, 0, "the dish is empty again");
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

test("every dish counts down on the same clock and lands its own trait", () => {
  const st = run();
  st.dna = 400;
  evo.startIncubation(st, "t_air1");
  evo.expandIncubator(st);
  evo.startIncubation(st, "t_water1");
  assert.equal(st.cultures.length, 2);

  days(st, 3);
  assert.deepEqual(
    st.cultures.map((c) => [c.nodeId, c.daysLeft]),
    [
      ["t_air1", 1],
      ["t_water1", 1],
    ],
    "a second dish grows in parallel instead of waiting",
  );
  days(st, 1);
  assert.equal(st.cultures.length, 0);
  assert.equal(st.purchased.t_air1, true);
  assert.equal(st.purchased.t_water1, true);
  assert.equal(st.incubated.t_water1, true, "both halves came out of the lab");
});

test("three dishes that finish on the same day all land, with three exhibits", () => {
  const st = run();
  st.dna = 600;
  assert.equal(evo.expandIncubator(st), true);
  assert.equal(evo.expandIncubator(st), true);
  const picked = ["t_air1", "t_water1", "t_rodent"];
  for (const id of picked) assert.ok(evo.startIncubation(st, id), `${id} should start`);
  assert.equal(st.cultures.length, 3, "three dishes are growing");
  evo.focusCulture(st, picked[1]);

  // The matrix's worst case: every dish reaches zero on one tick.
  for (const culture of st.cultures) culture.daysLeft = 1;
  const unread = st.caseUnread;
  evo.stepDay(st);

  assert.equal(st.cultures.length, 0, "the bench empties in one tick");
  for (const id of picked) {
    assert.equal(st.purchased[id], true, `${id} landed`);
    assert.equal(st.incubated[id], true, `${id} is marked as grown`);
  }
  assert.equal(st.moves.filter((move) => picked.includes(move.nodeId)).length, 3, "one move each");
  assert.equal(st.caseUnread, unread + 3, "each landing is its own exhibit in the file");
  assert.ok(picked.includes(st.lastCulture.nodeId), "the completion line names a trait that landed");
  assert.equal(st.cultureFocus, null, "the lens has nothing left to hold");
});

test("a trait on the bench cannot also be bought outright", () => {
  // The dish already paid for the trait. An outright purchase on top would charge twice and leave a
  // dish growing something the genome owns — the state the chaos fuzzer caught a drift producing.
  const st = run();
  st.dna = 600;
  assert.ok(evo.buyNode(st, "t_air1"));
  assert.ok(evo.startIncubation(st, "t_air2"));
  assert.ok(evo.expandIncubator(st));
  assert.ok(evo.startIncubation(st, "t_rodent"));
  evo.focusCulture(st, "t_rodent");
  const purse = st.dna;

  assert.equal(evo.buyNode(st, "t_air2"), false, "the growing trait is not for sale");
  assert.equal(st.dna, purse, "and nothing is charged");
  assert.equal(st.purchased.t_air2, undefined);
  assert.deepEqual(
    st.cultures.map((culture) => culture.nodeId),
    ["t_air2", "t_rodent"],
    "both dishes keep growing",
  );
  assert.equal(st.cultureFocus, "t_rodent", "the lens is untouched");
});

test("a second run starts as an object of its own", () => {
  const first = run();
  first.dna = 400;
  first.bubbles.push({ id: 1, regionId: first.origin, amount: 3, bornAt: 0, bornDay: 1 });
  first.cultures.push({ nodeId: "t_air1", daysLeft: 2, totalDays: 4, paid: 9, stabilized: false, titrated: false });
  const second = run();
  assert.deepEqual(second.cultures, [], "the new bench does not inherit the old dish");
  assert.deepEqual(second.bubbles, [], "nor its awards");
  assert.equal(second.caseUnread, 0, "nor its unread exhibits");
  assert.equal(second.lastCulture, null);
});

test("a trait cannot be devolved while a dish grows something it unlocks", () => {
  const st = run();
  st.dna = 600;
  assert.ok(evo.buyNode(st, "t_air1"));
  assert.ok(evo.startIncubation(st, "t_air2"), "the child is on the bench");
  const purse = st.dna;
  assert.equal(evo.sellNode(st, "t_air1"), false, "the parent holds while the child grows");
  assert.equal(st.dna, purse, "and the refund is not paid");
  evo.cancelIncubation(st, "t_air2");
  assert.equal(evo.sellNode(st, "t_air1"), true, "with the bench empty it sells again");
});

test("a finished run cannot widen the bench or refund a dish", () => {
  const st = run();
  st.dna = 400;
  assert.ok(evo.startIncubation(st, "t_air1"));
  const reserved = st.cultures[0].paid;
  st.phase = "won";
  st.ending = "collapse";
  assert.equal(evo.expandIncubator(st), false, "no new dish after the run is decided");
  assert.equal(evo.cancelIncubation(st), 0, "and no refund for one either");
  assert.equal(st.cultures.length, 1, "the dish is untouched");
  assert.equal(st.dna, 400 - reserved, "the purse is untouched");
});

test("a save whose dish lost its numbers is repaired, not resumed with NaN", () => {
  const st = run();
  st.dna = 400;
  assert.ok(evo.startIncubation(st, "t_air1"));
  const saved = JSON.parse(evo.serializeRun(st));
  const dish = saved.state.cultures[0];
  delete dish.paid;
  delete dish.totalDays;
  delete dish.daysLeft;
  delete dish.stabilized;

  const back = evo.migrateSave(saved);
  assert.ok(back);
  assert.equal(back.cultures.length, 1, "a dish that still names a trait is kept");
  const repaired = back.cultures[0];
  assert.equal(repaired.nodeId, "t_air1");
  assert.ok(Number.isFinite(repaired.paid) && repaired.paid > 0, "priced at today's cost");
  assert.equal(repaired.totalDays, evo.incubationDays(evo.NODE_BY_ID.t_air1, "bacteria"));
  assert.equal(repaired.daysLeft, repaired.totalDays, "a full clock, not zero and not NaN");
  assert.equal(repaired.stabilized, false);

  // The refund a cancel computes has to be a number: a NaN purse never compares below a price again,
  // which is what made every trait in the genome free.
  const refund = evo.cancelIncubation(back, "t_air1");
  assert.ok(Number.isFinite(refund) && refund >= 0);
  assert.ok(Number.isFinite(back.dna), "the purse stays a number");

  // A dish naming no trait this build knows is dropped rather than crashing the bench.
  saved.state.cultures = [{ nodeId: "s_not_a_trait" }, { totalDays: 4 }];
  const dropped = evo.migrateSave(saved);
  assert.deepEqual(dropped.cultures, []);
  assert.equal(dropped.cultureFocus, null);
});

test("the bench lens picks the dish the protocols tune, and only that one", () => {
  const st = run();
  st.dna = 400;
  evo.startIncubation(st, "t_air1");
  evo.expandIncubator(st);
  evo.startIncubation(st, "t_water1");
  assert.equal(st.cultures.length, 2, "both dishes are growing");
  assert.equal(bench(st).nodeId, "t_air1", "the oldest dish is on the bench until picked");

  assert.equal(evo.focusCulture(st, "t_water1"), true);
  assert.equal(bench(st).nodeId, "t_water1");
  assert.equal(evo.focusCulture(st, "nope"), false, "an unknown culture cannot be picked");

  const puzzle = evo.alignmentPuzzle(st);
  assert.equal(evo.alignSequence(st, puzzle.target), true);
  assert.equal(bench(st).stabilized, true);
  assert.equal(
    st.cultures.find((c) => c.nodeId === "t_air1").stabilized,
    false,
    "the other dish was not aligned",
  );
  assert.equal(st.labProtocols[0].nodeId, "t_water1");

  // The alignment did not land it early, and the focused dish leaving hands the lens to the other.
  evo.cancelIncubation(st, "t_water1");
  assert.equal(st.cultureFocus, "t_air1");
  assert.equal(st.cultures.length, 1);
});

test("cancelling gives half the DNA back and frees the dish", () => {
  const st = run();
  st.dna = 400;
  evo.startIncubation(st, "t_air1");
  const paid = bench(st).paid;
  const purse = st.dna;
  assert.equal(evo.cancelIncubation(st), Math.floor(paid * 0.5));
  assert.equal(st.cultures.length, 0);
  assert.equal(st.dna, purse + Math.floor(paid * 0.5));
  assert.equal(st.purchased.t_air1, undefined, "a cancelled culture leaves no trait");
  assert.ok(evo.startIncubation(st, "t_water1"), "the dish is free again");
});

test("capacity and the dishes survive a save and a resume", () => {
  const st = run();
  st.dna = 400;
  evo.expandIncubator(st);
  evo.startIncubation(st, "t_air1");
  evo.startIncubation(st, "t_water1");
  evo.focusCulture(st, "t_water1");
  const dna = st.dna;

  const resumed = evo.deserializeRun(evo.serializeRun(st));
  assert.equal(evo.slotCapacity(resumed), evo.slotCapacity(st), "the wider matrix is kept");
  assert.equal(resumed.incubatorUpgrades, st.incubatorUpgrades);
  assert.equal(resumed.cultureFocus, "t_water1", "the bench lens is kept");
  assert.deepEqual(
    resumed.cultures.map((c) => [c.nodeId, c.daysLeft, c.paid]),
    st.cultures.map((c) => [c.nodeId, c.daysLeft, c.paid]),
  );
  assert.equal(resumed.dna, dna, "the reservations are not paid twice");

  // And the resumed run still grows them: the longer of the two cultures' clocks, then they land.
  days(resumed, Math.max(...resumed.cultures.map((c) => c.daysLeft)));
  assert.equal(resumed.purchased.t_air1, true);
  assert.equal(resumed.purchased.t_water1, true);
});

test("a single-dish save from v1.3 resumes into the matrix", () => {
  const st = run();
  const legacy = JSON.parse(JSON.stringify(st));
  legacy.cultures = undefined;
  legacy.incubatorUpgrades = undefined;
  legacy.cultureFocus = undefined;
  legacy.bubbleLife = undefined;
  legacy.incubating = {
    nodeId: "t_air1",
    daysLeft: 2,
    totalDays: 4,
    paid: 12,
    stabilized: true,
    titrated: false,
  };

  const resumed = evo.migrateSave({ v: 1, state: legacy });
  assert.deepEqual(resumed.cultures.map((c) => c.nodeId), ["t_air1"], "the old dish becomes the first");
  assert.equal(resumed.cultures[0].daysLeft, 2, "with the days it had left");
  assert.equal(resumed.incubatorUpgrades, 0, "an old save owns one dish");
  assert.equal(resumed.bubbleLife, evo.BUBBLE.lifeDays, "and the bubble clock it was played on");
  assert.equal(resumed.incubating, undefined, "the old field is gone");
});

test("buyNode still lands instantly: the clock and the sweeps are untouched", () => {
  const st = run();
  st.dna = 400;
  assert.ok(evo.buyNode(st, "t_air1"));
  assert.equal(st.purchased.t_air1, true, "no culture, no wait");
  assert.equal(st.cultures.length, 0);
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
  days(grown, bench(grown).totalDays);
  const afterFirst = grown.stats.infectivity;
  evo.startIncubation(grown, "s_coughing");
  days(grown, bench(grown).totalDays);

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
  days(st, bench(st).totalDays);
  evo.startIncubation(st, "s_coughing");
  days(st, bench(st).totalDays);
  assert.equal(evo.activeSynergies(st.purchased, st.incubated, "cure").length, 0);
});

test("every synergy is a pair of real traits, and no trait pairs with itself", () => {
  assert.ok(evo.SYNERGIES.length >= 6 && evo.SYNERGIES.length <= 8, "six to eight pairs");
  for (const pair of evo.SYNERGIES) {
    const a = evo.NODE_BY_ID[pair.a];
    const b = evo.NODE_BY_ID[pair.b];
    assert.ok(a, `${pair.id}: ${pair.a} exists`);
    assert.ok(b, `${pair.id}: ${pair.b} exists`);
    assert.notEqual(pair.a, pair.b, `${pair.id}: two different traits`);
    assert.equal(
      evo.blockedBy(a, { [b.id]: true }).length,
      0,
      `${pair.id}: ${pair.a} and ${pair.b} must be able to coexist`,
    );
    assert.equal(evo.synergyOf(pair.a).filter((s) => s.id === pair.id).length, 1);
  }
});

test("mutually exclusive fork siblings cannot be incubated or bought in parallel", () => {
  const st = run();
  st.dna = 600;
  assert.ok(evo.expandIncubator(st));
  assert.ok(evo.buyNode(st, "s_coughing"));
  assert.ok(evo.startIncubation(st, "s_pneumonia"));
  assert.equal(evo.isLocked(st, evo.NODE_BY_ID.s_bronchial), true, "sibling locks immediately");
  assert.equal(evo.startIncubation(st, "s_bronchial"), false, "second dish cannot grow the fork sibling");
  assert.equal(evo.buyNode(st, "s_bronchial"), false, "outright buy cannot bypass the incubating fork");
  assert.equal(st.cultures.length, 1);

  // Abandoning the dish reopens the other side of the fork.
  evo.cancelIncubation(st, "s_pneumonia");
  assert.equal(evo.isLocked(st, evo.NODE_BY_ID.s_bronchial), false);
  assert.ok(evo.startIncubation(st, "s_bronchial"));
});

test("devolving the sole remaining requiresAny prerequisite is blocked until another entry is owned", () => {
  const st = run();
  st.dna = 600;
  assert.ok(evo.buyNode(st, "t_air1"));
  assert.ok(evo.buyNode(st, "n_vacc1"), "Cold-Chain Drift enters through Air 1");
  assert.equal(evo.sellNode(st, "t_air1"), false, "cannot orphan Cold-Chain Drift");

  assert.ok(evo.buyNode(st, "a_drug1"), "a second entry prerequisite is now owned");
  assert.equal(evo.sellNode(st, "t_air1"), true, "Air 1 can now be devolved safely");
  assert.equal(evo.sellNode(st, "a_drug1"), false, "the last remaining entry still holds");
});

test("finished runs refuse bubble pops and bench protocols", () => {
  const st = run();
  st.dna = 400;
  assert.ok(evo.startIncubation(st, "t_air1"));
  st.bubbles.push({ id: 99, regionId: st.origin, amount: 5, bornAt: 0, bornDay: 0 });
  const puzzle = evo.alignmentPuzzle(st);
  const target = evo.titrationTarget(st);
  const dna = st.dna;
  st.phase = "won";
  st.ending = "collapse";

  assert.equal(evo.popBubble(st, 99), 0);
  assert.equal(evo.alignSequence(st, puzzle.target), false);
  assert.equal(evo.titrateCulture(st, target.ph, target.temp), false);
  assert.equal(st.dna, dna);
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
  assert.equal(
    a.rng,
    evo.startGame({
      diseaseName: "x",
      pathogen: "bacteria",
      difficulty: "normal",
      origin: "usa",
      seed: 7,
      mode: "pathogen",
    }).rng,
  );
  assert.equal(evo.alignmentPuzzle({ ...a, cultures: [] }), null, "no dish, no board");
});

test("a completed alignment takes one day off the dish, once", () => {
  const st = dish();
  const total = bench(st).totalDays;
  assert.equal(bench(st).stabilized, false);
  const puzzle = evo.alignmentPuzzle(st);
  assert.equal(evo.alignSequence(st, puzzle.target), true);
  assert.equal(bench(st).stabilized, true);
  assert.equal(bench(st).daysLeft, total - 1, "one day off");
  assert.equal(bench(st).daysLeft >= 1, true);
  assert.deepEqual(st.labProtocols, [{ day: st.day, nodeId: "t_air1", protocol: "align" }]);
  // Once per dish: a second answer is refused and moves nothing.
  assert.equal(evo.alignSequence(st, puzzle.target), false);
  assert.equal(bench(st).daysLeft, total - 1);
  assert.equal(st.labProtocols.length, 1);
});

test("alignment never lands the dish on the spot: the last day still runs through stepDay", () => {
  const st = dish();
  bench(st).daysLeft = 1;
  const puzzle = evo.alignmentPuzzle(st);
  assert.equal(evo.alignSequence(st, puzzle.target), true);
  assert.equal(bench(st).daysLeft, 1, "a floor of one day");
  assert.equal(st.purchased.t_air1, undefined, "the trait is not bought by aligning");
  days(st, 1);
  assert.equal(st.cultures.length, 0);
  assert.equal(st.purchased.t_air1, true);
});

test("a wrong base changes nothing: the misfit is free", () => {
  const st = dish();
  const left = bench(st).daysLeft;
  const puzzle = evo.alignmentPuzzle(st);
  const miss = puzzle.target.slice();
  miss[1] = evo.LAB_PROTOCOL.bases[(evo.LAB_PROTOCOL.bases.indexOf(miss[1]) + 1) % 4];
  assert.equal(evo.alignSequence(st, miss), false);
  assert.equal(evo.alignSequence(st, puzzle.target.slice(0, 2)), false, "a short answer is no answer");
  assert.equal(bench(st).stabilized, false);
  assert.equal(bench(st).daysLeft, left);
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
  assert.ok(
    Math.abs(steps(target.ph, ph.from, ph.step) - Math.round(steps(target.ph, ph.from, ph.step))) < 1e-9,
  );
  assert.ok(
    Math.abs(
      steps(target.temp, temp.from, temp.step) - Math.round(steps(target.temp, temp.from, temp.step)),
    ) < 1e-9,
  );
  assert.equal(evo.titrationReading(a, target.ph, target.temp), 100, "dead centre reads 100");
  assert.equal(
    evo.titrationReading(a, target.ph + ph.step, target.temp + temp.step) >=
      evo.LAB_PROTOCOL.resonance,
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
  assert.equal(bench(st).titrated, false);
  assert.equal(evo.titrateCulture(st, target.ph, target.temp), true);
  assert.equal(st.dna, purse + 2, "two DNA");
  assert.equal(st.dnaEarned, earned + 2, "and they count as earned");
  assert.equal(bench(st).titrated, true);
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
  assert.equal(bench(st).titrated, false);
  assert.equal(st.labProtocols.length, 0);
});

test("a dish nobody touches lands on the old clock with no protocol evidence", () => {
  const st = dish();
  const total = bench(st).totalDays;
  days(st, total - 1);
  assert.equal(st.purchased.t_air1, undefined, `still growing on day ${total - 1}`);
  days(st, 1);
  assert.equal(st.purchased.t_air1, true, "the untended culture lands");
  assert.equal(st.cultures.length, 0);
  assert.equal(st.labProtocols.length, 0);
});

test("protocols are per dish: a new culture starts unaligned and untitrated", () => {
  const st = dish();
  assert.equal(evo.alignSequence(st, evo.alignmentPuzzle(st).target), true);
  assert.equal(
    evo.titrateCulture(st, evo.titrationTarget(st).ph, evo.titrationTarget(st).temp),
    true,
  );
  evo.cancelIncubation(st);
  assert.ok(evo.startIncubation(st, "t_air1"));
  assert.equal(bench(st).stabilized, false);
  assert.equal(bench(st).titrated, false);
  // The drawer keeps what the last dish did, even after the dish moved on.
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
