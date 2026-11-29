import test from "node:test";
import assert from "node:assert/strict";

import {
  EMPTY_UNIQUE,
  advanceUnique,
  ensureUnique,
  uniqueBlocked,
  uniqueBloomFor,
  uniqueCareScale,
  uniqueComplianceFor,
  uniqueFor,
  uniqueReservoirBoost,
  uniqueResistance,
  uniqueTravelScale,
  useUnique,
} from "../src/game/unique.ts";

/**
 * The unique systems are rules, not stats: each pathogen has one power, and the passive rules that
 * follow are inert until that power has been fired. These tests hold both halves down without a game:
 * what the power does the moment it fires, and what the run reads afterwards.
 */

function makeState(overrides = {}) {
  return {
    phase: "playing",
    pathogen: "virus",
    day: 40,
    seed: 7,
    dna: 60,
    cure: 30,
    attention: 0.1,
    detectedDay: 10,
    purchased: {},
    regions: {
      a: { infected: 100, dead: 0, immune: 0, dormantReservoir: 0, compliance: 80 },
      b: { infected: 0, dead: 0, immune: 0, dormantReservoir: 0, compliance: 80 },
      c: { infected: 0, dead: 0, immune: 0, dormantReservoir: 0, compliance: 80 },
      d: { infected: 0, dead: 0, immune: 0, dormantReservoir: 0, compliance: 80 },
      e: { infected: 5, dead: 0, immune: 0, dormantReservoir: 0, compliance: 80 },
    },
    unique: { ...EMPTY_UNIQUE },
    ...overrides,
  };
}

test("each pathogen gets its own tab and power, and an unknown one falls back safely", () => {
  assert.equal(uniqueFor("virus").tab, "MUTATION");
  assert.equal(uniqueFor("bacteria").tab, "RESISTANCE");
  assert.equal(uniqueFor("fungus").tab, "SPORES");
  assert.equal(uniqueFor("prion").id, "biofilm", "an unknown pathogen still gets a working power");
  for (const id of ["virus", "bacteria", "fungus"]) {
    assert.ok(uniqueFor(id).oneLiner.length > 0 && uniqueFor(id).oneLiner.length < 110);
    assert.ok(uniqueFor(id).cost > 0 && uniqueFor(id).cooldown > 0);
  }
});

test("a run from before the system existed gains a quiet state", () => {
  const st = makeState();
  delete st.unique;
  const u = ensureUnique(st);
  assert.deepEqual(u, EMPTY_UNIQUE);
  assert.equal(uniqueResistance(st), 0, "nothing is active yet");
});

test("the power cannot be fired without DNA, during its cooldown, or after the run", () => {
  const poor = makeState({ dna: 3 });
  assert.match(uniqueBlocked(poor), /NEED 15 MORE DNA/);
  const over = makeState({ phase: "won" });
  assert.match(uniqueBlocked(over), /run is over/);
  const cooling = makeState({ unique: { active: true, level: 10, lastUse: 38, uses: 1 } });
  assert.match(uniqueBlocked(cooling), /READY IN 4D/);
});

test("antigen drift pushes the cure back and puts the world on notice", () => {
  const st = makeState({ pathogen: "virus" });
  const before = st.cure;
  const result = useUnique(st);
  assert.equal(result.ok, true);
  assert.ok(st.cure < before, "the programme should lose ground");
  assert.equal(st.dna, 60 - uniqueFor("virus").cost);
  assert.equal(st.unique.active, true);
  assert.equal(st.unique.uses, 1);
  assert.ok(st.attention > 0.1, "a drift is visible");
  assert.match(result.headline, /Antigen drift/);
});

test("biofilm thickens every dormant reservoir and never past 100", () => {
  const st = makeState({ pathogen: "bacteria" });
  st.regions.a.dormantReservoir = 20;
  st.regions.b.dormantReservoir = 95;
  const result = useUnique(st);
  assert.equal(result.ok, true);
  assert.equal(st.regions.a.dormantReservoir, 38);
  assert.equal(st.regions.b.dormantReservoir, 100);
  assert.equal(st.regions.c.dormantReservoir, 0, "a country without a reservoir is not given one");
  assert.ok(st.unique.level > 0);
  assert.match(result.headline, /Biofilm/);
});

test("a spore burst aims for sealed borders before open clean countries", () => {
  const st = makeState({ pathogen: "fungus" });
  st.regions.b.bordersClosed = true;
  const result = useUnique(st);
  assert.equal(result.ok, true);
  assert.equal(st.regions.b.infected, 40, "the sealed country is the one the cloud reaches");
  assert.equal(st.regions.c.infected, 0);
  assert.equal(st.regions.d.infected, 0);
  assert.match(result.headline, /past the closures/);
});

