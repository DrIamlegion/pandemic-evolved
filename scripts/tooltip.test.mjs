import test from "node:test";
import assert from "node:assert/strict";
import { tooltipLines } from "../src/tooltipLines.ts";

const FIGURES = ["534K infected", "59K dead", "alert 38%"];
const SETUP = ["238M people", "hot arid"];
const SEEDING = ["No cases", "alert 37%", "seeding 42%"];
const ALL = [FIGURES, SETUP, SEEDING];

test("a wide map sets every part on one line", () => {
  for (const parts of ALL) assert.deepEqual(tooltipLines(parts, false), [parts.join(" · ")]);
});

test("a narrow map gives the first part a row of its own", () => {
  assert.deepEqual(tooltipLines(FIGURES, true), ["534K infected", "59K dead · alert 38%"]);
  assert.deepEqual(tooltipLines(SETUP, true), ["238M people", "hot arid"]);
  assert.deepEqual(tooltipLines(SEEDING, true), ["No cases", "alert 37% · seeding 42%"]);
});

test("a single part never gets an empty second row", () => {
  assert.deepEqual(tooltipLines(["alert 38%"], true), ["alert 38%"]);
});

test("no part is dropped or reordered, and no row is ever empty", () => {
  for (const parts of ALL) {
    for (const compact of [true, false]) {
      const rows = tooltipLines(parts, compact);
      assert.equal(rows.join(" · "), parts.join(" · "), `${compact}: ${rows.join(" | ")}`);
      assert.ok(rows.every((row) => row.length > 0), `${compact}: an empty row in ${rows.join(" | ")}`);
    }
  }
});
