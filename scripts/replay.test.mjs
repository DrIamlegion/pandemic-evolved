import test, { before } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";

/**
 * The point of the fixture URL is that it replays a run exactly: the same seed
 * and day count must rebuild the same state, or a screenshot of a UI bug cannot
 * be reopened. This plays the fixture's own code path twice and compares the
 * whole simulation, not just the numbers on screen.
 */

const OUT = "node_modules/.cache/pandemic-sim";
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

/** Everything that can differ between two runs, in a stable order. */
function snapshot(st) {
  const regions = Object.keys(st.regions)
    .sort()
    .map((id) => {
      const r = st.regions[id];
      // The social meters replay too: a fixture has to reproduce the whole country, not only the
      // outbreak numbers the balance gate reads.
      return [
        id,
        r.infected,
        r.dead,
        r.immune,
        r.alert,
        r.dnaTiers,
        r.bordersClosed,
        r.fear,
        r.econStrain,
        r.unrest,
        r.compliance,
      ];
    });
  return {
    day: st.day,
    phase: st.phase,
    rng: st.rng,
    dna: st.dna,
    dnaEarned: st.dnaEarned,
    nextDnaAt: st.nextDnaAt,
    cure: st.cure,
    researchCapacity: st.researchCapacity,
    detectedDay: st.detectedDay,
    totals: sim.totals(st),
    purchased: st.purchased,
    regions,
    news: st.news.map((n) => `${n.day}|${n.kind}|${n.text}`),
  };
}

/** Play a fixture URL through the same helper the app mounts with. */
function play(search) {
  const fixture = sim.readFixture(search);
  assert.ok(fixture, `${search} should parse as a fixture`);
  return { st: sim.replayFixture(fixture), fixture };
}

const URL_A =
  "?seed=42&day=60&origin=usa&pathogen=bacteria&difficulty=brutal&name=REPLAY";

test("the same seed and day count rebuild an identical run", () => {
  const a = snapshot(play(URL_A).st);
  const b = snapshot(play(URL_A).st);
  assert.deepEqual(a, b);
  assert.equal(a.day, 60, "the fixture should land on the day it names");
  assert.ok(a.regions.some(([, infected]) => infected > 0), "the run should have spread");
});

test("a fixture day is a whole number from zero up, and a late day lands on the ending", () => {
  // The link is the only way to open a state, so a day has to mean the same thing in the link, on the
  // screen and in this suite. What it must not do is cap: a run decides its own last day, and the share
  // action copies exactly that day. A 500-day cap made the result card of a longer run reopen as a live
  // run on day 500, so the victory was not in the link at all.
  assert.equal(sim.readFixture("?seed=3&day=900").day, 900);
  assert.equal(sim.readFixture("?seed=3&day=-4").day, 0);
  assert.equal(sim.readFixture("?seed=3&day=12.8").day, 12);
  assert.equal(sim.readFixture("?seed=3").day, 0);

  // A run that outlasts the old cap, opened through the link its own end screen copies. This world
  // funds nothing, so the wave buries a quarter of it long after day 500: without the cap the ending
  // itself is reachable.
  const run = play("?seed=3&day=2000&origin=westafrica&pathogen=bacteria&difficulty=casual&mode=cure").st;
  assert.equal(run.phase, "won");
  assert.equal(run.ending, "burnout");
  assert.ok(run.day > 500, `this run has to outlast the old cap to be the case: ${run.day}`);
  const link = sim.fixtureSearch({ ...sim.configOf(run), seed: run.seed }, { day: run.day, play: true });
  const again = play(link).st;
  assert.equal(again.day, run.day, "the link must reopen the day the run ended on");
  assert.equal(again.phase, run.phase, "and its result card, not a live world at a cut-off day");
  assert.equal(again.ending, run.ending);
});

test("the fixture's day count is what advances the run", () => {
  const at59 = snapshot(play(URL_A.replace("day=60", "day=59")).st);
  const at60 = snapshot(play(URL_A).st);
  assert.notDeepEqual(at59, at60);
  assert.equal(at59.day, 59);
  // Not a trivially empty comparison: something in the world changed.
  assert.ok(
    at60.totals.infected !== at59.totals.infected || at60.news.length !== at59.news.length,
    "day 60 should differ from day 59 in the world, not only in the date",
  );
});

