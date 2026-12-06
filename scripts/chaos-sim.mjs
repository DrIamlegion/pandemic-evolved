#!/usr/bin/env node
/**
 * Chaos fuzzer for the simulation.
 *
 * A run is a pure function of its seed, so a failing seed is the whole bug report: every run below
 * is described by one number, and `--seed <N>` replays exactly that run. The fuzzer plays both chairs,
 * every pathogen and every difficulty, and after every action and every tick it checks the
 * invariants a run must never break: finite and non-negative purses, conserved regional populations,
 * a bench that stays inside its own capacity, and a reset that leaks nothing.
 *
 *   npm run chaos:sim                    520 seeded runs
 *   npm run chaos:sim -- --runs=1000 --days=200
 *   npm run chaos:sim -- --seed=123456789 --verbose   replay the run a failure printed
 *   CHAOS_SEED=123456 npm run chaos:sim   walk the range from a base seed (the nightly workflow)
 *
 * The last fifteen actions are printed with the seed, so a failure is a sequence to re-run, not a
 * story about one. Exit code 1 when anything breaks.
 */

import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";

const OUT = "node_modules/.cache/pandemic-chaos";

const argv = new Map();
for (const argument of process.argv.slice(2)) {
  const [key, value] = argument.replace(/^--/, "").split("=");
  argv.set(key, value ?? "1");
}

// The nightly workflow randomises the range through the environment: `npm run test:chaos` runs two
// scripts, so npm's trailing arguments would land on the second one and never reach the sim. A flag
// still wins, so a hand-run sweep and a replay behave exactly as they always have.
const RUNS = Number(argv.get("runs") ?? process.env.CHAOS_RUNS ?? 520);
const DAYS = Number(argv.get("days") ?? 120);
const BASE = Number(argv.get("seed") ?? process.env.CHAOS_SEED ?? 1);
const VERBOSE = argv.has("verbose");
const ONLY = argv.has("seed") ? BASE : null;

const PATHOGENS = ["bacteria", "virus", "fungus"];
const DIFFICULTIES = ["casual", "normal", "brutal"];

/** Deterministic 32-bit PRNG: the same seed is the same storm on every machine. */
function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rand, list) => list[Math.floor(rand() * list.length) % list.length];

/** Everything about a run except its seed, derived from the seed so one number is a full replay. */
function configFor(seed, origins) {
  const rand = mulberry32(seed ^ 0x9e3779b9);
  return {
    mode: pick(rand, ["pathogen", "cure"]),
    pathogen: pick(rand, PATHOGENS),
    difficulty: pick(rand, DIFFICULTIES),
    origin: pick(rand, origins),
  };
}

/** The seed of run `index` in the default sweep, so the sweep itself is reproducible. */
function seedAt(index) {
  return 1 + (((BASE * 2654435761 + index * 40503) >>> 0) % 999999999);
}

function deepScan(root, out) {
  const stack = [[root, "state", 0]];
  let visited = 0;
  while (stack.length && visited < 40000) {
    const [value, path, depth] = stack.pop();
    visited += 1;
    if (typeof value === "number") {
      if (!Number.isFinite(value)) out.push(`${path} = ${String(value)}`);
      continue;
    }
    if (!value || typeof value !== "object" || depth > 7) continue;
    if (Array.isArray(value)) {
      for (let i = 0; i < value.length; i += 1) stack.push([value[i], `${path}[${i}]`, depth + 1]);
      continue;
    }
    for (const key of Object.keys(value)) stack.push([value[key], `${path}.${key}`, depth + 1]);
  }
}

/**
 * The invariants of a tick. Each one is something the rest of the game assumes: a purse that cannot
 * go below zero (every price comparison is a `<`), a region whose three buckets never sum past its
 * population, a bench that never grows a trait twice, a dish whose progress is a share of its own
 * clock. Broken silently, each of them turns a later decision into nonsense.
 */
