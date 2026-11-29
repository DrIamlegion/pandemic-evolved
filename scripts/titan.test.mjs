import test from "node:test";
import assert from "node:assert/strict";

import {
  TITAN_COST,
  TITAN_SETUP,
  createTitan,
  forecastRisk,
  observeTitan,
  readPlayerTactics,
  titanDay,
} from "../src/game/titanAi.ts";

/**
 * The Titan is a policy over the existing run, not a second model. These tests hold its three promises
 * down without a browser: the rolling memory and the dominant tactic, the threat radar's ranking, and
 * the two playbooks' choices (screen vs. media, the trap's two beats, Apex's saved pulses and unrest
 * spikes). The last test is the clone contract: a decision may move the Titan's own memory, but never
 * a case, a border or the cure.
 */

const defs = {
  a: { id: "a", pop: 100e6, air: 0.9, sea: 0.9, wealth: 0.8 },
  b: { id: "b", pop: 100e6, air: 0.8, sea: 0.7, wealth: 0.8 },
  c: { id: "c", pop: 50e6, air: 0.1, sea: 0.1, wealth: 0.4 },
  d: { id: "d", pop: 50e6, air: 0.2, sea: 0.2, wealth: 0.4 },
};
const neighbours = { a: ["b"], b: ["a"], c: [], d: ["c"] };

function reg(over = {}) {
  return {
    infected: 0,
    dead: 0,
    immune: 0,
    alert: 0,
    bordersClosed: false,
    smugglingActive: false,
    riotActive: false,
    riotDays: 0,
    dormantReservoir: 0,
    reservoirDay: 0,
    screening: 0,
    fear: 10,
    econStrain: 10,
    unrest: 10,
    compliance: 80,
    ...over,
  };
}

function makeState(opts = {}) {
  const { mode = "pathogen", difficulty = "normal", pathogen = "virus", ...rest } = opts;
  return {
    day: 20,
    phase: "playing",
    mode,
    pathogen,
    difficulty,
    cure: 0,
    detectedDay: 10,
    labs: 0,
    responseSpent: 0,
    stats: { severity: 5 },
    institutions: { media: { alert: 0 } },
    unique: { active: false, level: 0, lastUse: -999, uses: 0 },
    regions: { a: reg(), b: reg(), c: reg(), d: reg() },
    titan: createTitan(mode, difficulty, 7),
    ...rest,
  };
}

/** Give the window a history, so the dominant tactic is not decided by one day. */
function prime(t, pattern, n = 20, value = 1) {
  for (let i = 0; i < n; i++) {
    t.recent.push({
      day: i + 1,
      stealth: pattern === "stealth" ? value : 0,
      unrest: pattern === "unrest" ? value : 0,
      smuggling: pattern === "smuggling" ? value : 0,
      lockdown: pattern === "lockdown" ? value : 0,
    });
  }
  t.dominant = pattern;
  t.confidence = value;
}

test("each difficulty gets its own memory, forecast and playbook", () => {
  assert.equal(TITAN_SETUP.casual.memoryDays, 15);
  assert.equal(TITAN_SETUP.normal.memoryDays, 18);
  assert.equal(TITAN_SETUP.brutal.memoryDays, 20);
  assert.equal(TITAN_SETUP.casual.forecastDays, 2);
  assert.equal(TITAN_SETUP.brutal.forecastDays, 3);
  assert.equal(TITAN_SETUP.casual.traps, false);
  assert.equal(TITAN_SETUP.normal.traps, true);
  assert.equal(TITAN_SETUP.brutal.traps, true);
  assert.ok(TITAN_SETUP.brutal.cadence < TITAN_SETUP.normal.cadence);
  assert.ok(TITAN_SETUP.brutal.pulseDays < TITAN_SETUP.normal.pulseDays);
  assert.deepEqual(TITAN_SETUP.casual.pulseThresholds, [], "the easy chair saves its pulses");
  assert.deepEqual(TITAN_SETUP.normal.pulseThresholds, [50, 80]);

  assert.equal(createTitan("pathogen", "normal", 7).side, "director");
  assert.equal(createTitan("cure", "normal", 7).side, "apex");
});

