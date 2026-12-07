import test, { before } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";

/**
 * Autosave, career record and seed parsing. The browser half (private-mode failures, the save banner,
 * the resume) is a rendering question the ui-gate covers; here the serialization is held to its own
 * contract: a state that comes back is the state that went in, an old save is migrated rather than
 * thrown away, a finished or foreign save is refused, and a seed is either a whole number or nothing.
 */

const OUT = "node_modules/.cache/pandemic-storage";
let storage;

before(async () => {
  await build({
    configFile: false,
    logLevel: "error",
    ssr: { noExternal: true },
    build: {
      ssr: "scripts/storage-harness.ts",
      outDir: OUT,
      emptyOutDir: true,
      target: "node22",
      minify: false,
      rollupOptions: { output: { entryFileNames: "storage-harness.mjs" } },
    },
  });
  storage = await import(pathToFileURL(resolve(OUT, "storage-harness.mjs")).href);
});

const run = (over = {}) =>
  storage.startGame({
    diseaseName: "Saved Strain",
    pathogen: "bacteria",
    difficulty: "normal",
    origin: "usa",
    seed: 7,
    mode: "pathogen",
    ...over,
  });

test("a saved run comes back as the same run", () => {
  const st = run();
  st.dna = 321;
  for (let i = 0; i < 6; i++) storage.stepDay(st);
  const back = storage.deserializeRun(storage.serializeRun(st));
  assert.ok(back, "the save decodes");
  assert.equal(back.day, st.day);
  assert.equal(back.dna, st.dna);
  assert.equal(back.rng, st.rng, "the clock's stream resumes where it stopped");
  assert.equal(back.phase, "playing");
  assert.deepEqual(Object.keys(back.regions), Object.keys(st.regions));
  assert.deepEqual(back.regions.usa, st.regions.usa);
  assert.deepEqual(back.purchased, st.purchased);
});

test("garbage, an empty slot and a finished run are all refused", () => {
  assert.equal(storage.deserializeRun(null), null);
  assert.equal(storage.deserializeRun(""), null);
  assert.equal(storage.deserializeRun("not json"), null);
  assert.equal(storage.deserializeRun("null"), null);
  assert.equal(storage.deserializeRun("{}"), null);
  const finished = run();
  finished.phase = "won";
  finished.ending = "collapse";
  assert.equal(storage.deserializeRun(storage.serializeRun(finished)), null, "a finished run is not resumed");
});

test("a save from a newer build is refused instead of guessed at", () => {
  const st = run();
  const raw = JSON.stringify({ v: storage.SAVE_VERSION + 1, state: st });
  assert.equal(storage.deserializeRun(raw), null);
  const sameVersion = JSON.stringify({ v: storage.SAVE_VERSION, state: st });
  assert.ok(storage.deserializeRun(sameVersion));
});

test("an old save is migrated: the fields added later start empty", () => {
  const st = run();
  st.dna = 77;
  const parsed = JSON.parse(storage.serializeRun(st));
  delete parsed.state.infiltrations;
  delete parsed.state.labProtocols;
  delete parsed.state.fieldSamples;
  delete parsed.state.moves;
  const back = storage.migrateSave(parsed);
  assert.ok(back);
  assert.equal(back.dna, 77, "the run's own numbers survive the migration");
  assert.deepEqual(back.infiltrations, []);
  assert.deepEqual(back.labProtocols, []);
  assert.deepEqual(back.fieldSamples, []);
  assert.deepEqual(back.moves, []);
  // And it round-trips again, as a current save.
  assert.ok(storage.deserializeRun(storage.serializeRun(back)));
});

test("a save written before the live flag resumes as a player's run", () => {
  // `live` is what the longer award window and the field samples hang on. A save that predates it
  // would otherwise be resumed on the sweeps' one-day clock — the v1.4 loss returning through the
  // storage door — and would never scatter a sample again.
  const st = run();
  st.bubbleLife = 3;
  const parsed = JSON.parse(storage.serializeRun(st));
  delete parsed.state.live;
  const back = storage.migrateSave(parsed);
  assert.ok(back);
  assert.equal(back.live, true, "a saved run is a player's run");
  assert.equal(back.bubbleLife, 3, "and keeps the clock it was played on");
});

test("a save from before the lab counters existed resumes with them at zero", () => {
  const st = run();
  const parsed = JSON.parse(storage.serializeRun(st));
  delete parsed.state.caseUnread;
  delete parsed.state.lastCulture;
  const back = storage.migrateSave(parsed);
  assert.ok(back);
  assert.equal(back.caseUnread, 0, "an undefined counter would turn the next landing into NaN");
  assert.equal(back.lastCulture, null);
});

test("a corrupted save is refused, not resumed into a NaN purse", () => {
  const cases = {
    dna: (parsed) => {
      parsed.state.dna = "not a number";
    },
    negative: (parsed) => {
      parsed.state.dna = -5;
    },
    budget: (parsed) => {
      parsed.state.budget = null;
    },
    credits: (parsed) => {
      parsed.state.credits = Number.NaN;
    },
    cure: (parsed) => {
      parsed.state.cure = "x";
    },
    region: (parsed, st) => {
      parsed.state.regions[st.origin].infected = "many";
    },
    missingRegion: (parsed, st) => {
      delete parsed.state.regions[st.origin];
    },
  };
  for (const [name, corrupt] of Object.entries(cases)) {
    const st = run();
    const parsed = JSON.parse(storage.serializeRun(st));
    corrupt(parsed, st);
    // A purse of `null` compares below every price, and a region of strings spreads NaN through the
    // map on the first tick. Neither shape is one this build can play, so it is refused rather than
    // guessed at.
    assert.equal(storage.migrateSave(parsed), null, `${name} was resumed`);
  }
});

