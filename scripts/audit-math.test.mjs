import test from "node:test";
import assert from "node:assert/strict";
import {
  colorAlpha,
  composite,
  contrastRatio,
  coveredText,
  gapBetween,
  INK_FLOOR,
  luminance,
  overlapArea,
  parseColor,
  round,
  splitKnown,
  tightestByLayer,
  tipFloors,
} from "../src/auditMath.ts";

test("a computed colour is read as channels and alpha", () => {
  assert.deepEqual(parseColor("rgba(6, 13, 17, 0.94)"), [6, 13, 17, 0.94]);
  assert.deepEqual(parseColor("rgb(1, 2, 3)"), [1, 2, 3, 1]);
  assert.deepEqual(parseColor(" rgb(1 2 3 / 0.5) "), [1, 2, 3, 0.5]);
  assert.equal(parseColor("transparent"), null);
});

test("a colour the reader does not know is never taken for an invisible one", () => {
  assert.equal(colorAlpha("transparent"), 1);
  assert.equal(colorAlpha("oklch(0.5 0.1 200)"), 1);
  assert.equal(colorAlpha("rgba(0, 0, 0, 0)"), 0);
  assert.equal(colorAlpha("rgba(6, 14, 18, 0.78)"), 0.78);
});

test("a translucent coat composites over what is behind it", () => {
  assert.deepEqual(composite([255, 255, 255, 0.5], [0, 0, 0]), [128, 128, 128]);
  assert.deepEqual(composite([255, 255, 255, 0], [10, 20, 30]), [10, 20, 30]);
  assert.deepEqual(composite([255, 255, 255, 1], [10, 20, 30]), [255, 255, 255]);
});

test("luminance and contrast match WCAG", () => {
  assert.equal(luminance([0, 0, 0]), 0);
  assert.equal(round(luminance([255, 255, 255])), 1);
  assert.equal(contrastRatio([255, 255, 255, 1], [0, 0, 0]), 21);
  assert.equal(contrastRatio([10, 10, 10, 1], [10, 10, 10]), 1);
  assert.ok(contrastRatio([255, 255, 255, 1], [128, 128, 128]) < 5);
});

test("the plate floor follows the map's scale, the text floor does not", () => {
  assert.deepEqual(tipFloors(1), { text: 3, frame: 4 });
  assert.deepEqual(tipFloors(0.44), { text: 3, frame: 1.8 });
  assert.deepEqual(tipFloors(1.2), { text: 3, frame: 4.8 });
});

test("the tightest side is picked per layer, not across layers", () => {
  const tight = tightestByLayer({ text: [8, 6, 3.2, 12], frame: [4.8, 12, 4.8, 30] });
  assert.deepEqual(tight.text, { side: 2, px: 3.2 });
  assert.deepEqual(tight.frame, { side: 0, px: 4.8 });
});

test("a ledger accounts for the findings a human accepted, and nothing else", () => {
  const known = [
    { where: "tc-card.tc-dna-door", what: "padding only", reason: "padding only, no text" },
    { where: "1440:", what: "figures contrast", reason: "checked against the map, accepted" },
  ];
  const { accepted, fresh } = splitKnown(
    ["1520: Canada 1/17 under tc-card.tc-dna-door, padding only", "1024: text top 1px under its floor", "1440: figures contrast 3.1:1"],
    known,
  );
  assert.deepEqual(
    accepted.map((entry) => entry.line),
    ["1520: Canada 1/17 under tc-card.tc-dna-door, padding only", "1440: figures contrast 3.1:1"],
  );
  assert.deepEqual(fresh, ["1024: text top 1px under its floor"]);
  assert.equal(accepted[0].reason, "padding only, no text");
});

test("an accepted place does not accept a different fault at that place", () => {
  // The entry from the 1024×640 theatre case: a card over the plate's *text*. A plate clipping
  // its own text at the same width and region is a different fault and must read as new.
  const known = [{ where: "1024/Canada:", what: "painted over", reason: "the card that was fixed by the band" }];
  const { accepted, fresh } = splitKnown(
    [
      "1024/Canada: 213px² of the plate's text is painted over",
      "1024/Canada: text -2.4px inside the plate",
      "1024/Greenland: 4px² of the plate's text is painted over",
      "1200/Canada: 8px² of the plate's text is painted over",
    ],
    known,
  );
  assert.deepEqual(accepted.map((entry) => entry.line), ["1024/Canada: 213px² of the plate's text is painted over"]);
  assert.deepEqual(fresh, [
    "1024/Canada: text -2.4px inside the plate",
    "1024/Greenland: 4px² of the plate's text is painted over",
    "1200/Canada: 8px² of the plate's text is painted over",
  ]);
});

test("the clearance to the chrome is 0 when they touch, and the diagonal otherwise", () => {
  const plate = { left: 100, right: 200, top: 100, bottom: 140 };
  assert.equal(gapBetween(plate, { left: 200, right: 260, top: 100, bottom: 113 }), 0);
  assert.equal(gapBetween(plate, { left: 204, right: 260, top: 100, bottom: 113 }), 4);
  assert.equal(gapBetween(plate, { left: 203, right: 260, top: 144, bottom: 200 }), 5);
  assert.equal(gapBetween(plate, { left: 0, right: 50, top: 0, bottom: 300 }), 50);
});