test("the memory is a rolling window and the dominant tactic is its mean", () => {
  for (const difficulty of ["casual", "normal", "brutal"]) {
    const st = makeState({ difficulty });
    st.regions.a.infected = 10e6;
    st.regions.b.infected = 10e6;
    for (let day = 1; day <= 30; day++) {
      st.day = day;
      observeTitan(st.titan, st, defs);
    }
    assert.equal(st.titan.recent.length, TITAN_SETUP[difficulty].memoryDays);
    assert.equal(st.titan.dominant, "stealth", `${difficulty} sees quiet spread`);
    assert.ok(st.titan.confidence > 0.5);
  }
});

test("an unclear window reports no profile instead of a suspicion", () => {
  const st = makeState();
  observeTitan(st.titan, st, defs);
  assert.equal(st.titan.dominant, null);
  assert.equal(st.titan.confidence, 0);
});

test("the threat radar ranks a reachable, strained neighbour above a quiet island", () => {
  const st = makeState();
  st.regions.b.infected = 20e6;
  st.regions.a.compliance = 40;
  st.regions.a.econStrain = 70;
  st.regions.c.compliance = 90;
  const risk = forecastRisk(st, defs, neighbours, 3);
  assert.equal(risk[0].id, "a");
  const a = risk.find((row) => row.id === "a");
  const c = risk.find((row) => row.id === "c");
  assert.ok(a.risk > c.risk + 30, `${a.risk} vs ${c.risk}`);
  assert.ok(a.risk <= 100, "risk is a percentage");
  st.regions.a.screening = 100;
  const screened = forecastRisk(st, defs, neighbours, 3).find((row) => row.id === "a");
  assert.ok(screened.risk < a.risk - 20, "screening makes the forecast less certain");
});

test("a silent player gets border screening at the countries next in line", () => {
  const st = makeState({ difficulty: "casual" });
  st.regions.b.infected = 20e6;
  st.titan.budget = 10;
  st.titan.lastTrapDay = st.day;
  prime(st.titan, "stealth");
  st.day = 20;
  const first = titanDay(st, defs, neighbours);
  assert.equal(first.kind, "screen");
  assert.ok(first.regions.includes("a"));
  const afterScreen = 10 + TITAN_SETUP.casual.income - TITAN_COST.screen;
  assert.equal(st.titan.budget, afterScreen);

  st.day = 24; // casual's four-day cadence
  st.titan.budget = 10;
  const second = titanDay(st, defs, neighbours);
  assert.equal(second.kind, "screen");
  assert.ok(st.titan.budget < 10, "the second window is paid for from the purse");
});

test("anger gets the media and the economy, alternating", () => {
  const st = makeState({ difficulty: "casual" });
  st.regions.a.unrest = 90;
  st.regions.a.econStrain = 90;
  st.titan.budget = 10;
  st.titan.lastMove = "econ";
  prime(st.titan, "unrest");
  st.day = 20;
  const media = titanDay(st, defs, neighbours);
  assert.equal(media.kind, "media");
  assert.deepEqual(media.regions, ["a"]);

  st.day = 24;
  const econ = titanDay(st, defs, neighbours);
  assert.equal(econ.kind, "econ");
  assert.deepEqual(econ.regions, ["a"]);
});

test("a busy corridor is opened, then closed with a test wave", () => {
  const st = makeState();
  st.regions.a.econStrain = 80;
  st.regions.a.smugglingActive = true;
  st.regions.b.infected = 20e6;
  st.regions.a.infected = 5e6;
  st.titan.budget = 10;
  st.day = 30;
  const open = titanDay(st, defs, neighbours);
  assert.equal(open.kind, "trap-open");
  assert.equal(open.region, "a");
  assert.ok(st.titan.trap);
  assert.equal(st.titan.budget, 10 + TITAN_SETUP.normal.income - TITAN_COST.trap);

  const closes = st.titan.trap.closesOn;
  st.day = closes;
  st.titan.budget = 10;
  const close = titanDay(st, defs, neighbours);
  assert.equal(close.kind, "trap-close");
  assert.equal(close.region, "a");
  assert.equal(st.titan.trap, null);
});

