import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

import {
  borderStatusFor,
  clipsForShot,
  dormantVisible,
  newsEventClip,
  regionClipFor,
  regionClipNames,
  regionFieldFor,
  regionShotFor,
} from "../src/components/regionReport.ts";

/**
 * The Region tab's field report is pure state → shot → one line, and the news desk cuts from the same
 * shot table. These tests hold the rules the panel depends on: the loudest state wins, the sentence
 * matches the window, and every clip it can ask for is a file that exists.
 */

const REGION = { pop: 1_000_000 };

function state(overrides = {}) {
  return {
    riotActive: false,
    smugglingActive: false,
    dormantReservoir: 0,
    infected: 1000,
    bordersClosed: false,
    fear: 20,
    compliance: 80,
    econStrain: 10,
    unrest: 10,
    immune: 0,
    dead: 0,
    alert: 0,
    ...overrides,
  };
}

test("a riot outranks every other state", () => {
  const rs = state({ riotActive: true, smugglingActive: true, dormantReservoir: 80, infected: 0, bordersClosed: true });
  assert.equal(regionShotFor(rs, REGION), "riot");
  assert.match(regionFieldFor(rs, REGION), /Riots/);
});

test("a sealed border outranks the line behind it, and only an open one shows the docks", () => {
  // Nearly every sealed country runs some kind of line late in a run; if that won the shot, the
  // panel showed the same smuggler's dock in all of them. The closure is the picture, the line is
  // already a pill.
  const sealed = state({ smugglingActive: true, dormantReservoir: 90, infected: 0, bordersClosed: true });
  assert.equal(regionShotFor(sealed, REGION), "airport");
  const open = state({ smugglingActive: true, infected: 0 });
  assert.equal(regionShotFor(open, REGION), "smuggling");
  assert.match(regionFieldFor(open, REGION), /docks/);
});

test("a reservoir only shows where the country reports no cases", () => {
  assert.equal(dormantVisible({ dormantReservoir: 21, infected: 0 }), true);
  assert.equal(dormantVisible({ dormantReservoir: 20, infected: 0 }), false);
  assert.equal(dormantVisible({ dormantReservoir: 90, infected: 1 }), false);
  assert.equal(regionShotFor(state({ dormantReservoir: 60, infected: 0 }), REGION), "reservoir");
  assert.equal(regionShotFor(state({ dormantReservoir: 60, infected: 4 }), REGION), "standard");
});

test("a sealed border is the terminal, and a strained one is the closure itself", () => {
  assert.equal(regionShotFor(state({ bordersClosed: true }), REGION), "airport");
  assert.equal(regionShotFor(state({ bordersClosed: true, econStrain: 56 }), REGION), "closure");
  assert.equal(regionShotFor(state({ bordersClosed: true, econStrain: 55 }), REGION), "airport");
  assert.match(regionFieldFor(state({ bordersClosed: true, econStrain: 70 }), REGION), /economy/i);
});

test("fear with obedience is the locked-down street, and fear alone is not", () => {
  assert.equal(regionShotFor(state({ fear: 61, compliance: 70 }), REGION), "lockdown");
  assert.equal(regionShotFor(state({ fear: 61, compliance: 60 }), REGION), "standard");
  assert.equal(regionShotFor(state({ fear: 60, compliance: 90 }), REGION), "standard");
});

test("a high infection with the wards at their limit outranks a protest", () => {
  const hospital = state({ infected: 100_000, alert: 70, unrest: 60 });
  assert.equal(regionShotFor(hospital, REGION), "hospital");
  assert.match(regionFieldFor(hospital, REGION), /intensive care/i);
  assert.equal(regionShotFor(state({ infected: 30_000, unrest: 60 }), REGION), "triage");
  assert.equal(regionShotFor(state({ infected: 100_000, alert: 20 }), REGION), "triage");
});

test("rising unrest is the protest before it is a riot", () => {
  assert.equal(regionShotFor(state({ unrest: 56 }), REGION), "unrest");
  assert.equal(regionShotFor(state({ unrest: 55 }), REGION), "standard");
  assert.match(regionFieldFor(state({ unrest: 60 }), REGION), /restless/);
});

test("a programme under way reaches the quiet country", () => {
  assert.equal(regionShotFor(state({ infected: 0 }), REGION, 30), "cure");
  assert.match(regionFieldFor(state({ infected: 0 }), REGION, 30), /rollout/i);
  assert.equal(regionShotFor(state({ infected: 0 }), REGION, 19), "standard");
});

test("a funded programme puts a lab in a country that can staff one", () => {
  const quiet = state({ infected: 0 });
  const labCountry = { ...REGION, wealth: 0.9 };
  assert.equal(regionShotFor(quiet, labCountry, 20, 70), "research");
  // Not enough cure, or a programme with no capacity to spend: the bench is not the story.
  assert.equal(regionShotFor(quiet, labCountry, 10, 70), "standard");
  assert.equal(regionShotFor(quiet, labCountry, 20, 30), "cure");
  // A country without the science base is not where the vaccine is made.
  assert.equal(regionShotFor(quiet, { ...REGION, wealth: 0.3 }, 16, 70), "standard");
  assert.match(regionFieldFor(quiet, labCountry, 20, 70), /lab/i);
  const clip = regionClipFor(quiet, { ...REGION, id: "usa", wealth: 0.9 }, 20, 70);
  assert.equal(clip.shot, "research");
  assert.ok(clipsForShot("research").some((name) => clip.src === `/news/${name}.mp4`));
});

