import test, { before } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";

/**
 * The first-run briefing, as the app drives it: four steps, one step forward and one back, and a
 * dismissal that is remembered. The card's own markup is not asserted here — `scripts/ui.test.mjs`
 * mounts the real screens — but every transition the buttons take is.
 */

const OUT = "node_modules/.cache/pandemic-briefing";
let briefing;

before(async () => {
  await build({
    configFile: false,
    logLevel: "error",
    ssr: { noExternal: true },
    build: {
      ssr: "scripts/tutorial-harness.ts",
      outDir: OUT,
      emptyOutDir: true,
      target: "node22",
      minify: false,
      rollupOptions: { output: { entryFileNames: "tutorial-harness.mjs" } },
    },
  });
  briefing = await import(pathToFileURL(resolve(OUT, "tutorial-harness.mjs")).href);
});

test("the briefing is four steps, each with a title and a body", () => {
  assert.equal(briefing.TUTORIAL_STEPS.length, 4);
  for (const step of briefing.TUTORIAL_STEPS) {
    assert.ok(step.id, "every step has an id");
    assert.ok(step.title.length > 4, `${step.id}: a title`);
    assert.ok(step.body.length > 40, `${step.id}: a body worth reading`);
    assert.ok(step.hint.length > 10, `${step.id}: a hint`);
  }
  assert.deepEqual(
    briefing.TUTORIAL_STEPS.map((s) => s.id),
    ["inspect", "harvest", "lab", "cure"],
  );
});

test("next walks the steps and finishes on the last one", () => {
  let state = { step: 0, done: false };
  const seen = [state.step];
  for (let i = 0; i < 3; i++) {
    state = briefing.nextBriefing(state);
    seen.push(state.step);
    assert.equal(state.done, false, `step ${state.step} is still running`);
  }
  assert.deepEqual(seen, [0, 1, 2, 3]);
  // The last step's button finishes rather than overrunning the card.
  const finished = briefing.nextBriefing(state);
  assert.deepEqual(finished, { step: 3, done: true });
  assert.deepEqual(briefing.nextBriefing(finished), { step: 3, done: true });
});

test("back never goes past the first step", () => {
  assert.deepEqual(briefing.backBriefing({ step: 0, done: false }), { step: 0, done: false });
  assert.deepEqual(briefing.backBriefing({ step: 2, done: false }), { step: 1, done: false });
  // Backing out of a dismissed briefing does not un-dismiss it.
  assert.deepEqual(briefing.backBriefing({ step: 1, done: true }), { step: 0, done: true });
});

test("a stale step is clamped to the card", () => {
  assert.equal(briefing.clampStep(-4), 0);
  assert.equal(briefing.clampStep(99), briefing.TUTORIAL_STEPS.length - 1);
  assert.equal(briefing.clampStep(Number.NaN), 0);
  assert.deepEqual(briefing.readBriefing('{"step":42,"done":false}'), { step: 3, done: false });
});

test("dismissal is what stops the auto-open, and it survives the round trip", () => {
  const dismissed = briefing.dismissBriefing({ step: 2, done: false });
  assert.equal(dismissed.done, true, "dismissing marks the briefing read");
  assert.equal(dismissed.step, 2, "and keeps where it was left");

  const raw = briefing.writeBriefing(dismissed);
  assert.deepEqual(briefing.readBriefing(raw), dismissed, "the browser gets the same state back");

  // Nothing stored, and a corrupt value: both open the briefing from the top rather than crashing.
  assert.deepEqual(briefing.readBriefing(null), { step: 0, done: false });
  assert.deepEqual(briefing.readBriefing("not json"), { step: 0, done: false });
  assert.deepEqual(briefing.readBriefing("[]"), { step: 0, done: false });
  assert.equal(briefing.TUTORIAL_KEY, "pandemic.briefing.v1", "the key is versioned");
});
