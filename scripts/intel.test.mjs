import test from "node:test";
import assert from "node:assert/strict";

import {
  INTEL_COOLDOWN_MS,
  INTEL_ENDPOINT,
  INTEL_MODEL,
  INTEL_MODELS,
  INTEL_STRAPS,
  INTEL_TIMEOUT_MS,
  acceptIntel,
  intelPrompt,
  normaliseIntel,
  requestIntel,
} from "../src/news/intel.ts";

const snapshot = {
  strainName: "FIXTURE",
  pathogenType: "virus",
  day: 200,
  infectedPct: 42.4,
  deadPct: 3.1,
  cureProgress: 70.3,
  eventType: "cure-breakthrough",
  regionName: "",
  evolvedTraits: ["Sweating", "Coughing"],
};

test("the desk asks the model the brief names, inside the brief's ceilings", () => {
  assert.equal(INTEL_MODEL, "gemini-3.5-flash");
  assert.ok(INTEL_MODELS.length >= 2);
  assert.equal(INTEL_TIMEOUT_MS, 3500);
  assert.ok(INTEL_COOLDOWN_MS >= 20000);
});

test("the prompt carries the snapshot and the JSON contract", () => {
  const prompt = intelPrompt(snapshot);
  assert.match(prompt, /gemini|JSON/i);
  assert.match(prompt, /"strap"/);
  assert.match(prompt, /14 words/);
  for (const strap of INTEL_STRAPS) assert.ok(prompt.includes(strap));
  assert.ok(prompt.includes("FIXTURE"));
  assert.ok(prompt.includes("70.3"));
});

test("a headline longer than 14 words is cut, not printed whole", () => {
  const words = Array.from({ length: 20 }, (_, i) => `word${i}`);
  const report = normaliseIntel({ strap: "breaking", headline: words.join(" "), isBreaking: true });
  assert.equal(report.headline.split(" ").length, 14);
  assert.equal(report.strap, "BREAKING");
  assert.equal(report.isBreaking, true);
});

test("an unknown strap falls back to DEVELOPING and a missing verdict to false", () => {
  const report = normaliseIntel({ strap: "CATASTROPHE ALERT", headline: "Borders close across three continents" });
  assert.equal(report.strap, "DEVELOPING");
  assert.equal(report.isBreaking, false);
  assert.equal(report.headline, "Borders close across three continents");
});

test("junk never reaches the card", () => {
  assert.equal(normaliseIntel(null), null);
  assert.equal(normaliseIntel("headline"), null);
  assert.equal(normaliseIntel({}), null);
  assert.equal(normaliseIntel({ headline: "too short" }), null);
  assert.equal(normaliseIntel({ headline: "one" }), null);
  assert.equal(normaliseIntel({ headline: "a".repeat(200) }), null);
  assert.equal(normaliseIntel({ headline: 42 }), null);
});

test("a build with no endpoint never reaches for the network", async () => {
  // Outside Vite (node, and every static build that did not opt in) there is no desk route: a
  // request would be a 404 in the player's console. The local bulletin is the desk then.
  assert.equal(INTEL_ENDPOINT, "");
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return new Response("", { status: 204 });
  };
  try {
    assert.equal(await requestIntel(snapshot), null);
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = original;
  }
});

test("the same headline twice in a row is refused, and the cache stays bounded", () => {
  const cache = [];
  assert.equal(acceptIntel({ strap: "DEVELOPING", headline: "First cases confirmed in the north", isBreaking: false }, cache), true);
  assert.equal(acceptIntel({ strap: "DEVELOPING", headline: "first cases confirmed in the north!", isBreaking: false }, cache), false);
  for (let i = 0; i < 20; i++) {
    acceptIntel({ strap: "DEVELOPING", headline: `Report number ${i} from the world desk`, isBreaking: false }, cache);
  }
  assert.ok(cache.length <= 10);
  assert.equal(acceptIntel({ strap: "DEVELOPING", headline: "", isBreaking: false }, cache), false);
});