test("a spore burst seeds one to three clean countries, and never the same run twice differently", () => {
  const a = makeState({ pathogen: "fungus" });
  const b = makeState({ pathogen: "fungus" });
  const ra = useUnique(a);
  const rb = useUnique(b);
  assert.equal(ra.ok, true);
  const seeded = Object.entries(a.regions).filter(([, r]) => r.infected === 40).map(([id]) => id);
  assert.ok(seeded.length >= 1 && seeded.length <= 3, `seeded ${seeded.length}`);
  const seededAgain = Object.entries(b.regions).filter(([, r]) => r.infected === 40).map(([id]) => id);
  assert.deepEqual(seeded, seededAgain, "the same seed and day land on the same map");
  assert.equal(a.regions.a.infected, 100, "a country with cases is not a fresh target");
  assert.match(ra.headline, /spore cloud/i);
});

test("spores spend DNA and go on cooldown, then can fire again", () => {
  const st = makeState({ pathogen: "fungus", dna: 100 });
  useUnique(st);
  assert.equal(st.dna, 100 - uniqueFor("fungus").cost);
  assert.match(uniqueBlocked(st), /READY IN/);
  st.day += uniqueFor("fungus").cooldown;
  assert.equal(uniqueBlocked(st), null);
  useUnique(st);
  assert.equal(st.unique.uses, 2);
});

test("the drift keeps building and spends its pressure at the peak", () => {
  const st = makeState({ pathogen: "virus" });
  useUnique(st);
  st.day += 40;
  const cureBefore = st.cure;
  st.unique.level = 99;
  const result = advanceUnique(st);
  assert.ok(st.unique.level < 99, "the peak spends the pressure");
  assert.equal(result.mutated, false, "with no eligible trait the peak can only cost the programme");
  assert.ok(st.cure < cureBefore, "the peak costs the programme points");
});

test("a wider outbreak builds drift pressure faster", () => {
  const narrow = makeState({ pathogen: "virus" });
  narrow.unique.active = true;
  narrow.regions.e.infected = 0;
  const wide = makeState({ pathogen: "virus" });
  wide.unique.active = true;
  for (const id of ["b", "c", "d", "e"]) wide.regions[id].infected = 10;
  advanceUnique(narrow);
  advanceUnique(wide);
  assert.ok(wide.unique.level > narrow.unique.level, `wide ${wide.unique.level} vs narrow ${narrow.unique.level}`);
});

test("both drift outcomes exist: free symptoms and cure setbacks", () => {
  const st = makeState({ pathogen: "virus" });
  useUnique(st);
  const candidates = ["s_coughing", "s_fever", "s_rash", "s_nausea", "s_insomnia", "s_anaemia"];
  // The tick owns the tree, so the test hands the drift the same kind of pool `stepDay` does.
  const pool = () =>
    candidates
      .filter((id) => !st.purchased[id])
      .map((id) => ({ id, name: id.replace("s_", "") }));
  let sawTrait = false;
  let sawSetback = false;
  for (let day = 41; day < 160 && !(sawTrait && sawSetback); day++) {
    st.day = day;
    st.unique.level = 99;
    st.cure = 40;
    const owned = Object.keys(st.purchased).length;
    const cureBefore = st.cure;
    const result = advanceUnique(st, pool);
    if (result.mutated) {
      sawTrait = true;
      assert.ok(Object.keys(st.purchased).length > owned, "a free symptom is written to the genome");
      assert.equal(st.cure, cureBefore, "the mutation outcome does not also take cure points");
    } else if (st.cure < cureBefore) {
      sawSetback = true;
    }
  }
  assert.ok(sawTrait, "some peaks free a symptom");
  assert.ok(sawSetback, "other peaks take points off the cure");
});

test("a drift raises fear where the outbreak is, not in untouched countries", () => {
  const st = makeState({ pathogen: "virus" });
  st.regions.a.fear = 20;
  st.regions.b.fear = 20;
  useUnique(st);
  assert.ok(st.regions.a.fear > 20, "a country with cases notices the new surface");
  assert.equal(st.regions.b.fear, 20, "a clean country has nothing to notice");
});

test("resistance builds with the medicine in the field, not with time alone", () => {
  const quiet = makeState({ pathogen: "bacteria", cure: 0 });
  quiet.unique.active = true;
  advanceUnique(quiet);
  const withCure = makeState({ pathogen: "bacteria", cure: 80 });
  withCure.unique.active = true;
  advanceUnique(withCure);
  assert.ok(withCure.unique.level > quiet.unique.level);
});