test("casual never sets a trap", () => {
  const st = makeState({ difficulty: "casual" });
  st.regions.a.econStrain = 80;
  st.regions.a.smugglingActive = true;
  st.regions.b.infected = 20e6;
  st.titan.budget = 10;
  prime(st.titan, "stealth");
  st.day = 30;
  const move = titanDay(st, defs, neighbours);
  assert.notEqual(move.kind, "trap-open");
  assert.equal(move.kind, "screen");
});

test("Apex banks its pulse until 50%, then again until 80%", () => {
  const st = makeState({ mode: "cure" });
  st.cure = 49;
  st.titan.pulses = 1;
  st.day = 100;
  assert.equal(titanDay(st, defs, neighbours), null, "nothing fires before the threshold");

  st.cure = 50;
  const first = titanDay(st, defs, neighbours);
  assert.deepEqual(first, { kind: "pulse", threshold: 50 });
  assert.ok(st.titan.spent.includes(50));
  assert.ok(st.titan.pulses < 1);

  st.day = 120;
  st.cure = 80;
  st.titan.pulses = 1;
  const second = titanDay(st, defs, neighbours);
  assert.deepEqual(second, { kind: "pulse", threshold: 80 });
  assert.ok(st.titan.spent.includes(80));
});

test("Apex spends a spare pulse on unrest only after the last threshold", () => {
  const st = makeState({ mode: "cure" });
  st.cure = 40;
  st.titan.spent = [50, 80];
  st.titan.pulses = 1;
  st.regions.a.econStrain = 80;
  st.regions.a.unrest = 70;
  st.regions.b.econStrain = 90;
  st.regions.b.unrest = 65;
  st.day = 40;
  const move = titanDay(st, defs, neighbours);
  assert.equal(move.kind, "spike");
  assert.deepEqual(move.regions, ["b", "a"], "unordered score, id tiebreak");
  assert.ok(st.titan.pulses < 1, "the spare pulse is spent");
});

test("unrest is a spike target without spending a pulse before the thresholds", () => {
  const st = makeState({ mode: "cure" });
  st.cure = 30;
  st.titan.pulses = 0;
  st.regions.c.econStrain = 70;
  st.regions.c.unrest = 61;
  st.day = 40;
  const move = titanDay(st, defs, neighbours);
  assert.equal(move.kind, "spike");
  assert.deepEqual(move.regions, ["c"]);
  assert.equal(st.titan.pulses, 1 / TITAN_SETUP.normal.pulseDays, "banking continues");
});

test("the players' sides read different tactics: lockdown is a cure-chair signal", () => {
  const cure = makeState({ mode: "cure" });
  cure.labs = 6;
  cure.regions.a.bordersClosed = true;
  cure.regions.b.bordersClosed = true;
  const locked = readPlayerTactics(cure, defs);
  assert.ok(locked.lockdown > 0.4);

  const pathogen = makeState();
  pathogen.regions.a.bordersClosed = true;
  pathogen.regions.b.bordersClosed = true;
  assert.equal(readPlayerTactics(pathogen, defs).lockdown, 0);
});

test("a decision moves the Titan's memory, never the map or the cure", () => {
  const a = makeState();
  const b = makeState();
  for (const st of [a, b]) {
    st.regions.b.infected = 20e6;
    st.titan.budget = 10;
    st.day = 30;
  }
  const map = JSON.stringify(a.regions);
  const cure = a.cure;
  const first = titanDay(a, defs, neighbours);
  const second = titanDay(b, defs, neighbours);
  assert.deepEqual(first, second, "the same state gives the same order");
  assert.deepEqual(a.titan, b.titan, "and the same memory");
  assert.equal(JSON.stringify(a.regions), map, "no case moved");
  assert.equal(a.cure, cure, "the cure did not move");
});