test("a bare state from before the envelope is accepted, a broken one is not", () => {
  const st = run();
  assert.ok(storage.migrateSave(st), "v0 is the state itself");
  assert.equal(storage.migrateSave({ ...st, origin: "atlantis" }), null, "unknown origin");
  assert.equal(storage.migrateSave({ ...st, regions: null }), null, "no map");
  assert.equal(storage.migrateSave({ ...st, pathogen: "prion" }), null, "unknown pathogen");
  assert.equal(storage.migrateSave({ ...st, difficulty: "nightmare" }), null, "unknown difficulty");
});

test("legacy saves missing variant or researchCapacity are repaired on load", () => {
  const st = run();
  const parsed = JSON.parse(storage.serializeRun(st));
  delete parsed.state.variant;
  parsed.state.researchCapacity = Number.NaN;
  const back = storage.migrateSave(parsed);
  assert.ok(back);
  assert.deepEqual(back.variant, { gen: 0, name: "the original strain", escape: 0 });
  assert.equal(back.researchCapacity, 45);
});

test("no localStorage in Node means no crash, and no save", () => {
  const st = run();
  assert.equal(storage.saveRun(st), false);
  assert.equal(storage.loadRun(), null);
  storage.clearRun();
  assert.equal(storage.loadCareer().runs, 0);
});

test("a seed is a whole number from 1 to 999,999,999", () => {
  assert.equal(storage.parseSeed("12345"), 12345);
  assert.equal(storage.parseSeed("  #42 "), 42, "a pasted share line still reads");
  assert.equal(storage.parseSeed("0012"), 12);
  assert.equal(storage.parseSeed("999999999"), 999999999);
  assert.equal(storage.parseSeed("1000000000"), null, "out of range");
  assert.equal(storage.parseSeed("0"), null);
  assert.equal(storage.parseSeed(""), null);
  assert.equal(storage.parseSeed("   "), null);
  assert.equal(storage.parseSeed("12.5"), null);
  assert.equal(storage.parseSeed("abc"), null);
  assert.equal(storage.parseSeed("12 34"), null);
  assert.equal(storage.parseSeed("-7"), null);
});

test("the run line reads Seed #… · Pathogen · Difficulty · Day …", () => {
  const st = run({ pathogen: "virus", difficulty: "brutal", seed: 12345 });
  st.day = 184;
  assert.equal(storage.runSummaryLine(st), "Seed #12345 · Virus · Brutal · Day 184");
});

test("the career counts runs, wins and losses per pathogen and per seat", () => {
  const empty = storage.emptyCareer();
  assert.equal(empty.runs, 0);
  assert.equal(empty.bestDay, null);
  assert.deepEqual(empty.pathogens.bacteria, { runs: 0, wins: 0, losses: 0 });

  const one = storage.tallyRun(empty, { pathogen: "bacteria", mode: "pathogen", won: true, day: 120 });
  const two = storage.tallyRun(one, { pathogen: "virus", mode: "cure", won: false, day: 90 });
  const three = storage.tallyRun(two, { pathogen: "bacteria", mode: "pathogen", won: true, day: 140 });
  assert.equal(three.runs, 3);
  assert.equal(three.wins, 2);
  assert.equal(three.losses, 1);
  assert.equal(three.bestDay, 120, "the fastest completion is the one the record keeps");
  assert.deepEqual(three.pathogens.bacteria, { runs: 2, wins: 2, losses: 0 });
  assert.deepEqual(three.pathogens.virus, { runs: 1, wins: 0, losses: 1 });
  assert.deepEqual(three.pathogens.fungus, { runs: 0, wins: 0, losses: 0 });
  assert.deepEqual(three.seats.pathogen, { runs: 2, wins: 2, losses: 0 });
  assert.deepEqual(three.seats.cure, { runs: 1, wins: 0, losses: 1 });
  // The input record is untouched: the tally is a pure read.
  assert.equal(empty.runs, 0);
  assert.equal(one.runs, 1);
});

test("the world's chair wins when the cure finishes, not when the pathogen does", () => {
  const cure = run({ mode: "cure" });
  cure.phase = "lost";
  assert.equal(storage.outcomeOf(cure).won, true);
  cure.phase = "won";
  assert.equal(storage.outcomeOf(cure).won, false);
  const pathogen = run();
  pathogen.phase = "won";
  assert.equal(storage.outcomeOf(pathogen).won, true);
  pathogen.phase = "lost";
  assert.equal(storage.outcomeOf(pathogen).won, false);
});

test("the storage keys carry the version that wrote them", () => {
  assert.equal(storage.SAVE_KEY, "pandemic.run.v1");
  assert.equal(storage.CAREER_KEY, "pandemic.career.v1");
  assert.equal(storage.SAVE_VERSION, 1);
  assert.equal(storage.CAREER_VERSION, 1);
});
