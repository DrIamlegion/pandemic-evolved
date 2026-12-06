import test from "node:test";
import assert from "node:assert/strict";
import { echoFor, noEcho, raiseEcho, settleEcho } from "../src/game/echo.ts";

/**
 * The map's action echo, held to the two things a few-second piece of view state gets wrong: it
 * outlives the run that raised it, and its timer clears an echo that replaced it.
 *
 * The state machine takes its owner as a plain value, so the "new run" here is any two distinct
 * objects — the app passes the `GameState` it is drawing.
 */

const runA = { seed: 7, day: 12 };
const runB = { seed: 7, day: 12 };

const raised = () =>
  raiseEcho(noEcho, runA, { regionId: "usa", label: "LABS FUNDED", detail: "CAPACITY 45→55", tone: "cure" });

test("an echo is drawn on the run that raised it", () => {
  const state = raised();
  const echo = echoFor(state, runA);
  assert.ok(echo, "the plate sees its own order");
  assert.equal(echo.regionId, "usa");
  assert.equal(echo.label, "LABS FUNDED");
  assert.equal(state.seq, 1, "the first echo is id 1");
});

test("a new run does not inherit the old run's echo", () => {
  const state = raised();
  // A restart, a resume or a replay hands the plate a different state object, even when every number
  // in it is the same one the old run ended on.
  assert.equal(echoFor(state, runB), null, "a different run gets no echo");
  assert.equal(echoFor(state, null), null, "and neither does no run at all");
  assert.ok(echoFor(state, runA), "the echo it belongs to is untouched");
});

test("the timer of an older echo cannot clear a newer one", () => {
  const first = raised();
  const second = raiseEcho(first, runA, { regionId: "brazil", label: "BORDERS SEALED", detail: "", tone: "cure" });
  assert.equal(second.seq, 2);

  // The first echo's timeout fires late, after the second was raised.
  const after = settleEcho(second, 1);
  assert.equal(after, second, "an id that is no longer active changes nothing");
  assert.equal(echoFor(after, runA)?.regionId, "brazil", "the newer echo is still on the plate");

  const settled = settleEcho(after, 2);
  assert.equal(settled.active, null, "its own timer clears it");
  assert.equal(echoFor(settled, runA), null);
});

test("an echo raised twice in a row keeps its owner", () => {
  const one = raised();
  const two = raiseEcho(one, runA, { regionId: null, label: "DOSES ROLLED OUT", detail: "IMMUNE 12M→47M", tone: "cure" });
  assert.equal(two.owner, runA, "the owner is the run it was raised on, not a stale one");
  assert.equal(two.active.regionId, null, "a world-wide order keeps its null target");
});