test("resistance grows faster the longer the world has been treating", () => {
  const early = makeState({ pathogen: "bacteria", detectedDay: 35, day: 40, cure: 50 });
  early.unique.active = true;
  const late = makeState({ pathogen: "bacteria", detectedDay: 5, day: 40, cure: 50 });
  late.unique.active = true;
  advanceUnique(early);
  advanceUnique(late);
  assert.ok(late.unique.level > early.unique.level);
});

test("no detected cure means no resistance: there is nothing to select against", () => {
  const st = makeState({ pathogen: "bacteria", detectedDay: null, cure: 0 });
  st.unique.active = true;
  advanceUnique(st);
  assert.equal(st.unique.level, 0);
});

test("biofilm reservoirs are strongest where compliance has collapsed", () => {
  const st = makeState({ pathogen: "bacteria" });
  assert.equal(uniqueReservoirBoost(st, 10), 1, "dormant bacteria get no boost before firing");
  st.unique.active = true;
  const orderly = uniqueReservoirBoost(st, 90);
  const disorderly = uniqueReservoirBoost(st, 10);
  assert.ok(disorderly > orderly && orderly > 1, `${disorderly} vs ${orderly}`);
  assert.ok(disorderly <= 2, "the boost is bounded");
});

test("biofilm makes a country pass the reservoir test on lower compliance", () => {
  const st = makeState({ pathogen: "bacteria" });
  assert.equal(uniqueComplianceFor(st, 60), 60, "inert before the power is fired");
  st.unique.active = true;
  assert.equal(uniqueComplianceFor(st, 60), 52);
  assert.equal(uniqueComplianceFor(st, 4), 0, "the bias never makes compliance negative");
});

test("nothing advances while the power is dormant", () => {
  const st = makeState({ pathogen: "virus" });
  const before = JSON.stringify(st.unique);
  advanceUnique(st);
  assert.equal(JSON.stringify(st.unique), before);
});

test("every passive rule is neutral until the power is on, then bends the run", () => {
  const off = makeState({ pathogen: "bacteria" });
  assert.equal(uniqueResistance(off), 0);
  assert.equal(uniqueCareScale(off), 1);
  assert.equal(uniqueReservoirBoost(off), 1);
  assert.equal(uniqueTravelScale(off, true), 1);
  assert.equal(uniqueBloomFor(off, { dormantReservoir: 90, compliance: 10 }), 1);

  const on = makeState({ pathogen: "bacteria" });
  on.unique.active = true;
  on.unique.level = 100;
  assert.ok(uniqueResistance(on) > 0.2, "a full biofilm absorbs a quarter of the cure");
  assert.ok(uniqueCareScale(on) < 0.5, "and lets reservoirs burn much slower");
  assert.ok(uniqueReservoirBoost(on) > 1, "and leaves stronger ones behind");
});

test("a fungus with a hidden reservoir or a disobedient population blooms locally", () => {
  const st = makeState({ pathogen: "fungus" });
  st.unique.active = true;
  const calm = uniqueBloomFor(st, { dormantReservoir: 0, compliance: 80 });
  const reservoir = uniqueBloomFor(st, { dormantReservoir: 90, compliance: 80 });
  const angry = uniqueBloomFor(st, { dormantReservoir: 0, compliance: 20 });
  assert.equal(calm, 1);
  assert.ok(reservoir > 1.2);
  assert.ok(angry > 1.1);
  assert.ok(uniqueBloomFor(st, { dormantReservoir: 100, compliance: 0 }) <= 1.5, "the bloom is capped");
  assert.ok(uniqueTravelScale(st, false) < 1, "spores cross open water badly");
  assert.ok(uniqueTravelScale(st, true) < uniqueTravelScale(st, false), "and a closed border stops them more");
});

test("the three powers do not leak into each other's runs", () => {
  const fungus = makeState({ pathogen: "fungus" });
  fungus.unique.active = true;
  fungus.unique.level = 100;
  assert.equal(uniqueResistance(fungus), 0);
  assert.equal(uniqueCareScale(fungus), 1);
  assert.equal(uniqueReservoirBoost(fungus), 1);

  const virus = makeState({ pathogen: "virus" });
  virus.unique.active = true;
  virus.unique.level = 100;
  assert.equal(uniqueBloomFor(virus, { dormantReservoir: 90, compliance: 10 }), 1);
  assert.equal(uniqueTravelScale(virus, true), 1);
});