test("a fake-news run argues with itself and keeps the record straight", () => {
  // The scenario's flavour is the rumour line the desk prints next to the archive line that answers
  // it; if either side goes missing the scenario is just another cure-speed multiplier.
  const { st } = play(
    "?seed=3&day=150&origin=usa&pathogen=virus&difficulty=normal&scenario=fakenews",
  );
  assert.ok(
    st.news.some((n) => n.text.startsWith("Rumour:")),
    "a fake-news run should carry the claim being argued about",
  );
  assert.ok(
    st.news.some((n) => n.kind === "archive"),
    "the real-history line that answers it should be in the run too",
  );
  const plain = play("?seed=3&day=150&origin=usa&pathogen=virus&difficulty=normal").st;
  assert.ok(
    !plain.news.some((n) => n.text.startsWith("Rumour:")),
    "a standard run carries no rumours",
  );
});

test("the story a fake-news run is built from is part of the link", () => {
  // The manifesto is a rule, not flavour: its two counters are the run's detection and cure clock.
  // If the link dropped it, a shared fake-news run would replay as a different game.
  const hoax = play(
    "?seed=5&day=120&origin=usa&pathogen=virus&difficulty=normal&scenario=fakenews&topic=hoax&motive=control&blame=foreign",
  ).st;
  const cure = play(
    "?seed=5&day=120&origin=usa&pathogen=virus&difficulty=normal&scenario=fakenews&topic=cure&motive=control&blame=scientists",
  ).st;
  assert.notDeepEqual(
    [hoax.scenarioFx.detection, hoax.scenarioFx.cureSpeed],
    [cure.scenarioFx.detection, cure.scenarioFx.cureSpeed],
    "two different stories must not read as the same clock",
  );
  // `configOf` leaves the seed out on purpose: the caller owns it, the same way the share action does.
  const link = sim.fixtureSearch({ ...sim.configOf(hoax), seed: hoax.seed }, { day: 120 });
  const again = play(link).st;
  assert.deepEqual(
    [again.scenarioFx.detection, again.scenarioFx.cureSpeed],
    [hoax.scenarioFx.detection, hoax.scenarioFx.cureSpeed],
    "the link must carry the story",
  );
  assert.deepEqual(again.manifesto, hoax.manifesto, "and the whole story with it");
});

test("credits are paid by the dying and operations spend them", () => {
  // The second economy, from the state's side: nothing at the start, a credit for every 2% dead, and
  // an operation that costs, lands once, and then waits out its cool-down.
  const st = sim.startGame({
    diseaseName: "T",
    pathogen: "bacteria",
    difficulty: "brutal",
    origin: "westafrica",
    seed: 7,
  });
  assert.equal(st.credits, 0, "a run starts without credits");
  assert.ok(sim.runOperation(st, "hack") !== null, "and cannot spend what it has not earned");

  // The toll crosses the first threshold: 2% of the world dead pays one credit, and the same toll
  // never pays twice. The count is driven straight into the origin's dead so the rule is what is
  // under test, not how long a traitless run would take to bury 79 million people.
  st.regions[st.origin].dead = sim.REGIONS_TOTAL_POP * 0.025;
  sim.stepDay(st);
  assert.equal(st.credits, 1, "the first two percent pays one credit");
  sim.stepDay(st);
  assert.equal(st.credits, 1, "and the same toll does not pay again");

  st.regions[st.origin].dead = sim.REGIONS_TOTAL_POP * 0.09;
  sim.stepDay(st);
  assert.ok(st.credits >= 4, "a burial of nine percent pays for a hack");

  st.cure = 30;
  const before = st.cure;
  const credits = st.credits;
  assert.equal(sim.runOperation(st, "hack"), null, "an affordable, ready operation runs");
  assert.equal(st.cure, before - 10, "a hack takes ten points off the cure");
  assert.equal(st.credits, credits - 4, "and its price");
  assert.ok(sim.runOperation(st, "hack") !== null, "the second one is refused by the cool-down");
});

