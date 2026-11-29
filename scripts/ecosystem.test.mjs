import test from "node:test";
import assert from "node:assert/strict";
import {
  SOCIAL_DEFAULTS,
  advanceMeters,
  clampMeter,
  ensureMeters,
  nextMeters,
} from "../src/game/ecosystem.ts";

/**
 * The four meters are a shadow layer: these tests pin the arithmetic they are allowed to do. Every
 * target is written against the rest values, so a quiet country settles at 10/10/10/80 instead of at
 * whatever its own penalties happen to add up to.
 */

const POP = 100e6;

/** One country's reading, quiet unless the test says otherwise. */
function reading(id, overrides = {}) {
  return {
    id,
    pop: POP,
    infected: 0,
    dead: 0,
    newInfections: 0,
    newDeaths: 0,
    alert: 0,
    bordersClosed: false,
    measures: false,
    mediaPressure: 0,
    neighbours: [],
    ...overrides,
  };
}

/** The same reading with the neighbours folded in, as `advanceMeters` hands it to `nextMeters`. */
function signal(overrides = {}) {
  const { neighbours: _ignored, ...rest } = reading("usa", overrides);
  return { ...rest, neighbourFear: 0, neighbourOutbreak: 0, ...overrides };
}

const ids = { usa: "usa", can: "can" };

test("a state without the meters gets the calm defaults, and broken values cannot leak", () => {
  assert.deepEqual(ensureMeters(undefined), SOCIAL_DEFAULTS);
  assert.deepEqual(ensureMeters({}), SOCIAL_DEFAULTS);
  assert.deepEqual(ensureMeters({ fear: Number.NaN, compliance: 140 }), {
    fear: 0,
    econStrain: 10,
    unrest: 10,
    compliance: 100,
  });
});

test("every meter is clamped to 0–100, including the ends of the number line", () => {
  assert.equal(clampMeter(-40), 0);
  assert.equal(clampMeter(140), 100);
  assert.equal(clampMeter(Number.POSITIVE_INFINITY), 100);
  assert.equal(clampMeter(Number.NEGATIVE_INFINITY), 0);
  assert.equal(clampMeter(Number.NaN), 0);
  assert.equal(clampMeter(42.5), 42.5);
});

test("a quiet country rests at its starting values, whatever it started from", () => {
  let meters = { fear: 70, econStrain: 80, unrest: 20, compliance: 40 };
  for (let day = 0; day < 200; day++) meters = nextMeters(meters, signal());
  assert.ok(Math.abs(meters.fear - 10) < 0.01, `fear settled at ${meters.fear}`);
  assert.ok(Math.abs(meters.econStrain - 10) < 0.01, `econStrain settled at ${meters.econStrain}`);
  assert.ok(Math.abs(meters.unrest - 10) < 0.01, `unrest settled at ${meters.unrest}`);
  assert.ok(Math.abs(meters.compliance - 80) < 0.01, `compliance settled at ${meters.compliance}`);
  assert.ok(meters.fear >= SOCIAL_DEFAULTS.fear, "a quiet country never goes below calm");
});

test("fear rises with bodies and cases in its own region", () => {
  const quiet = nextMeters(SOCIAL_DEFAULTS, signal());
  const sick = nextMeters(
    SOCIAL_DEFAULTS,
    signal({ infected: POP * 0.05, newInfections: POP * 0.01, newDeaths: POP * 0.001, alert: 50 }),
  );
  assert.equal(quiet.fear, 10);
  assert.ok(sick.fear > 20, `fear should climb, read ${sick.fear}`);
});

test("fear climbs faster than it fades", () => {
  const crisis = signal({
    infected: POP * 0.2,
    dead: POP * 0.02,
    newInfections: POP * 0.02,
    newDeaths: POP * 0.003,
    alert: 80,
  });
  const up = nextMeters({ ...SOCIAL_DEFAULTS, fear: 50 }, crisis).fear - 50;
  const down = nextMeters({ ...SOCIAL_DEFAULTS, fear: 50 }, signal()).fear - 50;
  assert.ok(up > 0, "bodies push fear up");
  assert.ok(down < 0, "quiet pulls fear back to calm");
  assert.ok(up > Math.abs(down) * 2, `rise ${up} should clearly outrun fall ${down}`);
});

test("sealed borders strain the economy, and an open economy recovers toward calm", () => {
  const closed = nextMeters(SOCIAL_DEFAULTS, signal({ bordersClosed: true, measures: true })).econStrain;
  assert.ok(closed > 15, `a sealed border should cost, read ${closed}`);
  let meters = { ...SOCIAL_DEFAULTS, econStrain: 90 };
  for (let day = 0; day < 120; day++) meters = nextMeters(meters, signal());
  assert.ok(meters.econStrain < 12, `the economy should heal, read ${meters.econStrain}`);
  assert.ok(meters.econStrain >= 10, "and never below its calm value");
});

test("a sick workforce strains the economy even with open borders", () => {
  const open = nextMeters(SOCIAL_DEFAULTS, signal()).econStrain;
  const sick = nextMeters(SOCIAL_DEFAULTS, signal({ infected: POP * 0.2 })).econStrain;
  assert.equal(open, 10);
  assert.ok(sick > open, "a fifth of the country ill is not a normal economy");
});

