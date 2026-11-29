/** The numbers the UI audit judges with, apart from the DOM so they can be tested: a wrong floor
 *  or a wrong composite silently blesses a bad screen, and that should fail a test rather than
 *  pass a sweep. Nothing here touches the document. */

import { TIP_STANDOFF } from "./tooltipGeometry.ts";

/** The smallest margin the design allows per layer, as a reading, not a floor of the audit:
 *  whatever the game state, a layer sits at or above its floor, so a warning means it went under
 *  what the code intends — not that it is merely tight. The text is drawn in screen pixels, so
 *  its floor is the plate's own padding at every width; the plate's stand-off is four map units
 *  and shrinks with the map, which is why it is worked out per width. */
export const TIP_TEXT_FLOOR = 3;

export type Slack = [number, number, number, number];

export type LayerSide = { side: number; px: number };

/** One decimal is the precision the reports are read at, and rounding once here keeps a figure
 *  from disagreeing with itself between two lines of a message. */
export const round = (n: number) => Math.round(n * 10) / 10;

/** A colour as the browser reports it: three channels in 0–255 and an alpha in 0–1. */
export type Rgba = [number, number, number, number];

/** `rgb()`/`rgba()` as computed, which is also how `transparent` arrives — as
 *  `rgba(0, 0, 0, 0)`. A named colour or a `color()` function returns null, and the callers
 *  treat that as "no reading" rather than as invisible or as opaque. */
export function parseColor(color: string): Rgba | null {
  const channels = /^rgba?\(([^)]+)\)$/
    .exec(color.trim())?.[1]
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map(Number);
  if (!channels || channels.length < 3 || channels.some((channel) => Number.isNaN(channel))) return null;
  return [channels[0], channels[1], channels[2], channels.length > 3 ? channels[3] : 1];
}

/** The alpha of a computed colour. Anything that is not an `rgb`/`rgba` reading counts as
 *  opaque, so a colour this reader does not know is never mistaken for an invisible one. */
export function colorAlpha(color: string) {
  return parseColor(color)?.[3] ?? 1;
}

/** `top` laid over an opaque `under`, both channels in 0–255. */
export function composite(top: Rgba, under: [number, number, number]): [number, number, number] {
  const alpha = top[3];
  return [0, 1, 2].map((channel) => Math.round(top[channel] * alpha + under[channel] * (1 - alpha))) as [
    number,
    number,
    number,
  ];
}

/** WCAG relative luminance, 0 for black and 1 for white. */
export function luminance([red, green, blue]: [number, number, number]) {
  const channel = (value: number) => {
    const unit = value / 255;
    return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
}

/** WCAG contrast ratio (1–21) of a possibly translucent text colour over an opaque backdrop:
 *  4.5 is the floor for body-sized text. */
export function contrastRatio(text: Rgba, backdrop: [number, number, number]) {
  const painted = luminance(composite(text, backdrop));
  const behind = luminance(backdrop);
  const [lighter, darker] = painted >= behind ? [painted, behind] : [behind, painted];
  return round((lighter + 0.05) / (darker + 0.05));
}

/** A finding a human has looked at and accepted, matched by a fragment of its message. */
/** A finding a human has judged and written down, so it stops failing later runs.
 *
 *  Two fragments, and both have to appear in the line: `where` names the place (width and region,
 *  "1024/Canada:") and `what` names the kind of fault ("painted over"). One fragment alone is too
 *  blunt: an entry for a card covering padding would silently accept whatever else went wrong at
 *  that width and region, which is exactly the regression the ledger exists to surface. */
export type Known = { where: string; what: string; reason: string };

export type Rect = { left: number; right: number; top: number; bottom: number };

/** How much of a box another box covers, in px²; nothing when they only touch or miss. */
export function overlapArea(a: Rect, b: Rect) {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

/** The smallest covered piece of a line of text worth calling ink: a clipped stem or a cut
 *  descender. A letter is about 60px², so this is a fraction of one — but it is not zero, because
 *  a text box carries its leading and the box's corner is not a glyph: a card over 4px² of a
 *  corner hides nothing, and calling that ink would fail a screen nobody can see a fault in. */
export const INK_FLOOR = 6;

/** The most a single painted box takes from any one line of text, and whether that reaches the
 *  floor. Measured per line, never against the union of all of them: the leading between a name
 *  and its figures belongs to no glyph, and a card clipping that empty band covers no text — the
 *  difference between a 379px² "cover" and a clean plate. The largest single box counts, not the
 *  sum of several, because one card already covering the letters is the finding. */
export function coveredText(texts: Rect[], boxes: Rect[]) {
  let area = 0;
  for (const box of boxes) {
    for (const text of texts) area = Math.max(area, overlapArea(text, box));
  }
  const px = round(area);
  return { area: px, ink: px >= INK_FLOOR };
}

/** Splits messages into the ones a ledger already accounts for and the ones that are new. Both
 *  fragments are matched loosely on purpose: a finding that moves by a pixel is still the same
 *  finding, and re-judging a known overlap every run is how the next one hides behind it. */
export function splitKnown(lines: string[], known: Known[]) {
  const accepted: { line: string; reason: string }[] = [];
  const fresh: string[] = [];
  for (const line of lines) {
    // An empty fragment matches every line (`"abc".includes("")`), so an entry that names nothing
    // — a blank `where` or `what` — is not allowed to accept anything at all.
    const hit = known.find(
      (entry) =>
        entry.where.trim().length > 0 &&
        entry.what.trim().length > 0 &&
        line.includes(entry.where) &&
        line.includes(entry.what),
    );
    if (hit) accepted.push({ line, reason: hit.reason });
    else fresh.push(line);
  }
  return { accepted, fresh };
}

/** The smallest distance between two boxes, and 0 when they touch or overlap: the room a longer
 *  name or a wider count has left before it meets the chrome. */
export function gapBetween(
  a: { left: number; right: number; top: number; bottom: number },
  b: { left: number; right: number; top: number; bottom: number },
) {
  const dx = Math.max(b.left - a.right, a.left - b.right, 0);
  const dy = Math.max(b.top - a.bottom, a.top - b.bottom, 0);
  return round(Math.hypot(dx, dy));
}

/** The tightest figure within each layer, and which edge it is. Per layer on purpose: the frame
 *  margin can be the tight one at the bottom of the width range and the text margin at the top. */
export function tightestByLayer(slack: { text: Slack; frame: Slack }) {
  const pick = (values: Slack): LayerSide => {
    let side = 0;
    values.forEach((px, index) => {
      if (px < values[side]) side = index;
    });
    return { side, px: values[side] };
  };
  return { text: pick(slack.text), frame: pick(slack.frame) };
}

/** What each layer should hold at a given width: the text's padding is fixed in screen pixels,
 *  the plate's stand-off is a distance in map units and therefore scales with the map. `scale` is
 *  the map's own drawing scale, so a height-limited map is measured by the size it is drawn at. */
export function tipFloors(scale: number) {
  return { text: TIP_TEXT_FLOOR, frame: round(TIP_STANDOFF * scale) };
}