test("the world charges more for a trick it has seen", () => {
  // Escalation without a new system: the price remembers how often you have used it, and using it at
  // all leaves the inspectors watching, which is what speeds the cure up.
  const st = sim.startGame({
    diseaseName: "T",
    pathogen: "virus",
    difficulty: "normal",
    origin: "usa",
    seed: 9,
  });
  st.credits = 50;
  assert.equal(sim.runOperation(st, "hack"), null);
  assert.equal(st.credits, 46, "the first hack costs its listed four");
  assert.ok(st.attention > 0, "and the world starts watching");

  st.ops = {};
  st.cure = 50;
  const before = st.credits;
  assert.equal(sim.runOperation(st, "hack"), null);
  assert.equal(st.credits, before - 5, "the second one costs a credit more");
});

test("a rollout needs a country and hands its people back to the outbreak", () => {
  const st = sim.startGame({
    diseaseName: "T",
    pathogen: "virus",
    difficulty: "normal",
    origin: "usa",
    seed: 4,
  });
  st.credits = 20;
  assert.match(sim.runOperation(st, "rollout") ?? "", /country/, "no country, no sabotage");
  st.regions.usa.immune = 5_000_000;
  assert.equal(sim.runOperation(st, "rollout", "usa"), null);
  assert.ok(
    Math.abs(st.regions.usa.immune - 3_000_000) < 1,
    `two fifths of the immunity should be gone: ${st.regions.usa.immune}`,
  );
  assert.ok(st.regions.usa.alert >= 40, "and the country notices");
});

test("an escaped wave leaves less immunity behind than the first one", () => {
  // Same run, two states: one with a variant's escape and one without. The infected are boosted
  // first so a cure has someone to protect, then a single day is stepped.
  const mk = () => {
    const st = sim.startGame({
      diseaseName: "T",
      pathogen: "virus",
      difficulty: "normal",
      origin: "usa",
      seed: 5,
    });
    st.detectedDay = 1;
    st.cure = 40;
    st.regions.usa.infected = 40_000_000;
    return st;
  };
  const plain = mk();
  const escaped = mk();
  escaped.variant = { gen: 1, name: "T-B", escape: 0.4 };
  sim.stepDay(plain);
  sim.stepDay(escaped);
  assert.ok(
    escaped.regions.usa.immune < plain.regions.usa.immune,
    `escape should cost immunity: ${escaped.regions.usa.immune} < ${plain.regions.usa.immune}`,
  );
});

test("the world has its own levers and its own money", () => {
  // The cure side is the same run from the other chair: money instead of DNA, and an outbreak that
  // keeps evolving whether or not the player is looking at it.
  const cfg = {
    diseaseName: "T",
    pathogen: "virus",
    difficulty: "normal",
    origin: "usa",
    seed: 11,
    mode: "cure",
  };
  const st = sim.startGame(cfg);
  assert.equal(st.mode, "cure");
  assert.equal(st.budget, 8, "the world starts with an emergency fund");
  assert.equal(st.credits, 0, "and has no pathogen credits");

  const capacity = st.researchCapacity;
  assert.equal(sim.runCure(st, "lab"), null);
  assert.equal(st.budget, 2, "six millions for the labs");
  assert.ok(st.researchCapacity > capacity, "which buy research capacity");

  let guard = 0;
  while (st.phase === "playing" && guard++ < 40) sim.stepDay(st);
  assert.ok(Object.keys(st.purchased).length > 0, "the pathogen evolves on its own");
  assert.ok(st.budget > 2, "and the world keeps earning while it lives");

  // Same seed, same chair, same outbreak.
  const again = sim.startGame(cfg);
  for (let i = 0; i < 40; i++) sim.stepDay(again);
  assert.deepEqual(again.purchased, st.purchased);
});

