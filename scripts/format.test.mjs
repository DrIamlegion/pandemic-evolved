import test from "node:test";
import assert from "node:assert/strict";
import { fmtCount, fmtFull, fmtPct, gameDate } from "../src/game/format.ts";

// The rule: exact below 1,000, then three significant digits with no trailing
// decimal zero, promoting instead of printing "1000K".
const COUNTS = [
  [0, "0"],
  [1, "1"],
  [399, "399"],
  [400, "400"],
  [999, "999"],
  [1000, "1K"],
  [1049, "1K"],
  [1050, "1.1K"],
  [1234, "1.2K"],
  [9949, "9.9K"],
  [9950, "10K"],
  [9999, "10K"],
  [10000, "10K"],
  [12345, "12K"],
  [123456, "123K"],
  [999499, "999K"],
  [999500, "1M"],
  [999950, "1M"],
  [1000000, "1M"],
  [1450000, "1.5M"],
  [9999999, "10M"],
  [14500000, "15M"],
  [999999999, "1B"],
  [1000000000, "1B"],
  [1900000000, "1.9B"],
  [9999999999, "10B"],
  [12345678901, "12B"],
];

test("fmtCount follows one rule across every magnitude", () => {
  for (const [input, expected] of COUNTS) {
    assert.equal(fmtCount(input), expected, `${input} should render as ${expected}`);
  }
});

test("fmtCount never pads with .0 and never rounds to 1000K", () => {
  for (const [input] of COUNTS) {
    const out = fmtCount(input);
    assert.ok(!/\.0[KMB]$/.test(out), `${input} produced a padded zero: ${out}`);
    assert.ok(!/^1000[KMB]$/.test(out), `${input} should have promoted units: ${out}`);
  }
});

test("fmtCount clamps junk to zero", () => {
  assert.equal(fmtCount(-5), "0");
  assert.equal(fmtCount(-0.4), "0");
  assert.equal(fmtCount(Number.NaN), "0");
});

test("fmtFull keeps exact population figures", () => {
  assert.equal(fmtFull(39000000), "39,000,000");
  assert.equal(fmtFull(950), "950");
});

test("fmtPct keeps one decimal and marks tiny non-zero values", () => {
  assert.equal(fmtPct(0), "0.0%");
  assert.equal(fmtPct(0.0005), "<0.1%");
  assert.equal(fmtPct(0.1234), "12.3%");
  assert.equal(fmtPct(0.1234, 0), "12%");
  assert.equal(fmtPct(Number.NaN), "0%");
});

test("gameDate counts from 1 Jan 2026", () => {
  assert.equal(gameDate(0), "1 Jan 2026");
  assert.equal(gameDate(31), "1 Feb 2026");
});