function invariants(env, st, { fresh = false } = {}) {
  const out = [];
  const finite = (label, value) => {
    if (!Number.isFinite(value)) out.push(`${label} = ${String(value)}`);
  };
  const nonNegative = (label, value) => {
    finite(label, value);
    if (Number.isFinite(value) && value < 0) out.push(`${label} = ${value} is negative`);
  };

  nonNegative("dna", st.dna);
  nonNegative("dnaEarned", st.dnaEarned);
  nonNegative("budget", st.budget);
  nonNegative("credits", st.credits);
  nonNegative("responseSpent", st.responseSpent);
  nonNegative("caseUnread", st.caseUnread);
  finite("day", st.day);
  finite("cure", st.cure);
  finite("researchCapacity", st.researchCapacity);
  finite("rng", st.rng);
  if (Number.isFinite(st.cure) && (st.cure < 0 || st.cure > 100)) out.push(`cure = ${st.cure} outside 0-100`);

  deepScan(st, out);

  for (const def of env.REGIONS) {
    const region = st.regions?.[def.id];
    if (!region) {
      out.push(`regions.${def.id} is missing`);
      continue;
    }
    const label = `regions.${def.id}`;
    nonNegative(`${label}.infected`, region.infected);
    nonNegative(`${label}.dead`, region.dead);
    nonNegative(`${label}.immune`, region.immune);
    const total = region.infected + region.dead + region.immune;
    if (Number.isFinite(total) && total > def.pop * (1 + 1e-6) + 1) {
      out.push(
        `${label} holds ${Math.round(total)} people in a country of ${Math.round(def.pop)} ` +
          `(infected ${Math.round(region.infected)}, dead ${Math.round(region.dead)}, immune ${Math.round(region.immune)})`,
      );
    }
  }

  const capacity = env.slotCapacity(st);
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 3) out.push(`slotCapacity = ${capacity}`);
  const cultures = st.cultures ?? [];
  if (cultures.length > capacity) out.push(`${cultures.length} dishes in a ${capacity}-dish bench`);
  const growing = new Set();
  for (const culture of cultures) {
    if (growing.has(culture.nodeId)) out.push(`trait ${culture.nodeId} is growing twice`);
    growing.add(culture.nodeId);
    if (st.purchased[culture.nodeId]) out.push(`trait ${culture.nodeId} is both growing and purchased`);
    if (!Number.isFinite(culture.totalDays) || culture.totalDays < 1) {
      out.push(`culture ${culture.nodeId} totalDays = ${String(culture.totalDays)}`);
    }
    if (!Number.isFinite(culture.daysLeft) || culture.daysLeft < 0) {
      out.push(`culture ${culture.nodeId} daysLeft = ${String(culture.daysLeft)}`);
    }
    if (!Number.isFinite(culture.paid) || culture.paid < 0) {
      out.push(`culture ${culture.nodeId} paid = ${String(culture.paid)}`);
    }
    if (Number.isFinite(culture.totalDays) && Number.isFinite(culture.daysLeft)) {
      const progress = (culture.totalDays - culture.daysLeft) / culture.totalDays;
      if (!(progress >= 0 && progress <= 1)) {
        out.push(`culture ${culture.nodeId} progress = ${progress}`);
      }
    }
  }
  if (st.cultures.length > 0 && st.cultureFocus && !growing.has(st.cultureFocus)) {
    out.push(`cultureFocus = ${st.cultureFocus} names no running dish`);
  }
  if (st.cultures.length === 0 && st.cultureFocus) out.push(`cultureFocus = ${st.cultureFocus} with an empty bench`);

  const bubbles = st.bubbles ?? [];
  if (bubbles.length > env.BUBBLE.max) out.push(`${bubbles.length} awards on an ${env.BUBBLE.max}-wide plate`);
  const bubbleIds = new Set();
  for (const bubble of bubbles) {
    if (bubbleIds.has(bubble.id)) out.push(`award id ${bubble.id} is on the plate twice`);
    bubbleIds.add(bubble.id);
    if (!Number.isFinite(bubble.amount) || bubble.amount <= 0) out.push(`award ${bubble.id} amount = ${bubble.amount}`);
  }

  const samples = st.fieldSamples ?? [];
  if (samples.length > env.FIELD_SAMPLE.max) out.push(`${samples.length} field samples (max ${env.FIELD_SAMPLE.max})`);
  const sampleIds = new Set();
  for (const sample of samples) {
    if (sampleIds.has(sample.id)) out.push(`field sample ${sample.id} is on the map twice`);
    sampleIds.add(sample.id);
    if (!Number.isFinite(sample.daysLeft) || sample.daysLeft < 0) out.push(`sample ${sample.id} daysLeft = ${sample.daysLeft}`);
  }

  for (const [nodeId, value] of Object.entries(st.purchased ?? {})) {
    if (value !== true) out.push(`purchased.${nodeId} = ${String(value)}`);
  }
  for (const move of st.moves ?? []) {
    if (!env.NODE_BY_ID[move.nodeId]) out.push(`move names unknown trait ${move.nodeId}`);
    if (!Number.isFinite(move.day)) out.push(`move day = ${String(move.day)}`);
  }

  if (fresh) {
    const leaks = [];
    if (bubbles.length) leaks.push(`${bubbles.length} awards`);
    if (cultures.length) leaks.push(`${cultures.length} dishes`);
    if (samples.length) leaks.push(`${samples.length} samples`);
    if ((st.moves ?? []).length) leaks.push(`${st.moves.length} moves`);
    if (Object.keys(st.purchased ?? {}).length) leaks.push(`${Object.keys(st.purchased).length} traits`);
    if (st.caseUnread) leaks.push(`${st.caseUnread} unread exhibits`);
    if (st.lastCulture) leaks.push(`lastCulture ${st.lastCulture.nodeId}`);
    if (st.cultureFocus) leaks.push(`cultureFocus ${st.cultureFocus}`);
    if (st.phase !== "playing") leaks.push(`phase ${st.phase}`);
    if (st.day > 1) leaks.push(`day ${st.day}`);
    if (leaks.length) out.push(`a fresh run leaked ${leaks.join(", ")}`);
  }

  return out;
}