test("each side is refused the other's levers", () => {
  const world = sim.startGame({
    diseaseName: "T",
    pathogen: "virus",
    difficulty: "normal",
    origin: "usa",
    seed: 3,
    mode: "cure",
  });
  const pathogen = sim.startGame({
    diseaseName: "T",
    pathogen: "virus",
    difficulty: "normal",
    origin: "usa",
    seed: 3,
  });
  assert.match(sim.runCure(pathogen, "lab") ?? "", /chair/, "the pathogen cannot fund labs");
  world.credits = 50;
  assert.match(sim.runOperation(world, "hack") ?? "", /chair/, "and the world cannot hack itself");
  assert.match(sim.runCure(world, "rollout") ?? "", /country/, "a rollout still needs a country");
});

test("the daily run is exactly the seed, chair and world the bot posts", async () => {
  // The setup screen's quick-select and the Discord `#📅-daily-seed` post have to open the same run.
  // This imports the Worker's own derivation rather than a copy of it, so a change to either
  // formula fails here instead of on a day the community cannot replay.
  const { dailyConfig } = await import(
    pathToFileURL(resolve("cloudflare/honeypot/src/daily.mjs")).href
  );
  for (const key of ["2026-11-30", "2026-12-01", "2027-01-01"]) {
    const plan = await sim.dailyPlan(new Date(`${key}T00:00:00Z`));
    const bot = await dailyConfig(key);
    assert.deepEqual(
      plan,
      {
        dayKey: bot.dayKey,
        seed: bot.seed,
        pathogen: bot.pathogen,
        difficulty: bot.difficulty,
        origin: bot.origin,
      },
      `${key} is one run in both implementations`,
    );
    assert.ok(plan.seed >= 1 && plan.seed <= 99999, "the seed is the bot's 1-99,999");
  }
});

test("the daily plan is the same all day and a new one tomorrow", async () => {
  const morning = new Date("2026-11-26T05:00:00Z");
  const evening = new Date("2026-11-26T23:59:00Z");
  const tomorrow = new Date("2026-11-27T05:00:00Z");
  const [a, b, c] = await Promise.all([
    sim.dailyPlan(morning),
    sim.dailyPlan(evening),
    sim.dailyPlan(tomorrow),
  ]);
  assert.deepEqual(a, b, "one world per UTC day");
  assert.equal(a.dayKey, "2026-11-26");
  assert.equal(sim.dailyLabel(morning), "2026-11-26", "the label is the UTC date");
  assert.notEqual(a.seed, c.seed, "tomorrow is a different run");
});

test("a pinned seed reproduces the same world", () => {
  const cfg = {
    diseaseName: "T",
    pathogen: "virus",
    difficulty: "normal",
    origin: "usa",
    seed: 7319,
  };
  const a = sim.startGame(cfg);
  const b = sim.startGame(cfg);
  for (let i = 0; i < 60; i++) {
    sim.stepDay(a);
    sim.stepDay(b);
  }
  assert.equal(sim.totals(a).infected, sim.totals(b).infected);
  assert.equal(a.day, b.day);
});

test("a challenge link carries the run a reader has to beat", () => {
  const st = sim.startGame({
    diseaseName: "T",
    pathogen: "bacteria",
    difficulty: "normal",
    origin: "usa",
    seed: 4242,
  });
  const url = sim.fixtureSearch(
    { ...sim.configOf(st), seed: st.seed },
    { beat: { deadPct: 42.5, day: 12 } },
  );
  const params = new URLSearchParams(url);
  assert.equal(params.get("seed"), "4242");
  assert.equal(params.get("origin"), "usa");
  assert.equal(params.get("pathogen"), "bacteria");
  assert.equal(params.get("difficulty"), "normal");
  assert.equal(params.get("beat"), "42.50,12");
  // The same link a Discord post ends with has to reopen the world it names.
  const replay = sim.readFixture(url);
  assert.equal(replay?.config.seed, 4242, "the link rebuilds the world it names");
  assert.equal(replay?.config.challenge?.deadPct, 42.5, "and carries the mark to beat");
});