test("a country past the collapse threshold reads as crisis, not as wards", () => {
  const rs = state({ infected: 40_000, dead: 400_000 });
  assert.equal(regionShotFor(rs, REGION), "crisis");
  assert.match(regionFieldFor(rs, REGION), /collapsed/);
});

test("a country that is mostly through it reads as recovery, not as a rollout", () => {
  const rs = state({ infected: 1_000, immune: 600_000, dead: 10_000 });
  assert.equal(regionShotFor(rs, REGION), "recovery");
  assert.equal(regionShotFor(rs, REGION, 80), "recovery");
  assert.match(regionFieldFor(rs, REGION), /calm/i);
});

test("an ordinary country gets the quiet briefing, not a warning", () => {
  assert.equal(regionShotFor(state(), REGION), "standard");
  assert.match(regionFieldFor(state(), REGION), /quiet/i);
});

test("the field line is one short sentence in every state", () => {
  const states = [
    state({ riotActive: true }),
    state({ smugglingActive: true }),
    state({ dormantReservoir: 60, infected: 0 }),
    state({ bordersClosed: true, econStrain: 70 }),
    state({ bordersClosed: true }),
    state({ fear: 80, compliance: 80 }),
    state({ infected: 200_000, alert: 80 }),
    state({ infected: 40_000 }),
    state({ unrest: 60 }),
    state({ compliance: 30 }),
    state({ econStrain: 70 }),
    state({ immune: 900_000, infected: 100, dead: 100_000 }),
    state({ infected: 0 }),
    state(),
  ];
  for (const rs of states) {
    const line = regionFieldFor(rs, REGION, 40);
    assert.ok(line.length > 0 && line.length <= 80, `line is ${line.length} chars: ${line}`);
    assert.equal(line.includes("\n"), false);
    // One sentence: a full stop only at the very end.
    assert.equal(line.slice(0, -1).includes("."), false, `more than one sentence: ${line}`);
  }
});

test("all fifteen clips are reachable, and each one exists on disk", () => {
  const names = regionClipNames();
  assert.equal(names.length, 15, "the panel should use every clip in public/news");
  const files = readdirSync(resolve("public/news"))
    .filter((f) => f.endsWith(".mp4"))
    .map((f) => f.replace(".mp4", ""))
    .sort();
  assert.deepEqual([...names].sort(), files, "the shot table and public/news are the same set");
  for (const name of names) {
    assert.ok(existsSync(resolve("public/news", `${name}.mp4`)), `missing ${name}.mp4`);
    assert.ok(existsSync(resolve("public/news", `${name}.webp`)), `missing ${name}.webp`);
  }
  const clip = regionClipFor(state({ riotActive: true }), REGION);
  assert.equal(clip.shot, "riot");
  assert.ok(clipsForShot("riot").some((name) => clip.src === `/news/${name}.mp4`));
  assert.ok(clip.poster.endsWith(".webp"));
});

test("two countries in the same state do not share one feed", () => {
  const quiet = state({ infected: 0 });
  const picks = new Set();
  for (const id of ["usa", "china", "brazil", "greenland", "india", "japan"]) {
    picks.add(regionClipFor(quiet, { ...REGION, id, air: 0.8 }, 0, 0).src);
  }
  assert.ok(picks.size >= 2, `the id hash rotates the variants, got ${[...picks].join(", ")}`);
});

test("the quiet country picks a stable clip from the fallback pool", () => {
  const a = regionClipFor(state({ infected: 0 }), { pop: 3_400_000 });
  const b = regionClipFor(state({ infected: 0 }), { pop: 3_400_000 });
  assert.equal(a.src, b.src, "the same country keeps the same picture");
  assert.ok(
    ["/news/who-briefing.mp4", "/news/lab-suits.mp4", "/news/street-ambulance-a.mp4", "/news/street-ambulance-b.mp4"].includes(
      a.src,
    ),
  );
});

test("the desk cuts to the street while the street is out, and to nothing when it is quiet", () => {
  const world = (overrides) => ({ regions: { a: state(overrides) } });
  const inShot = (clip, shot) => {
    assert.equal(clip.shot, shot);
    assert.ok(
      clipsForShot(shot).some((name) => clip.src === `/news/${name}.mp4`),
      `${clip.src} is not one of ${shot}`,
    );
  };
  inShot(newsEventClip(world({ riotActive: true })), "riot");
  inShot(newsEventClip(world({ smugglingActive: true })), "smuggling");
  inShot(newsEventClip(world({ dormantReservoir: 80, infected: 0 })), "reservoir");
  inShot(newsEventClip(world({ bordersClosed: true, econStrain: 70 })), "closure");
  inShot(newsEventClip(world({ fear: 70, compliance: 80 })), "lockdown");
  assert.equal(newsEventClip(world({})), null, "a quiet world leaves the desk on its topic");
  assert.equal(newsEventClip({ regions: {} }), null);
});

test("the borders pills follow the closure, and land stays open only through a line", () => {
  assert.deepEqual(borderStatusFor(state()), { air: true, sea: true, land: true });
  assert.deepEqual(borderStatusFor(state({ bordersClosed: true })), {
    air: false,
    sea: false,
    land: false,
  });
  assert.deepEqual(borderStatusFor(state({ bordersClosed: true, smugglingActive: true })), {
    air: false,
    sea: false,
    land: true,
  });
});
