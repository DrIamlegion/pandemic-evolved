import test from "node:test";
import assert from "node:assert/strict";

import {
  EMPTY_EVENTS,
  SOCIAL_DEFAULTS,
  SOCIAL_MECHANICS,
  leavesReservoir,
  nextMeters,
  reservoirCare,
  reservoirStep,
  riotStep,
  smugglingActive,
} from "../src/game/ecosystem.ts";

/**
 * The three mechanics are pure rules, so they are tested without a game: each one takes the state it
 * is given and answers whether the world is in that mode today. The integration tests
 * (`social-mechanics-shadow.test.mjs`) check that the tick calls them on the real state.
 */

const closed = (econStrain, unrest = 10) => ({ bordersClosed: true, econStrain, unrest });

test("a smuggling line needs a closed border", () => {
  assert.equal(smugglingActive(false, { bordersClosed: false, econStrain: 90, unrest: 90 }), false);
  assert.equal(smugglingActive(true, { bordersClosed: false, econStrain: 90, unrest: 90 }), false);
});

test("a smuggling line opens on a strained economy or on rage", () => {
  assert.equal(smugglingActive(false, closed(66)), true);
  assert.equal(smugglingActive(false, closed(64)), false);
  assert.equal(smugglingActive(false, closed(10, 71)), true);
  assert.equal(smugglingActive(false, closed(10, 69)), false);
});

test("a running line survives a small recovery and closes when the pressure is really gone", () => {
  // Hysteresis: the numbers the line opens on are not the numbers it closes on.
  assert.equal(smugglingActive(true, closed(58)), true);
  assert.equal(smugglingActive(true, closed(56)), true);
  assert.equal(smugglingActive(true, closed(54)), false);
  assert.equal(smugglingActive(true, closed(10, 61)), true);
  assert.equal(smugglingActive(true, closed(10, 59)), false);
});

test("a riot needs rage without the goodwill to follow rules", () => {
  const start = (unrest, compliance) =>
    riotStep(false, 0, { unrest, compliance }).active;
  assert.equal(start(76, 34), true);
  assert.equal(start(74, 34), false, "unrest below the line is not a riot");
  assert.equal(start(80, 40), false, "compliance above the line is still a country that obeys");
});

test("a riot ends when the streets calm down", () => {
  assert.deepEqual(riotStep(true, 5, { unrest: 80, compliance: 20 }), { active: true, days: 6 });
  assert.deepEqual(riotStep(true, 5, { unrest: 60, compliance: 20 }), { active: false, days: 6 });
  assert.equal(riotStep(true, 5, { unrest: 59, compliance: 90 }).active, false);
});

test("a riot cannot hold one region for more than 35 consecutive days", () => {
  let active = false;
  let days = 0;
  let streak = 0;
  let longest = 0;
  for (let day = 0; day < 90; day++) {
    const next = riotStep(active, days, { unrest: 95, compliance: 10 });
    active = next.active;
    days = next.days;
    if (active) {
      streak += 1;
      longest = Math.max(longest, streak);
    } else {
      streak = 0;
    }
    assert.ok(days <= SOCIAL_MECHANICS.riot.maxDays, "the counter is capped, not just the streak");
  }
  assert.equal(longest, SOCIAL_MECHANICS.riot.maxDays);
  assert.ok(longest <= 35, "the health check's limit is the mechanic's own");
});

test("a riot cannot restart during its cooldown", () => {
  // A region that has just burned out needs the same number of quiet days before it can light again.
  assert.deepEqual(riotStep(false, 20, { unrest: 95, compliance: 5 }), { active: false, days: 19 });
  assert.deepEqual(riotStep(false, 1, { unrest: 95, compliance: 5 }), { active: false, days: 0 });
  assert.deepEqual(riotStep(false, 0, { unrest: 95, compliance: 5 }), { active: true, days: 1 });
});

test("active care burns a reservoir down, and it cannot go negative", () => {
  const slow = reservoirStep({ value: 40, age: 1, compliance: 90, care: 0 });
  const fast = reservoirStep({ value: 40, age: 1, compliance: 90, care: reservoirCare(100, 100, true) });
  assert.ok(fast.value < slow.value, "a funded world should find and clear it faster");
  assert.equal(slow.ignite, false);
  assert.equal(reservoirStep({ value: 0.2, age: 1, compliance: 10, care: 0 }).value, 0);
});

test("a reservoir only surfaces after three quiet weeks, and only when the country looks away", () => {
  const base = { value: 40, age: 21, compliance: 50, care: 0 };
  assert.equal(reservoirStep(base).ignite, true);
  assert.equal(reservoirStep({ ...base, age: 20 }).ignite, false, "it needs the weeks first");
  assert.equal(reservoirStep({ ...base, compliance: 60 }).ignite, false, "compliance at the line is still watching");
  assert.equal(reservoirStep({ ...base, value: 10 }).ignite, false, "too little left to surface");
  assert.ok(reservoirStep(base).value < base.value, "surfacing spends part of what is left");
});

test("a quiet country only leaves a reservoir when nobody is testing", () => {
  const base = {
    infected: 0,
    pop: 1_000_000,
    newInfections: 0,
    fear: 10,
    compliance: 80,
    toughness: 45,
    day: 40,
  };
  assert.equal(leavesReservoir(base), true);
  assert.equal(leavesReservoir({ ...base, fear: 60 }), false, "a frightened country is still looking");
  assert.equal(leavesReservoir({ ...base, compliance: 40 }), true, "a country that stopped obeying stopped testing");
  assert.equal(leavesReservoir({ ...base, newInfections: 3 }), false, "cases are still being found");
  assert.equal(leavesReservoir({ ...base, infected: 50 }), false, "that is not a quiet country");
  assert.equal(leavesReservoir({ ...base, toughness: 0 }), false, "a virus does not wait in the ground");
  assert.equal(leavesReservoir({ ...base, day: 3 }), false, "the outbreak has to have been somewhere first");
});

test("a line eases the economy and a riot spends compliance", () => {
  const signal = {
    id: "x",
    pop: 1_000_000,
    infected: 2_000,
    dead: 10,
    newInfections: 50,
    newDeaths: 1,
    alert: 60,
    bordersClosed: true,
    measures: true,
    mediaPressure: 0.5,
    neighbourFear: 0,
    neighbourOutbreak: 0,
  };
  const calm = nextMeters(SOCIAL_DEFAULTS, { ...signal, smuggling: false, riot: false });
  const line = nextMeters(SOCIAL_DEFAULTS, { ...signal, smuggling: true, riot: false });
  const riot = nextMeters(SOCIAL_DEFAULTS, { ...signal, smuggling: false, riot: true });
  assert.ok(line.econStrain < calm.econStrain, "off-the-books trade should soften the closure");
  assert.ok(riot.unrest > calm.unrest, "a riot should feed on itself");
  assert.ok(riot.compliance < calm.compliance, "a riot should spend the goodwill");
  assert.ok(calm.econStrain >= 10 && calm.unrest >= 10 && calm.compliance <= 100);
});

test("the event tally starts empty", () => {
  assert.deepEqual(EMPTY_EVENTS, { smuggling: 0, reservoirs: 0, riots: 0, smugglingOn: false });
});