test("rounding is one decimal, and does not drift over repeated use", () => {
  assert.equal(round(1.04), 1);
  assert.equal(round(1.05), 1.1);
  assert.equal(round(-0.06), -0.1);
  assert.equal(round(4.8 - 4.8), 0);
  // A figure that rounds to negative zero prints as "0" and compares as 0; only Object.is
  // would trip on it, which is why the reports never ask that of it.
  assert.equal(round(-0.04) === 0, true);
});

test("covering a corner of a text box is not ink; covering the glyphs is", () => {
  const line = { left: 100, right: 200, top: 100, bottom: 114 };
  // A card clipping 2x2 of the box's corner: inside the rectangle, over no glyph — and under the
  // floor, so the plate reads as padded, not as broken text.
  assert.deepEqual(coveredText([line], [{ left: 198, right: 260, top: 98, bottom: 102 }]), { area: 4, ink: false });
  // 10x12 across the letters themselves.
  assert.deepEqual(coveredText([line], [{ left: 120, right: 130, top: 100, bottom: 112 }]), { area: 120, ink: true });
  // A box that only touches the edge covers nothing at all.
  assert.equal(overlapArea(line, { left: 200, right: 300, top: 100, bottom: 114 }), 0);
  assert.deepEqual(coveredText([line], [{ left: 200, right: 300, top: 100, bottom: 114 }]), { area: 0, ink: false });
});

test("the leading between a name and its figures belongs to no glyph", () => {
  // The 1520 case as measured: the card's right edge stops where the name starts, and its bottom
  // sits 4px into the union of the two lines — 344px² against the union, 0px² of either line.
  const name = { left: 408, right: 447, top: 109, bottom: 123 };
  const figures = { left: 322, right: 533, top: 125, bottom: 136 };
  const card = { left: 320, right: 408, top: 18, bottom: 113 };
  const union = { left: 322, right: 533, top: 109, bottom: 136 };
  assert.equal(overlapArea(union, card), 344);
  assert.deepEqual(coveredText([name, figures], [card]), { area: 0, ink: false });
  // A card low enough to reach the figures is ink, whatever it does to the gap.
  const low = { left: 320, right: 520, top: 100, bottom: 130 };
  assert.equal(coveredText([name, figures], [low]).ink, true);
});

test("the ink floor is inclusive, and one card counts — not the sum of several", () => {
  const line = { left: 0, right: 100, top: 0, bottom: 100 };
  const cover = (w, h) => ({ left: 0, right: w, top: 0, bottom: h });
  assert.equal(INK_FLOOR, 6);
  assert.deepEqual(coveredText([line], [cover(3, 2)]), { area: 6, ink: true });
  assert.deepEqual(coveredText([line], [cover(3, 1.9)]), { area: 5.7, ink: false });
  // Two boxes of 3px² do not add up to a clipped stem: each is judged on its own.
  assert.deepEqual(coveredText([line], [cover(3, 1), cover(3, 1)]), { area: 3, ink: false });
});

test("a ledger entry must name a place and a kind, and can never match on nothing", () => {
  const line = "1024/Canada: 213px² of the plate's text is painted over";
  assert.deepEqual(splitKnown([line], [{ where: "", what: "painted over", reason: "x" }]).fresh, [line]);
  assert.deepEqual(splitKnown([line], [{ where: "1024/Canada:", what: "", reason: "x" }]).fresh, [line]);
  assert.deepEqual(splitKnown([line], [{ where: "  ", what: "  ", reason: "x" }]).fresh, [line]);
  // Both fragments have to be found, in whichever order they were written.
  assert.equal(splitKnown([line], [{ where: "painted over", what: "Canada", reason: "x" }]).accepted.length, 1);
  // Matching is literal: a fragment that differs in case is a different fragment.
  assert.deepEqual(splitKnown([line], [{ where: "1024/canada:", what: "painted over", reason: "x" }]).fresh, [line]);
});

test("the first matching entry owns the line, and every line is judged exactly once", () => {
  const line = "1024/Canada: 213px² of the plate's text is painted over";
  const known = [
    { where: "1024/Canada:", what: "painted over", reason: "narrow" },
    { where: "1024/", what: "painted over", reason: "broad" },
  ];
  const { accepted, fresh } = splitKnown([line, line], known);
  assert.deepEqual(accepted.map((entry) => entry.reason), ["narrow", "narrow"]);
  assert.deepEqual(fresh, []);
});

test("an empty ledger makes every line new, in the order it arrived", () => {
  const lines = ["1200/Greenland: text -1px inside the plate", "1024/Canada: 4px² of the plate's text is painted over"];
  const { accepted, fresh } = splitKnown(lines, []);
  assert.deepEqual(fresh, lines);
  assert.deepEqual(accepted, []);
});