test("a released variant spends immunity and can only take hold three times", () => {
  // A new wave is bought, not rolled: it costs credits, it eats a quarter of the world's immunity,
  // and it stops being an option once the strain has run out of letters.
  const st = sim.startGame({
    diseaseName: "T",
    pathogen: "virus",
    difficulty: "normal",
    origin: "usa",
    seed: 11,
  });
  assert.ok(sim.runOperation(st, "variant") !== null, "an unearned variant cannot be released");

  st.credits = 8;
  st.regions.usa.immune = 10_000_000;
  assert.equal(sim.runOperation(st, "variant"), null);
  assert.equal(st.variant.gen, 1);
  assert.match(st.variant.name, /-B$/);
  assert.equal(st.regions.usa.immune, 9_000_000, "a tenth of the protected are taken back");
  // The origin's own first cases are already in this number, so the reinfected tenth lands on top.
  assert.ok(
    st.regions.usa.infected >= 1_000_000 && st.regions.usa.infected < 1_000_100,
    `and show up as infected the day it lands: ${st.regions.usa.infected}`,
  );
  assert.ok(st.variant.escape > 0, "and the new wave does not respect all of what is left");
  assert.ok(
    st.news.some((n) => /A variant emerges/.test(n.text)),
    "the desk reports the variant, not the purchase",
  );

  st.credits = 100;
  for (let i = 0; i < 2; i++) {
    st.ops = {};
    assert.equal(sim.runOperation(st, "variant"), null);
  }
  assert.equal(st.variant.gen, 3);
  st.ops = {};
  assert.ok(sim.runOperation(st, "variant") !== null, "no fourth wave will take hold");
});

test("a published trial slows the cure while it lasts", () => {
  const detected = () => {
    const st = sim.startGame({
      diseaseName: "T",
      pathogen: "virus",
      difficulty: "normal",
      origin: "usa",
      seed: 11,
    });
    let guard = 0;
    while (st.detectedDay === null && st.phase === "playing" && guard++ < 400) sim.stepDay(st);
    return st;
  };
  const plain = detected();
  const stalled = detected();
  stalled.opEffects = [{ id: "trial", until: stalled.day + 90, power: 0.55 }];
  for (let i = 0; i < 8; i++) {
    sim.stepDay(plain);
    sim.stepDay(stalled);
  }
  assert.ok(
    stalled.cure < plain.cure,
    `a retracted trial should slow the programme: ${stalled.cure} against ${plain.cure}`,
  );
});

test("a different seed produces a different outbreak", () => {
  const a = snapshot(play(URL_A).st);
  const b = snapshot(play(URL_A.replace("seed=42", "seed=43")).st);
  assert.notDeepEqual(a, b, "the seed must actually drive the run");
});

/** What counts as worth speaking, as the app read it before the flag existed:
 *  anything except archive/info, region-by-region first cases and border
 *  closures. Kept here as the contract the spoken set must still meet. */
const WAS_SPOKEN = (n) =>
  n.kind !== "archive" &&
  n.kind !== "info" &&
  !/^First cases of |^.* suspends all international travel\.$/.test(n.text);

test("the simulation decides what is spoken, and the spoken set is unchanged", () => {
  const { st } = play("?seed=3&day=150&origin=usa&pathogen=virus&difficulty=normal");
  assert.ok(st.news.length > 0, "the run should have produced news");
  for (const n of st.news) {
    assert.equal(n.milestone, WAS_SPOKEN(n), `${n.day} ${n.kind} "${n.text}"`);
  }
  // And the flavour really is in there, so the check above is not vacuous.
  assert.ok(st.news.some((n) => /^First cases of /.test(n.text)), "expected first-case copy");
});

test("the URL is the whole replay key", () => {
  // Same parameters in a different order, plus an unrelated one, is the same run.
  const reordered =
    "?name=REPLAY&difficulty=brutal&pathogen=bacteria&origin=usa&day=60&seed=42&utm_source=issue";
  assert.deepEqual(snapshot(play(URL_A).st), snapshot(play(reordered).st));
});

