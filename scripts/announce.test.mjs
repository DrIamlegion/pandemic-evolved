import test from "node:test";
import assert from "node:assert/strict";
import { advanceAnnouncements } from "../src/game/announce.ts";

// `milestone` is set by the simulation when the event is created; these fixtures
// stand in for what pushMilestone/pushNews produce.
const item = (id, text, kind = "warn", milestone = false) => ({
  id,
  day: id,
  text,
  kind,
  milestone,
});
const state = (news, phase = "playing") => ({ news, phase });
const news = (...items) => [...items].sort((a, b) => b.id - a.id);

const FIRST_CASE = item(10, "First cases of REPLAY reported in Balkans.");
const BORDERS = item(11, "Balkans suspends all international travel.");
const DETECTED = item(12, "WHO identifies REPLAY. Global cure research begins.", "bad", true);
const DEATHS = item(13, "One million dead. The world is counting.", "bad", true);
const CURE_25 = item(14, "Cure research passes 25%. Trials are expanding.", "warn", true);

test("only milestones reach the live region", () => {
  const { text } = advanceAnnouncements(state(news(FIRST_CASE, BORDERS)), 1, 0);
  assert.equal(text, null);
});

test("the simulation's flag decides, not the wording", () => {
  // Reworded to look like a milestone, still ticker copy: silent.
  const reworded = { ...FIRST_CASE, text: "Cure research passes 25%. Trials are expanding." };
  assert.equal(advanceAnnouncements(state(news(reworded)), 1, 0).text, null);
  // Reworded to look like atmosphere, still a milestone: spoken.
  const { text } = advanceAnnouncements(state(news({ ...DEATHS, text: "First cases of something." })), 1, 0);
  assert.equal(text, "First cases of something.");
});

test("fast ticks stay silent", () => {
  const st = state(news(DEATHS));
  for (const speed of [2, 3]) {
    assert.equal(advanceAnnouncements(st, speed, 0).text, null, `speed ${speed} should not speak`);
  }
  assert.equal(advanceAnnouncements(st, 1, 0).text, DEATHS.text, "1x should still speak");
});

test("a fast run does not replay a backlog when it slows down", () => {
  const st = state(news(DETECTED, DEATHS));
  const fast = advanceAnnouncements(st, 3, 0);
  assert.equal(fast.text, null);
  assert.equal(fast.cursor, DEATHS.id, "the cursor moves on while silent");
  assert.equal(advanceAnnouncements(st, 1, fast.cursor).text, null, "nothing queued up");
});

test("each event is spoken once", () => {
  const st = state(news(DEATHS, CURE_25));
  const first = advanceAnnouncements(st, 1, 0);
  assert.equal(first.text, CURE_25.text, "newest milestone first");
  assert.equal(advanceAnnouncements(st, 1, first.cursor).text, null, "already handled");
});

test("the end of a run is spoken even at 3x", () => {
  const lost = state(news(item(20, "REPLAY has been cured. Humanity survives.", "bad", true)), "lost");
  assert.equal(advanceAnnouncements(lost, 3, 0).text, "REPLAY has been cured. Humanity survives.");
});

test("a restarted run announces its own milestones instead of inheriting the cursor", () => {
  // Run A ran for 30 news items and its last milestone was already spoken.
  const runA = state(news(DEATHS, item(30, "One hundred million dead. Governments have failed.", "bad", true)));
  const afterA = advanceAnnouncements(runA, 1, 0);
  assert.equal(afterA.cursor, 30);

  // Run B is a fresh game: its ids start over, well below run A's cursor.
  const runB = state(
    news(
      item(1, "Patient zero identified in United States.", "info"),
      item(2, "You are the pathogen.", "info"),
      item(5, "Genetic drift: Anaemia appeared without warning.", "warn", true),
    ),
  );
  const first = advanceAnnouncements(runB, 1, afterA.cursor);
  assert.equal(first.text, "Genetic drift: Anaemia appeared without warning.");
  assert.equal(first.cursor, 5, "the cursor follows the new run");

  // And the next run's events keep working from there.
  const later = state(news(item(9, "WHO identifies REPLAY. Global cure research begins.", "bad", true), ...runB.news));
  assert.equal(advanceAnnouncements(later, 1, first.cursor).text, "WHO identifies REPLAY. Global cure research begins.");
});

test("a restart whose first news is only atmosphere resets quietly", () => {
  const runB = state(news(item(1, "Patient zero identified in United States.", "info"), item(2, "You are the pathogen.", "info")));
  const reset = advanceAnnouncements(runB, 1, 40);
  assert.equal(reset.text, null);
  assert.equal(reset.cursor, 2);
  // The run's first milestone is still heard.
  const withDrift = state(news(item(4, "Genetic drift: Nausea appeared without warning.", "warn", true), ...runB.news));
  assert.equal(advanceAnnouncements(withDrift, 1, reset.cursor).text, "Genetic drift: Nausea appeared without warning.");
});