test("unrest rises with economic pain and disinformation, and fear keeps it indoors", () => {
  const base = signal({ infected: POP * 0.1, bordersClosed: true, measures: true, mediaPressure: 0.8 });
  const high = nextMeters({ ...SOCIAL_DEFAULTS, econStrain: 70, unrest: 10 }, base);
  const scared = nextMeters({ ...SOCIAL_DEFAULTS, econStrain: 70, unrest: 10, fear: 95 }, base);
  assert.ok(high.unrest > 15, `unrest should climb, read ${high.unrest}`);
  assert.ok(
    scared.unrest < high.unrest,
    `fear ${scared.unrest} should damp unrest below ${high.unrest}`,
  );
  const calmMedia = nextMeters({ ...SOCIAL_DEFAULTS, econStrain: 70, unrest: 10 }, { ...base, mediaPressure: 0 });
  assert.ok(calmMedia.unrest < high.unrest, "disinformation is part of what fills the street");
});

test("unrest fades slowly once the pressure is gone", () => {
  let meters = { ...SOCIAL_DEFAULTS, unrest: 80 };
  const first = nextMeters(meters, signal());
  assert.ok(first.unrest < 80 && first.unrest > 70, `one quiet day should only take the edge off, read ${first.unrest}`);
  for (let day = 0; day < 200; day++) meters = nextMeters(meters, signal());
  assert.ok(Math.abs(meters.unrest - 10) < 0.01, `unrest should settle, read ${meters.unrest}`);
});

test("long measures and unrest spend compliance; a quiet country earns it back", () => {
  let strained = { ...SOCIAL_DEFAULTS, unrest: 70 };
  for (let day = 0; day < 10; day++) {
    strained = nextMeters(strained, signal({ unrest: 70, measures: true, alert: 60 }));
  }
  assert.ok(strained.compliance < 70, `compliance should fall, read ${strained.compliance}`);

  let recovering = { ...SOCIAL_DEFAULTS, compliance: 40 };
  for (let day = 0; day < 60; day++) recovering = nextMeters(recovering, signal());
  assert.ok(recovering.compliance > 70, `compliance should recover, read ${recovering.compliance}`);
  assert.ok(recovering.compliance <= 80, "and stop at the calm value rather than overshoot");
});

test("fear and outbreaks cross the border through the neighbours", () => {
  const alone = advanceMeters({}, [reading(ids.usa), reading(ids.can)]);
  const nextDoor = advanceMeters(
    {},
    [
      reading(ids.usa, { neighbours: [ids.can] }),
      reading(ids.can, { neighbours: [ids.usa], newInfections: POP * 0.01, newDeaths: POP * 0.002 }),
    ],
  );
  assert.ok(nextDoor[ids.usa].fear > alone[ids.usa].fear, "a burning neighbour is frightening");
  assert.ok(
    nextDoor[ids.can].fear > alone[ids.can].fear,
    "the sick country reads its own numbers:" + ` ${nextDoor[ids.can].fear} vs ${alone[ids.can].fear}`,
  );

  const scaredNeighbour = advanceMeters(
    { [ids.can]: { ...SOCIAL_DEFAULTS, fear: 90 } },
    [reading(ids.usa, { neighbours: [ids.can] }), reading(ids.can, { neighbours: [ids.usa] })],
  );
  assert.ok(
    scaredNeighbour[ids.usa].fear > alone[ids.usa].fear,
    "a frightened neighbour raises fear here even with no local cases",
  );
});

test("the order the regions are measured in cannot change the result", () => {
  const current = { [ids.usa]: { ...SOCIAL_DEFAULTS, fear: 30 }, [ids.can]: { ...SOCIAL_DEFAULTS, fear: 60 } };
  const a = reading(ids.usa, { neighbours: [ids.can], newInfections: 1000 });
  const b = reading(ids.can, { neighbours: [ids.usa], newDeaths: 2000, bordersClosed: true });
  assert.deepEqual(advanceMeters(current, [a, b]), advanceMeters(current, [b, a]));
});

test("measuring a day never mutates the state it reads", () => {
  const current = { [ids.usa]: { ...SOCIAL_DEFAULTS, fear: 55 } };
  const frozen = JSON.parse(JSON.stringify(current));
  advanceMeters(current, [reading(ids.usa, { newDeaths: 1e5, bordersClosed: true })]);
  assert.deepEqual(current, frozen);
});

test("absurd readings still land on the 0–100 scale", () => {
  const wild = nextMeters(
    { fear: 100, econStrain: 100, unrest: 100, compliance: 0 },
    signal({
      infected: POP * 50,
      dead: POP,
      newInfections: POP * 10,
      newDeaths: POP * 5,
      alert: 500,
      bordersClosed: true,
      measures: true,
      mediaPressure: 9,
      neighbourFear: 400,
      neighbourOutbreak: 3,
    }),
  );
  for (const [name, value] of Object.entries(wild)) {
    assert.ok(Number.isFinite(value), `${name} should be finite, read ${value}`);
    assert.ok(value >= 0 && value <= 100, `${name} should be clamped, read ${value}`);
  }
  assert.deepEqual(nextMeters(undefined, signal()), SOCIAL_DEFAULTS);
});