test("an origin the game does not have is an error, not the first region", () => {
  // `startGame` used to fall back to `REGIONS[0]` (usa) for an id it did not know, so a fixture link
  // that named a region the game does not have replayed a different map than it named — every
  // "eastasia" row in the project's notes was really `usa` because of it. The check is in
  // `startGame`, so the app, the fixture links and the sweeps all meet it, and this test is the
  // tripwire that keeps a lenient fallback from creeping back in.
  const BASE = { diseaseName: "ORIGIN", pathogen: "bacteria", difficulty: "normal", origin: "usa" };
  assert.throws(() => sim.startGame({ ...BASE, origin: "no-such-region" }), {
    message: 'Unknown origin "no-such-region"',
  });
  // The fixture path must not swallow it either: a link with a typo has to fail, not play usa.
  assert.throws(
    () => sim.replayFixture(sim.readFixture("?seed=7&day=10&origin=no-such-region")),
    /Unknown origin "no-such-region"/,
  );
  // And the run it does accept is the region the link names, so the throw is not passing by
  // rejecting everything: greenland is a real id and comes back as greenland.
  assert.equal(sim.replayFixture(sim.readFixture("?seed=7&day=10&origin=greenland")).origin, "greenland");
});

test("the vaccine branch opens from basic transmission or drug resistance", () => {
  // The first sentence of the branch — "get into the programme that makes the cure" — needs a way in,
  // and the two ways are different builds: a spreader that never touched drug resistance and a
  // strain that only cared about treatment. `requiresAny` is that "or", so neither build is shut out.
  const base = { diseaseName: "VACC", pathogen: "bacteria", difficulty: "normal", origin: "usa", seed: 31 };

  const air = sim.startGame(base);
  air.dna = 400;
  assert.equal(sim.buyNode(air, "n_vacc1"), false, "a strain with no reach has no way in");
  assert.ok(sim.buyNode(air, "t_air1"), "airborne transmission");
  assert.ok(sim.buyNode(air, "n_vacc1"), "is one way in");
  assert.equal(air.stats.vaccine, 0.35, "and the rollout now converts 35% fewer");

  const drug = sim.startGame(base);
  drug.dna = 400;
  assert.ok(sim.buyNode(drug, "a_drug1"), "drug resistance");
  assert.ok(sim.buyNode(drug, "n_vacc1"), "is the other way in");

  // The ladder itself is a ladder: each tier needs the one above it.
  assert.equal(sim.buyNode(air, "n_vacc3"), false, "the last step is not reachable from the first");
  assert.ok(sim.buyNode(air, "n_vacc2"), "mimicry follows the drift");
  assert.equal(air.stats.research, 0.25, "and the lab stock counts for a quarter less");
  assert.ok(sim.buyNode(air, "n_vacc3"), "contamination follows mimicry");
});

test("cold-chain drift and antigenic mimicry slow the world from inside", () => {
  // The branch does not touch the map directly: it changes what the world's own machinery achieves,
  // so the two runs are the same outbreak with the same seed and the same purchases, and the only
  // difference is what the programme gets out of them.
  const base = { diseaseName: "VACC", pathogen: "bacteria", difficulty: "normal", origin: "usa", seed: 41 };
  const plain = sim.startGame(base);
  const sick = sim.startGame(base);
  for (const st of [plain, sick]) {
    st.dna = 400;
    sim.buyNode(st, "t_air1");
    st.regions.usa.infected = 4e6;
    st.cure = 60;
    st.detectedDay = 0;
    st.researchCapacity = 80;
    // The priority weighting reads the same outbreak in both runs, but its "global" arm is the flat
    // stock, which is what makes the capacity term the only variable here.
    st.cureMode = "global";
  }
  assert.ok(sim.buyNode(sick, "n_vacc1"));
  assert.ok(sim.buyNode(sick, "n_vacc2"));

  sim.stepDay(plain);
  sim.stepDay(sick);

  const ratio = sick.regions.usa.immune / plain.regions.usa.immune;
  assert.ok(
    Math.abs(ratio - 0.65) < 0.01,
    `the rollout protects ${Math.round(ratio * 100)}% as many people as it would have`,
  );
  // 0.24 + 0.9·(0.8·0.75) against 0.24 + 0.9·0.8: the same programme, a quarter of its stock wasted.
  const plainGain = plain.cure - 60;
  const sickGain = sick.cure - 60;
  assert.ok(
    Math.abs(sickGain - plainGain * ((0.24 + 0.54) / (0.24 + 0.72))) < 0.02,
    `cure gain ${sickGain.toFixed(3)} against ${plainGain.toFixed(3)}`,
  );
});