/** The most recent `count` entries of the action trail, oldest first. */
const tail = (trail, count = 15) => trail.slice(-count);

async function main() {
  console.log("chaos-sim: building the simulation harness");
  await build({
    configFile: false,
    logLevel: "error",
    ssr: { noExternal: true },
    build: {
      ssr: "scripts/chaos-harness.ts",
      outDir: OUT,
      emptyOutDir: true,
      target: "node22",
      minify: false,
      rollupOptions: { output: { entryFileNames: "chaos-harness.mjs" } },
    },
  });
  const env = await import(pathToFileURL(resolve(OUT, "chaos-harness.mjs")).href);
  const origins = env.REGIONS.map((def) => def.id);
  const cureActions = Object.keys(env.CURE_ACTIONS);
  const operations = Object.keys(env.OPERATIONS);

  const start = (config, seed) =>
    env.startGame({
      diseaseName: "Chaos Strain",
      pathogen: config.pathogen,
      difficulty: config.difficulty,
      origin: config.origin,
      mode: config.mode,
      seed,
      live: true,
    });

  /**
   * One seeded storm. Returns null when the run held together, or a failure carrying the seed, where
   * it broke, the invariant lines and the last actions that led there.
   */
  function play(seed) {
    const config = configFor(seed, origins);
    const rand = mulberry32(seed ^ 0x5bf03635);
    let st = start(config, seed);
    const trail = [];
    let resets = 0;
    let ticks = 0;
    let actions = 0;


    const note = (label) => {
      trail.push(`d${st.day} ${label}`);
      if (trail.length > 60) trail.shift();
    };
    const fail = (where, problems) => ({ seed, config, where, problems, trail: tail(trail), ticks, actions });

    const verify = (where, options) => {
      const problems = invariants(env, st, options);
      return problems.length ? fail(where, problems.slice(0, 8)) : null;
    };

    // ---- actions -------------------------------------------------------------------------------

    const actPop = () => {
      if (!st.bubbles.length) return note("pop: empty plate");
      const ids = st.bubbles.map((bubble) => bubble.id);
      const target = pick(rand, ids);
      const first = env.popBubble(st, target);
      if (first <= 0) return note(`pop: award ${target} paid nothing`);
      note(`pop: award ${target} +${first}`);
      // A double click lands on the same award: it must find nothing the second time.
      const second = env.popBubble(st, target);
      if (second !== 0) return fail(`award ${target} banked twice`, [`second click paid ${second}`]);
      if (rand() < 0.4) {
        const dna = st.dna;
        for (const id of ids) env.popBubble(st, id);
        note(`pop: swept the plate, dna ${Math.round(st.dna - dna)}`);
      }
      return null;
    };

    const actIncubate = () => {
      const open = env.NODES.filter(
        (node) => !st.purchased[node.id] && (!node.only || node.only === st.pathogen),
      );
      if (!open.length) return note("incubate: every trait is bought");
      const node = pick(rand, open);
      const before = st.dna;
      let started = env.startIncubation(st, node.id);
      if (!started && env.slotCapacity(st) < env.INCUBATOR.max) {
        env.expandIncubator(st);
        started = env.startIncubation(st, node.id);
      }
      const paid = before - st.dna;
      note(`incubate: ${node.id} ${started ? `reserved ${Math.round(paid)}` : "refused"}`);
      if (started) {
        // The same tap twice: a second reservation for the same trait would charge twice and land
        // one trait for two prices.
        const again = env.startIncubation(st, node.id);
        if (again) return fail(`trait ${node.id} grew twice`, ["a second start for a running culture was accepted"]);
        if (st.dna !== before - paid) return fail(`trait ${node.id} charged twice`, []);
      }
      return null;
    };

    const actSlot = () => {
      const before = st.dna;
      const first = env.expandIncubator(st);
      const second = env.expandIncubator(st);
      note(`slot: ${first ? "widened" : "refused"} then ${second ? "widened" : "refused"} (${Math.round(before - st.dna)} dna)`);
      if (first && second && env.slotCost(st) === null && env.slotCapacity(st) > env.INCUBATOR.max) {
        return fail("matrix widened past three dishes", []);
      }
      return null;
    };

    const actSell = () => {
      const owned = Object.keys(st.purchased);
      if (!owned.length) return note("sell: nothing owned");
      const nodeId = pick(rand, owned);
      const sold = env.sellNode(st, nodeId);
      const again = env.sellNode(st, nodeId);
      note(`sell: ${nodeId} ${sold ? "sold" : "refused"} then ${again ? "sold" : "refused"}`);
      if (again) return fail(`trait ${nodeId} refunded twice`, []);
      return null;
    };

    const actCancel = () => {
      if (!st.cultures.length) return note("cancel: empty bench");
      const nodeId = pick(rand, st.cultures.map((culture) => culture.nodeId));
      const refund = env.cancelIncubation(st, nodeId);
      note(`cancel: ${nodeId} refunded ${Math.round(refund)}`);
      if (!Number.isFinite(refund) || refund < 0) return fail(`cancel ${nodeId} refunded ${refund}`, []);
      if (env.cancelIncubation(st, nodeId) !== 0) return fail(`cancel ${nodeId} refunded twice`, []);
      return null;
    };

    const actCure = () => {
      const id = pick(rand, cureActions);
      const region = rand() < 0.5 ? pick(rand, origins) : null;
      const first = env.runCure(st, id, region);
      const second = env.runCure(st, id, region);
      // Two labs in one day is the world's money, not a double charge: the purse check below is the
      // invariant, not the count. A double click on a control that refuses twice is the app's job.
      note(`cure: ${id} ${first ?? "ran"}; again ${second ? "refused" : "ran"}`);
      return null;
    };

    const actOperation = () => {
      const id = pick(rand, operations);
      const region = rand() < 0.5 ? pick(rand, origins) : null;
      const first = env.runOperation(st, id, region);
      const second = env.runOperation(st, id, region);
      note(`op: ${id} ${first ?? "ran"}; again ${second ? "refused" : "ran"}`);
      if (second === null) return fail(`operation ${id} ran twice on the same day`, []);
      return null;
    };

    const actSpore = () => {
      const first = env.fireSpore(st);
      const second = env.fireSpore(st);
      note(`spore: ${first ? "fired" : "refused"} then ${second ? "fired" : "refused"}`);
      if (first && second) return fail("two spore charges fired on one day", []);
      return null;
    };

    const actHarvest = () => {
      if (!st.fieldSamples.length) return note("harvest: nothing on the map");
      const id = pick(rand, st.fieldSamples.map((sample) => sample.id));
      const first = env.collectFieldSample(st, id);
      const second = env.collectFieldSample(st, id);
      note(`harvest: ${id} +${first}, again +${second}`);
      if (first > 0 && second !== 0) return fail(`sample ${id} harvested twice`, []);
      return null;
    };

    const actLab = () => {
      if (!st.cultures.length) return note("lab: nothing to tune");
      const nodeId = pick(rand, st.cultures.map((culture) => culture.nodeId));
      env.focusCulture(st, nodeId);
      env.markCaseRead(st);
      note(`lab: focused ${nodeId}, case read`);
      return null;
    };

    const compareSave = (back) => {
      const problems = [];
      if (back.day !== st.day) problems.push(`day ${back.day} vs ${st.day}`);
      if (back.dna !== st.dna) problems.push(`dna ${back.dna} vs ${st.dna}`);
      if (back.budget !== st.budget) problems.push(`budget ${back.budget} vs ${st.budget}`);
      if (back.credits !== st.credits) problems.push(`credits ${back.credits} vs ${st.credits}`);
      if (back.cultures.length !== st.cultures.length) problems.push("the bench changed");
      if (back.bubbles.length !== st.bubbles.length) problems.push("the plate changed");
      if (back.moves.length !== st.moves.length) problems.push("the move ledger changed");
      if (Object.keys(back.purchased).length !== Object.keys(st.purchased).length) problems.push("the genome changed");
      if (back.bubbleLife !== st.bubbleLife) problems.push(`bubbleLife ${back.bubbleLife} vs ${st.bubbleLife}`);
      return problems;
    };

    const actSave = () => {
      const back = env.deserializeRun(env.serializeRun(st));
      if (!back) return fail("a save of a playing run was refused", []);
      const problems = compareSave(back);
      note(`save: round-tripped at d${st.day}`);
      tally.saves += 1;
      if (problems.length) return fail("save round-trip changed the run", problems);
      st = back;
      return null;
    };

    const actLegacy = () => {
      const parsed = JSON.parse(env.serializeRun(st));
      const legacy = parsed.state;
      // The v1.3 shape: one dish under `incubating`, none of the fields added after it.
      legacy.cultures = undefined;
      legacy.incubatorUpgrades = undefined;
      legacy.cultureFocus = undefined;
      legacy.bubbleLife = undefined;
      legacy.live = undefined;
      legacy.fieldSamples = undefined;
      legacy.caseUnread = undefined;
      legacy.incubating = st.cultures[0]
        ? {
            nodeId: st.cultures[0].nodeId,
            daysLeft: st.cultures[0].daysLeft,
            totalDays: st.cultures[0].totalDays,
            paid: st.cultures[0].paid,
            stabilized: st.cultures[0].stabilized,
            titrated: st.cultures[0].titrated,
          }
        : undefined;
      const back = env.migrateSave(JSON.parse(JSON.stringify(parsed)));
      if (!back) return fail("a v1.3 save was refused", []);
      const problems = [];
      if (back.live !== true) problems.push(`live = ${back.live}`);
      if (back.bubbleLife !== env.BUBBLE.lifeDays) problems.push(`bubbleLife = ${back.bubbleLife}`);
      if (back.cultures.length !== Math.min(1, st.cultures.length)) problems.push("the old dish was lost");
      if (back.incubatorUpgrades !== 0) problems.push(`incubatorUpgrades = ${back.incubatorUpgrades}`);
      note(`legacy: migrated at d${st.day}`);
      tally.legacy += 1;
      if (problems.length) return fail("a v1.3 save migrated wrong", problems);
      st = back;
      return null;
    };

    const actMalformed = () => {
      const raw = env.serializeRun(st);
      const cut = raw.slice(0, Math.floor(rand() * raw.length));
      for (const [label, payload] of [
        ["truncated", cut],
        ["null", "null"],
        ["empty", ""],
        ["empty object", "{}"],
        ["state null", '{"v":1,"state":null}'],
        ["newer build", JSON.stringify({ v: env.SAVE_VERSION + 1, state: JSON.parse(raw).state })],
      ]) {
        let back;
        try {
          back = env.deserializeRun(payload);
        } catch (error) {
          return fail(`a ${label} save threw`, [String(error && error.stack ? error.stack : error)]);
        }
        if (back) return fail(`a ${label} save was resumed`, ["a payload that is not a run became one"]);
      }
      // A saved run whose core numbers were corrupted must be repaired or refused, never adopted
      // into a NaN purse: every price comparison is a `<`, and NaN fails all of them.
      const poisoned = JSON.parse(raw);
      poisoned.state.dna = "not a number";
      poisoned.state.budget = null;
      const back = env.migrateSave(poisoned);
      note(`malformed: six payloads refused at d${st.day}`);
      tally.malformed += 1;
      if (back) {
        st = back;
        const problems = invariants(env, st);
        if (problems.length) return fail("a corrupted save resumed with bad numbers", problems.slice(0, 4));
      }
      return null;
    };

    const actReset = () => {
      resets += 1;
      tally.resets += 1;
      st = start(config, seed + resets);
      const problems = invariants(env, st, { fresh: true });
      note(`reset: fresh run #${resets}`);
      return problems.length ? fail(`reset #${resets} leaked state`, problems) : null;
    };

    const actSpeed = () => {
      // Pause is zero ticks, and ×3 is three: the same actions over a different number of days is
      // what a speed change looks like to the simulation.
      const extra = Math.floor(rand() * 4);
      note(`speed: ${extra} extra tick(s)`);
      for (let i = 0; i < extra && st.phase === "playing"; i += 1) {
        env.stepDay(st);
        ticks += 1;
        const problem = verify(`after a speed tick at d${st.day}`);
        if (problem) return problem;
      }
      return null;
    };

    const menu =
      config.mode === "cure"
        ? [
            ["cure", 24],
            ["harvest", 6],
            ["save", 9],
            ["legacy", 5],
            ["malformed", 4],
            ["lab", 4],
            ["speed", 8],
            ["reset", 1],
          ]
        : [
            ["pop", 20],
            ["incubate", 20],
            ["slot", 10],
            ["sell", 8],
            ["cancel", 6],
            ["op", 8],
            ["spore", 4],
            ["harvest", 8],
            ["lab", 4],
            ["save", 8],
            ["legacy", 4],
            ["malformed", 3],
            ["speed", 6],
            ["reset", 1],
          ];
    const total = menu.reduce((sum, [, weight]) => sum + weight, 0);
    const choose = () => {
      let roll = rand() * total;
      for (const [name, weight] of menu) {
        roll -= weight;
        if (roll <= 0) return name;
      }
      return menu[0][0];
    };
    const run = {
      pop: actPop,
      incubate: actIncubate,
      slot: actSlot,
      sell: actSell,
      cancel: actCancel,
      cure: actCure,
      op: actOperation,
      spore: actSpore,
      harvest: actHarvest,
      lab: actLab,
      save: actSave,
      legacy: actLegacy,
      malformed: actMalformed,
      reset: actReset,
      speed: actSpeed,
    };

    // ---- the storm -----------------------------------------------------------------------------

    const opening = verify("the opening tick", { fresh: true });
    if (opening) return opening;

    for (let day = 0; day < DAYS && st.phase === "playing"; day += 1) {
      const actionsToday = 1 + Math.floor(rand() * 6);
      for (let i = 0; i < actionsToday; i += 1) {
        // A run can end mid-day (the last dose, the last border). The desk stops there; a save of a
        // finished run is refused on purpose, so nothing else should be asked of it.
        if (st.phase !== "playing") break;
        const name = choose();
        let problem;
        try {
          problem = run[name]();
        } catch (error) {
          return fail(`${name} threw`, [String(error && error.stack ? error.stack : error)]);
        }
        actions += 1;
        if (problem) return problem;
        const after = verify(`after ${name}`);
        if (after) return after;
      }
      if (st.phase !== "playing") break;
      const ownedBefore = Object.keys(st.purchased).length;
      const dueToday = st.cultures.filter((culture) => culture.daysLeft <= 1).length;
      try {
        env.stepDay(st);
      } catch (error) {
        return fail("stepDay threw", [String(error && error.stack ? error.stack : error)]);
      }
      ticks += 1;
      // The matrix's worst case, counted rather than assumed: two or three dishes finishing on the
      // same tick is the shape the multi-slot bench exists to handle.
      if (dueToday >= 2 && Object.keys(st.purchased).length - ownedBefore >= 2) tally.sameDay += 1;
      tally.maxDishes = Math.max(tally.maxDishes, st.cultures.length);
      tally.maxDay = Math.max(tally.maxDay, st.day);
      const after = verify(`after tick d${st.day}`);
      if (after) return after;
    }

    if (VERBOSE) {
      console.log(
        `  seed ${seed} · ${config.mode}/${config.pathogen}/${config.difficulty} · day ${st.day} · ` +
          `${resets} reset(s) · ${actions} actions`,
      );
    }
    return null;
  }

  const started = Date.now();
  const failures = [];
  let played = 0;
  const tally = { sameDay: 0, maxDishes: 0, saves: 0, legacy: 0, malformed: 0, resets: 0, maxDay: 0 };
  const seeds = ONLY !== null ? [ONLY] : Array.from({ length: RUNS }, (_, index) => seedAt(index));
  console.log(
    `chaos-sim: ${seeds.length} seeded run(s), ${DAYS} days each` +
      (ONLY !== null ? ` — replaying seed ${ONLY}` : ` (base seed ${BASE})`),
  );

  for (const [index, seed] of seeds.entries()) {
    if (!VERBOSE && index > 0 && index % 100 === 0) {
      console.log(`chaos-sim: ${index}/${seeds.length} runs, ${failures.length} failure(s)`);
    }
    let result;
    try {
      result = play(seed);
    } catch (error) {
      result = {
        seed,
        config: configFor(seed, origins),
        where: "the harness threw",
        problems: [String(error && error.stack ? error.stack : error)],
        trail: [],
        ticks: 0,
        actions: 0,
      };
    }
    played += 1;
    if (result) failures.push(result);
  }

  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log("");
  console.log(`chaos-sim: ${played} runs in ${seconds}s`);
  console.log(`chaos-sim: ${failures.length === 0 ? "no invariant broke" : `${failures.length} failing run(s)`}`);
  console.log(
    `chaos-sim: coverage — ${tally.sameDay} same-day multi-dish landing(s), max ${tally.maxDishes} dish(es) at once, ` +
      `${tally.saves} save round-trip(s), ${tally.legacy} v1.3 migration(s), ${tally.malformed} malformed payload set(s), ` +
      `${tally.resets} reset(s), latest day ${tally.maxDay}`,
  );

  if (failures.length > 0) {
    console.log("");
    for (const failure of failures.slice(0, 12)) {
      console.log(`FAIL seed ${failure.seed} · ${failure.where}`);
      console.log(
        `     ${failure.config.mode}/${failure.config.pathogen}/${failure.config.difficulty} from ${failure.config.origin}, ` +
          `${failure.ticks} ticks, ${failure.actions} actions`,
      );
      for (const problem of failure.problems) console.log(`     · ${problem}`);
      console.log(`     last actions: ${failure.trail.join(" | ") || "(none)"}`);
      console.log(`     REPRODUCE: npm run chaos:sim -- --seed=${failure.seed} --verbose`);
      console.log("");
    }
    if (failures.length > 12) console.log(`... and ${failures.length - 12} more failing runs`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(`chaos-sim: ${error && error.stack ? error.stack : String(error)}`);
  process.exit(1);
});