test("batch contamination is a one-time shock, and the institutions notice", () => {
  const base = { diseaseName: "VACC", pathogen: "virus", difficulty: "normal", origin: "usa", seed: 51 };
  const st = sim.startGame(base);
  st.dna = 600;
  for (const id of ["t_air1", "n_vacc1", "n_vacc2"]) assert.ok(sim.buyNode(st, id), id);
  st.regions.usa.immune = 10e6;
  st.regions.china.immune = 4e6;
  const usaCases = st.regions.usa.infected;

  assert.ok(sim.buyNode(st, "n_vacc3"));
  assert.ok(Math.abs(st.regions.usa.immune - 8.5e6) < 1, "15% of the protected lose it in one day");
  assert.ok(Math.abs(st.regions.usa.infected - (usaCases + 1.5e6)) < 1, "and are cases again, not just exposed");
  assert.ok(Math.abs(st.regions.china.immune - 3.4e6) < 1, "the share is worldwide");

  assert.equal(st.institutions.lab.alert, 25, "the lab that signed the release starts asking");
  assert.equal(st.institutions.regulator.alert, 25, "so does the regulator");
  assert.equal(st.institutions.media.alert, 0, "the network signed nothing");
  const bulletin = st.news.find((n) => n.milestone && /contaminated lot/.test(n.text));
  assert.ok(bulletin, "the desk reports the batch, not the purchase");
  assert.equal(bulletin.topic, "cure");

  // One-shot: the shock is the purchase, so the next day is an ordinary day again.
  const protectedAfter = st.regions.usa.immune;
  sim.stepDay(st);
  assert.ok(st.regions.usa.immune > protectedAfter - 1, "no second shock on the next day");
});

test("a run with the vaccine branch is still a function of its seed", () => {
  const run = () => {
    const st = sim.startGame({ diseaseName: "VACC", pathogen: "virus", difficulty: "normal", origin: "usa", seed: 77 });
    st.dna = 600;
    for (const id of ["t_air1", "n_vacc1", "n_vacc2", "n_vacc3"]) assert.ok(sim.buyNode(st, id), id);
    for (let i = 0; i < 40; i++) sim.stepDay(st);
    return st;
  };
  const a = run();
  const b = run();
  assert.deepEqual(snapshot(a), snapshot(b), "the branch reads no clock and no randomness");
  assert.deepEqual(a.institutions, b.institutions, "and its alert bookkeeping replays exactly");
  assert.deepEqual(a.stats, b.stats);
});

test("the clock in a cure run never buys the vaccine branch", () => {
  // The balance guarantee, held by the trait data: every node in the branch is `manual`, so
  // `autoEvolve` — the pathogen in a cure run, and the arm every cure-sweep row reports — cannot
  // spend the disease's DNA on sabotaging the programme it is being measured against.
  for (const id of ["n_vacc1", "n_vacc2", "n_vacc3"]) {
    assert.equal(sim.NODE_BY_ID[id].manual, true, `${id} is the player's move`);
  }
  const st = sim.startGame({ diseaseName: "CLOCK", pathogen: "bacteria", difficulty: "normal", origin: "usa", seed: 5, mode: "cure" });
  for (let i = 0; i < 400 && st.phase === "playing"; i++) sim.stepDay(st);
  assert.ok(st.day >= 100, `the run has to have played, day ${st.day}`);
  for (const id of ["n_vacc1", "n_vacc2", "n_vacc3"]) {
    assert.ok(!st.purchased[id], `the clock never buys ${id}`);
  }
});
