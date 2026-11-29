/** Dev-only geometry audit for the game's always-on chrome.
 *
 *  The strip, the rail, the legend, the theatre toggles and the pause badge are placed by
 *  hand-tuned insets, and every one of them has been cleared against its neighbours by
 *  measuring in the browser. This module turns those one-off measurements into a repeatable
 *  check: call `__uiAudit()` at any window size and it reports the rectangles, the pairs that
 *  intersect, the map's extent and a pass/fail verdict with the reason.
 *
 *  The map's tooltip gets the same treatment from `__uiTooltips()`: it sweeps every region at
 *  every width the feature is supported at, and reports per width how much room the text had
 *  inside its plate and the plate inside the frame. Each layer is measured against its own
 *  floor — the text's padding, fixed in screen pixels, and the plate's stand-off, a distance in
 *  map units that shrinks with the map — so a warning means a layer went under what the code
 *  intends, whatever the game state makes of the absolute numbers. The clock is parked for the
 *  sweep and put back afterwards, and the widths are emulated by narrowing the game shell, so
 *  the whole sweep runs from one call at one window size.
 *
 *  `__uiAuditClips()` covers the other failure this game invites: every readout is a fixed-size
 *  card and the numbers grow from "0" to "8.4M", so a label that no longer fits is quietly
 *  cut off rather than loudly broken. A label that clips with an ellipsis announces itself and
 *  is listed as `truncated` instead of failing; a label that just loses its end is a failure,
 *  because nothing on screen says there was more. `__uiAuditAll()` runs the chrome audit, the
 *  chrome and clip sweeps and (on request) the tooltip sweep behind one verdict.
 *
 *  Emulated widths are labelled, never passed off as real: a case-insensitive rendering of a
 *  `@media` rule inside a narrowed shell answers the window, not the width, so every row carries
 *  the queries that `crossingsAt()` found between the two and every sweep says `emulated`. For a
 *  real viewport, size the browser window to that width and sweep there — the narrowings are a
 *  shortcut, and an iframe is not one: loading the dev app in a frame blocks the host's main
 *  thread for longer than the check takes, which makes the frame useless as an instrument.
 *
 *  The globals: `__uiAudit()`, `__uiChromeSweep()`, `__uiAuditClips()`, `__uiClipSweep()`,
 *  `__uiTooltips()`, `__uiAuditAll()`, `__uiHeights()`, `__uiTransition()`, `__uiSelfTest()`,
 *  `__uiReport()`, plus `__uiSweepWidths`, `__uiTipWidths`, `__uiQuickWidths` and
 *  `__uiHeightSteps` for the grids. The accepted findings live in `ACCEPTED` in this file, not in
 *  the browser: a ledger that differed per machine would make two runs of the same screen
 *  disagree, and an accepted finding is a decision about the code. Every sweep emulates
 *  its widths by narrowing the game shell, so one window is enough — and a layout rule that
 *  answers the composition rather than the window follows it.
 *
 *  It is imported only behind `import.meta.env.DEV`, so a production build contains neither
 *  this module nor the globals.
 */

import type { LayerSide, Slack } from "../auditMath";
import type { Known } from "../auditMath";
import {
  colorAlpha,
  composite,
  contrastRatio,
  coveredText,
  gapBetween,
  parseColor,
  round,
  splitKnown,
  tightestByLayer,
  tipFloors,
} from "../auditMath";

/** The widths the feature is swept at: the 1024 floor, both sides of the 1120 rail
 *  breakpoint, the common desktop widths and the 1600 ceiling. */
export const SWEEP_WIDTHS = [1024, 1060, 1120, 1200, 1280, 1366, 1440, 1600];

/** The widths the tooltip is swept at: the chrome's grid plus the pair that straddles the row
 *  split (the flat map stacks its figures below a 620px map, which is 1204/1206 here), so the
 *  switch itself is measured instead of only the ranges on either side of it. */
export const TIP_WIDTHS = [1024, 1060, 1120, 1140, 1180, 1200, 1204, 1206, 1240, 1280, 1366, 1440, 1520, 1600];

/** How far under its floor a layer may slide before it is worth a warning. */
const TIP_DRIFT_PX = 0.5;

type Box = { x: number; y: number; w: number; h: number; right: number; bottom: number };

/** Chrome that can meet other chrome. Elements that are absent (no legend in the
 *  theatre, no strip when the run ends, no report card most of the time) are skipped, so
 *  the same list serves every layout. */
const SELECTORS = {
  rail: ".sidebar",
  area: ".map-area",
  legend: ".map-legend",
  sys: ".map-sys",
  report: ".news-report",
  toggles: ".theatre-toggles",
  badge: ".paused-badge",
  news: ".tc-news",
  speed: ".tc-bl",
  tl: ".tc-tl",
  tr: ".tc-tr",
  br: ".tc-br",
  // The world's response strip in the theatre; absent on the pathogen's chair, like the rail.
  curebar: ".tc-cure-bar",
  // The world chair's rail, room by room: the Global Response bars (Status), the three
  // institutions (Status), the chosen region's dossier (Region) and the RESPONSE levers
  // (Actions). Each exists only in its own room, so what is measured where it is drawn is that
  // the panel fits the rail sideways — the rooms scroll, they do not widen.
  response: ".response-readings",
  institutions: ".institutions",
  dossier: ".region-rail",
  levers: ".ops-rows.cure-levers",
  // The card that ends a run and the sticky foot that carries its only way out. The foot is the
  // part a short window can lose, which is why it is measured like chrome.
  endcard: ".end-card",
  endfoot: ".end-foot",
  // The rail's foot bar. Its box is always in the rail, so it is judged on its own content: the
  // three figures are one nowrap line, and the figures grow on their own as the run goes on.
  worldsummary: ".world-summary",
} as const;

type Name = keyof typeof SELECTORS;

const PAIRS: [Name, Name][] = [
  ["badge", "toggles"],
  ["badge", "speed"],
  ["badge", "news"],
  ["badge", "tl"],
  ["badge", "tr"],
  ["badge", "br"],
  ["toggles", "tl"],
  ["toggles", "tr"],
  // The theatre's corners against each other: every cluster is placed by its own inset, and a
  // card that grows — a longer strain name, a wider count — is what closes the gap between two
  // of them. Each pair is the two that sit nearest in one band.
  ["tl", "tr"],
  ["tl", "badge"],
  ["news", "speed"],
  ["news", "br"],
  ["speed", "br"],
  ["tr", "br"],
  // The cure strip is stacked in the bottom-right cluster: it may meet no other chrome at all.
  ["curebar", "br"],
  ["curebar", "news"],
  ["curebar", "speed"],
  ["curebar", "tr"],
  // The rail's panels are stacked in one scroll layer, so these pairs must never meet: a hit means
  // a panel escaped its room and is drawing over the next one. The foot is deliberately absent —
  // it lives inside its card, and the containment check below is what judges it.
  ["response", "institutions"],
  ["institutions", "dossier"],
  ["levers", "dossier"],
];

/** Panels that must fit the rail sideways. A room scrolls downwards, so vertical length is not a
 *  defect; a panel wider than the rail is drawn under the map or off the screen, and that is. */
const RAIL_PANELS: Name[] = ["response", "institutions", "dossier", "levers"];

/** Panels inside the rail's scroll layer. Their bottom is wherever the room happens to be scrolled,
 *  so the off-window check would call a long room a defect; sideways they are still judged. */
const SCROLLING: Name[] = [...RAIL_PANELS];

/** Bars that draw one line of figures and nothing else: their content is what has to fit. */
const BAR_PANELS: Name[] = ["worldsummary"];

/** The same, for the card that ends a run: its figures and its foot may scroll, never stick out. */
const CARD_PANELS: Name[] = ["endcard"];
// The legend is a flex sibling of the map, so the pair is not a collision; what must hold is that
// the legend stays inside the map area.

function boxOf(selector: string): Box | null {
  const el = document.querySelector(selector);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  return { x: round(r.x), y: round(r.y), w: round(r.width), h: round(r.height), right: round(r.right), bottom: round(r.bottom) };
}

/** Half a pixel of tolerance: adjacent bands share an edge on purpose. */
function intersects(a: Box | null, b: Box | null): boolean {
  if (!a || !b) return false;
  return a.right - 0.5 > b.x && b.right - 0.5 > a.x && a.bottom - 0.5 > b.y && b.bottom - 0.5 > a.y;
}

export function audit(options: { emulated?: boolean } = {}) {
  const boxes = Object.fromEntries(
    (Object.entries(SELECTORS) as [Name, string][]).map(([name, selector]) => [name, boxOf(selector)]),
  ) as Record<Name, Box | null>;

  const layout = layoutOf();

  const collisions = PAIRS.filter(([a, b]) => intersects(boxes[a], boxes[b])).map(([a, b]) => `${a}×${b}`);

  const fails: string[] = [];
  const check = (name: string, ok: boolean, detail: string) => {
    if (!ok) fails.push(`${name}: ${detail}`);
  };

  // Chrome that is drawn outside the screen is as invisible as chrome that overlaps: both are
  // there in the layout and not on the screen. Measured against the screen's own box, not the
  // window, so a swept width judges the composition it was given. At an emulated height the
  // judgement is withheld: bottom-anchored chrome follows its container rather than the
  // shortened root, so overflow there says more about the emulation than about the screen.
  const frame = shellRoot()?.getBoundingClientRect() ?? new DOMRect(0, 0, innerWidth, innerHeight);
  const notes: string[] = [];
  for (const [name, box] of Object.entries(boxes) as [Name, Box | null][]) {
    if (!box || SCROLLING.includes(name)) continue;
    if (
      box.x < frame.left - 0.5 ||
      box.y < frame.top - 0.5 ||
      box.right > frame.right + 0.5 ||
      box.bottom > frame.bottom + 0.5
    ) {
      const detail = `${name} at ${box.x},${box.y} ${box.w}×${box.h} in ${round(frame.width)}×${round(frame.height)}`;
      if (options.emulated) notes.push(`offwindow (emulated height, not a verdict): ${detail}`);
      else check("offwindow", false, detail);
    }
  }

  // The classic shell has no intel strip any more: the map runs to the window's bottom edge beside
  // the rail, so the only band left to judge is the map's own. `mapFillsStage` reads that.
  if (layout === "classic" && boxes.area && boxes.rail) {
    check(
      "mapFillsStage",
      boxes.area.bottom >= boxes.rail.bottom - 1,
      `area bottom ${boxes.area.bottom} vs rail bottom ${boxes.rail.bottom}`,
    );
  }

  // The floating legend is gone: the map owns the whole left area and the world's readings sit in
  // the rail. What used to be "the legend stays inside the map" is now "the map runs up to the rail
  // and the summary stays inside it", measured on the boxes that exist.
  if (boxes.area && boxes.rail) {
    check(
      "mapEndsAtRail",
      Math.abs(boxes.area.right - boxes.rail.x) <= 1,
      `area right ${boxes.area.right} vs rail left ${boxes.rail.x}`,
    );
    const summary = boxOf(".world-summary");
    if (summary) {
      check(
        "summaryInRail",
        summary.x >= boxes.rail.x - 0.5 &&
          summary.right <= boxes.rail.right + 0.5 &&
          summary.bottom <= boxes.rail.bottom + 0.5,
        `summary ${summary.x}..${summary.right} vs rail ${boxes.rail.x}..${boxes.rail.right}`,
      );
    }
  }

  if (boxes.legend && boxes.area) {
    check(
      "legendInsideArea",
      boxes.legend.right <= boxes.area.right + 0.5 && boxes.legend.bottom <= boxes.area.bottom + 0.5,
      `legend ${boxes.legend.right}×${boxes.legend.bottom} vs area ${boxes.area.right}×${boxes.area.bottom}`,
    );
  }

  // The world chair's rooms, and the card that ends either chair. Two questions, because they are
  // the two ways a panel escapes: its box outside the rail, and its own content wider than the box
  // that draws it. A `.world-summary` row that outgrew its bar is the second kind — the box looks
  // placed while the last figure is painted past the edge — so both are measured on the element
  // itself, not only on its parent.
  if (boxes.rail) {
    for (const panel of RAIL_PANELS) {
      const box = boxes[panel];
      if (!box) continue;
      check(
        `${panel}InRail`,
        box.x >= boxes.rail.x - 0.5 && box.right <= boxes.rail.right + 0.5,
        `${panel} ${box.x}..${box.right} vs rail ${boxes.rail.x}..${boxes.rail.right}`,
      );
    }
  }
  for (const panel of [...RAIL_PANELS, ...BAR_PANELS, ...CARD_PANELS]) {
    const el = document.querySelector(SELECTORS[panel]);
    if (!el) continue;
    check(
      `${panel}NoOverflow`,
      el.scrollWidth <= el.clientWidth + 1,
      `${panel} scrollWidth ${el.scrollWidth} vs clientWidth ${el.clientWidth}`,
    );
  }
  // The foot is sticky, so it is inside the card by construction; what a short window changes is
  // whether it is still on screen, and the off-window check above covers that. This is the other
  // half: the foot's own button must not be wider than the foot that carries it.
  if (boxes.endfoot) {
    const button = boxOf(".end-foot .end-restart");
    if (button) {
      check(
        "restartInFoot",
        button.x >= boxes.endfoot.x - 0.5 && button.right <= boxes.endfoot.right + 0.5,
        `restart ${button.x}..${button.right} vs foot ${boxes.endfoot.x}..${boxes.endfoot.right}`,
      );
    }
  }

  return {
    at: [innerWidth, innerHeight] as [number, number],
    layout,
    media: { dpr: devicePixelRatio, reduced: window.matchMedia("(prefers-reduced-motion: reduce)").matches },
    boxes,
    collisions,
    notes,
    fails,
    pass: collisions.length === 0 && fails.length === 0,
  };
}

/** Yields to the browser the way a frame would. A macrotask, not `requestAnimationFrame`:
 *  the sweep must also run while the tab is in the background, where no frames are produced,
 *  and React's commit plus the tooltip's own observer land in between two macrotasks anyway. */
async function settle(macrotasks: number) {
  for (let i = 0; i < macrotasks; i++) {
    await new Promise<void>((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.close();
        resolve();
      };
      channel.port2.postMessage(0);
    });
  }
}

/** Waits for `ready` to hold, one macrotask at a time. A hover needs React to commit and the
 *  plate's observer to run, which takes a variable number of them; counting frames is what makes
 *  a sweep occasionally report a region that draws its tooltip perfectly well. */
async function until(ready: () => boolean, frames: number) {
  for (let i = 0; i < frames && !ready(); i++) await settle(1);
  return ready();
}

/** The name on the plate that is open, or "" when none is. */
function tipName() {
  return document.querySelector(".map-tip-name")?.textContent ?? "";
}

/** The screen's own root, whichever screen is up: narrowing it reflows the whole composition,
 *  so a sweep measures the width the game would have in a window this wide. */
function shellRoot(): HTMLElement | null {
  return document.querySelector<HTMLElement>("#root > *");
}

/** The viewport breakpoints the stylesheets declare, from every `@media` rule with a width
 *  condition, nested ones included. */
function viewportBreaks() {
  const breaks: { kind: "max" | "min"; at: number }[] = [];
  const walk = (rules: CSSRuleList) => {
    for (const rule of [...rules]) {
      if (!(rule instanceof CSSMediaRule)) continue;
      for (const found of rule.media.mediaText.matchAll(/(max|min)-width:\s*(\d+(?:\.\d+)?)px/g)) {
        breaks.push({ kind: found[1] as "max" | "min", at: Number(found[2]) });
      }
      walk(rule.cssRules);
    }
  };
  for (const sheet of [...document.styleSheets]) {
    try {
      walk(sheet.cssRules);
    } catch {
      // A cross-origin sheet cannot be read; the game's own styles are same-origin.
    }
  }
  return breaks;
}

/** The breakpoints that answer differently in a window `width` wide than in the real one.
 *  Narrowing the shell changes the composition but not the viewport, so a swept width that
 *  crosses one of these is a state no window produces: the media query still measures the
 *  window. Reported with the sweep rather than hidden, so a green row is read for what it is. */
function crossingsAt(width: number, breaks: { kind: "max" | "min"; at: number }[]) {
  const active = (kind: "max" | "min", at: number, inWidth: number) =>
    kind === "max" ? inWidth <= at : inWidth >= at;
  return breaks
    .filter(({ kind, at }) => active(kind, at, innerWidth) !== active(kind, at, width))
    .map(({ kind, at }) => `${kind}-width ${at}`);
}

/** Runs `step` once per width with the screen's root narrowed to it, and puts the root's own
 *  style back whatever happens. Every sweep needs exactly this, and three copies of a restore
 *  in `finally` are three places to forget one: the chrome, the clip scan and the tooltip sweep
 *  all go through here. Returns false when there is no root to narrow, so a sweep can say so
 *  rather than measure nothing. */
async function inResizedShell(
  property: "width" | "height",
  values: number[],
  step: (value: number) => Promise<void> | void,
): Promise<boolean> {
  const shell = shellRoot();
  if (!shell) return false;
  const style = shell.getAttribute("style");
  try {
    for (const value of values) {
      shell.style[property] = `${value}px`;
      await step(value);
    }
  } finally {
    if (style === null) shell.removeAttribute("style");
    else shell.setAttribute("style", style);
  }
  return true;
}

/** The width axis every sweep runs on. */
async function inNarrowedShell(widths: number[], step: (width: number) => Promise<void> | void) {
  return inResizedShell("width", widths, step);
}

/** The room on each side of `inner` inside `outer`, in the order left, right, top, bottom.
 *  Positive is spare room; a negative figure is an overlap of that many pixels. */
function roomInside(inner: DOMRect, outer: DOMRect): [number, number, number, number] {
  return [
    round(inner.left - outer.left),
    round(outer.right - inner.right),
    round(inner.top - outer.top),
    round(outer.bottom - inner.bottom),
  ];
}

/** Whether this element puts paint of its own on the screen: a background, a border, a shadow or
 *  content it draws itself. A layout wrapper — the grid box around the theatre's cards — has none
 *  of those, so a hit test that lands on one says nothing about what the plate is under. */
function paintsAt(el: Element) {
  const cs = getComputedStyle(el);
  if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) return false;
  if (cs.backgroundImage !== "none" || colorAlpha(cs.backgroundColor) > 0.01) return true;
  if (cs.boxShadow !== "none") return true;
  const edges: [string, string, string][] = [
    [cs.borderTopWidth, cs.borderTopStyle, cs.borderTopColor],
    [cs.borderRightWidth, cs.borderRightStyle, cs.borderRightColor],
    [cs.borderBottomWidth, cs.borderBottomStyle, cs.borderBottomColor],
    [cs.borderLeftWidth, cs.borderLeftStyle, cs.borderLeftColor],
  ];
  if (edges.some(([width, style, color]) => parseFloat(width) > 0 && style !== "none" && colorAlpha(color) > 0.01)) {
    return true;
  }
  return el instanceof SVGElement || el instanceof HTMLImageElement || el instanceof HTMLCanvasElement || el instanceof HTMLVideoElement;
}

/** What paints over the map at this point, named for the report, or null when the point sees only
 *  the map or a transparent box on top of it. The element the hit test lands on is checked, then
 *  its ancestors — but never one that contains the map: a background behind the map leaves the
 *  plate on top of it. */
function paintedOver(x: number, y: number, map: Element): { label: string; box: DOMRect } | null {
  for (let el: Element | null = document.elementFromPoint(x, y); el && el !== document.body; el = el.parentElement) {
    if (el.closest(".map-svg") || el.contains(map)) return null;
    if (!paintsAt(el)) continue;
    // An element with no class is named by its tag, or the line reads "under ,".
    const classes = el instanceof HTMLElement && typeof el.className === "string" ? el.className.trim() : "";
    const label = classes ? classes.split(/\s+/).slice(0, 2).join(".") : el.tagName.toLowerCase();
    return { label, box: el.getBoundingClientRect() };
  }
  return null;
}

/** What is painted over a plate, and whether any of it lands on the text. The theatre's corner
 *  cards, the legend and the telemetry strip hang over a full-bleed map, so a plate can be dimmed
 *  while every margin still measures clean — but only paint counts, and a covered letter is a
 *  different finding from a covered corner of padding. */
function plateUnder(plate: DOMRect, map: Element, texts: DOMRect[]) {
  // Four corners and three points along each edge: a wide, shallow overlap — a card lying across
  // the whole top of a plate — passes between two corner samples without touching either.
  const points: [number, number][] = [
    [plate.x + 4, plate.y + 4],
    [plate.right - 4, plate.y + 4],
    [plate.x + 4, plate.bottom - 4],
    [plate.right - 4, plate.bottom - 4],
  ];
  for (const t of [0.25, 0.5, 0.75]) {
    points.push([plate.x + plate.width * t, plate.y + 4]);
    points.push([plate.x + plate.width * t, plate.bottom - 4]);
    points.push([plate.x + 4, plate.y + plate.height * t]);
    points.push([plate.right - 4, plate.y + plate.height * t]);
  }
  points.push([plate.x + plate.width / 2, plate.y + plate.height / 2]);
  const hits = points
    .map(([x, y]) => paintedOver(x, y, map))
    .filter((hit): hit is { label: string; box: DOMRect } => hit !== null);
  if (hits.length === 0) return null;
  // What the paint actually takes from a *line of text*, with the ink floor applied — see
  // `coveredText`: per line, so the leading between a name and its figures is not text.
  const { area, ink } = coveredText(texts, hits.map((hit) => hit.box));
  const cover = area === 0 ? "padding only" : ink ? `${area}px² on the text` : `${area}px² of a text corner, no glyph`;
  return { line: `${hits.length}/${points.length} under ${hits[0].label}, ${cover}`, ink, area, box: hits[0].box };
}

/** One tooltip, as it is drawn right now: the room the text has inside its plate and the
 *  plate inside the map's frame, side by side, plus which row split produced it. Both are
 *  reported per side rather than as one verdict, so a slow drift — a longer count, a slightly
 *  wider plate — shows up as a shrinking number before anything actually overflows. */
function readTip() {
  const tip = document.querySelector(".map-tip");
  const svg = document.querySelector(".map-svg");
  const plate = tip?.querySelector("rect");
  const name = tip?.querySelector(".map-tip-name");
  if (!tip || !svg || !plate || !name) return null;
  const frame = svg.getBoundingClientRect();
  const box = plate.getBoundingClientRect();
  // The map's drawing scale: `xMidYMid meet` fits the box, so the smaller ratio is the one the
  // plate's stand-off is measured in.
  const viewBox = (svg.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
  const scale =
    viewBox.length === 4 && viewBox[2] > 0 && viewBox[3] > 0
      ? Math.min(frame.width / viewBox[2], frame.height / viewBox[3])
      : 1;
  const lines = [...tip.querySelectorAll(".map-tip-line")];
  const texts = [name, ...lines].map((el) => el.getBoundingClientRect());
  const text = new DOMRect(
    Math.min(...texts.map((t) => t.left)),
    Math.min(...texts.map((t) => t.top)),
    Math.max(...texts.map((t) => t.right)) - Math.min(...texts.map((t) => t.left)),
    Math.max(...texts.map((t) => t.bottom)) - Math.min(...texts.map((t) => t.top)),
  );
  const textSlack = roomInside(text, box);
  const frameSlack = roomInside(box, frame);
  const under = plateUnder(box, svg, texts);
  // Legibility as the plate is actually painted: its fill is translucent, so the ratio is
  // measured over what sits behind it. The body's colour is the darkest thing under a plate in
  // both layouts, which makes it the backdrop worth checking against.
  const fill = parseColor(getComputedStyle(plate).fill);
  const body = parseColor(getComputedStyle(document.body).backgroundColor);
  const backdrop = fill && body ? composite(fill, [body[0], body[1], body[2]]) : null;
  const ratio = (color: string) => {
    const ink = parseColor(color);
    return backdrop && ink ? contrastRatio(ink, backdrop) : 0;
  };
  return {
    region: name.textContent ?? "",
    rows: lines.length,
    plate: [round(box.width), round(box.height)] as [number, number],
    bottom: round(box.bottom),
    contrast: {
      name: ratio(getComputedStyle(name).fill),
      figures: lines.length > 0 ? Math.min(...lines.map((line) => ratio(getComputedStyle(line).fill))) : 0,
    },
    map: round(frame.width),
    scale,
    under: under?.line ?? null,
    ink: under?.ink ?? false,
    inkArea: under?.area ?? 0,
    clearance: under ? gapBetween(text, under.box) : null,
    textSlack,
    frameSlack,
  };
}

/** Labels the design clips on purpose *without* an ellipsis: the screen-reader mirror (hidden
 *  from the eye entirely) and the theatre's news line, which its pill clamps. Anything else
 *  that clips is reported — and if it clips with an ellipsis, as `truncated` rather than as a
 *  failure, since the element itself says there is more and the full string is in its title. */
const CLIP_EXEMPT = [".sr-only", ".tc-news-text"];

/** A finding while it is still an element: the public shape below carries only text, so the
 *  sweep can merge two looks at the same node without guessing from its label. */
type ClipFinding = { node: HTMLElement; text: string; overflow: [number, number]; announced: boolean };

/** A finding as it is reported: a path that names one element, not just its kind. */
type Clip = { where: string; text: string; overflow: [number, number] };

/** A path from a laid-out ancestor down to the element, two classes per step and
 *  `:nth-of-type` wherever siblings share the tag. `div.tc-card.tc-dead-card` alone is not an
 *  identity — two readouts of the same kind would read as one element — so the path has to say
 *  which one it is. Four steps is enough to be unique in this chrome and short enough to read. */
function pathOf(el: HTMLElement) {
  const parts: string[] = [];
  let node: HTMLElement | null = el;
  while (node && node !== document.body && parts.length < 4) {
    const current: HTMLElement = node;
    const tag = current.tagName;
    const classes = [...current.classList].filter((name) => !name.startsWith("is-")).slice(0, 2);
    const siblings = current.parentElement
      ? [...current.parentElement.children].filter((child) => child.tagName === tag)
      : [];
    const nth = siblings.length > 1 ? `:nth-of-type(${siblings.indexOf(current) + 1})` : "";
    parts.unshift(`${tag.toLowerCase()}${classes.map((name) => `.${name}`).join("")}${nth}`);
    node = current.parentElement;
  }
  return `${node && node !== document.body ? "… > " : ""}${parts.join(" > ")}`;
}

/** Identical paths belong to identical-looking siblings: number them in document order so each
 *  element keeps one line of its own. */
function labelFindings(nodes: HTMLElement[]) {
  const paths = nodes.map(pathOf);
  const totals = new Map<string, number>();
  for (const path of paths) totals.set(path, (totals.get(path) ?? 0) + 1);
  const numbered = new Map<string, number>();
  return paths.map((path) => {
    if ((totals.get(path) ?? 0) === 1) return path;
    const n = (numbered.get(path) ?? 0) + 1;
    numbered.set(path, n);
    return `${path} [${n}]`;
  });
}

/** Every element whose own text is wider or taller than the box that draws it, measured from
 *  the scroll box so it reflects the real layout rather than an assumed one. Only the element
 *  that draws the text is looked at — a wrapper's scroll box says nothing about the glyphs
 *  inside it — and a label that ends in an ellipsis is marked as announced instead of being
 *  reported as a failure. One finding per element. */
function scanClips(): ClipFinding[] {
  const found: ClipFinding[] = [];
  for (const node of document.querySelectorAll("body *")) {
    if (!(node instanceof HTMLElement)) continue;
    if (CLIP_EXEMPT.some((selector) => node.matches(selector) || node.closest(selector))) continue;
    const drawsText = [...node.childNodes].some(
      (child) => child.nodeType === Node.TEXT_NODE && (child.textContent ?? "").trim().length > 0,
    );
    if (!drawsText || node.getClientRects().length === 0) continue;
    const style = getComputedStyle(node);
    const dx = style.overflowX === "visible" ? 0 : node.scrollWidth - node.clientWidth;
    const dy = style.overflowY === "visible" ? 0 : node.scrollHeight - node.clientHeight;
    if (dx <= 1 && dy <= 1) continue;
    found.push({
      node,
      text: (node.textContent ?? "").trim().slice(0, 40),
      overflow: [dx, dy],
      // An ellipsis is the element telling the reader that it is shorter than its text; a clip
      // with no such marker is the one that hides a number without saying so.
      announced: style.textOverflow === "ellipsis",
    });
  }
  return found;
}

/** Findings named by their path, in the order given. */
function nameFindings(found: ClipFinding[]): Clip[] {
  const labels = labelFindings(found.map((finding) => finding.node));
  return found.map((finding, i) => ({ where: labels[i], text: finding.text, overflow: finding.overflow }));
}

/** The chrome at every swept width, by narrowing the shell exactly as the clip and tooltip
 *  sweeps do. The theatre folds its readouts into their narrow arrangement by the width of the
 *  composition (a container query on `.theatre`), not the window's, so this is what makes that
 *  arrangement checkable from one window: a collision that only appears at 1024 shows up here
 *  instead of needing a window resize.
 *
 *  A width is not a window: `@media` rules still measure the real one, so above 1024 the classic
 *  layout keeps its narrow-window branches — narrowed to 1600 in a 1024 window it puts the rail
 *  at 360px where a real 1600 window gives 396px. Each row carries the breakpoints it crossed
 *  (`media`) and the sweep answers `emulated`, so a green row is read for what it measured. The
 *  theatre comes out identical, because its readouts fold by a container query. */
export async function auditChromeSweep(widths: number[] = SWEEP_WIDTHS) {
  const at = [innerWidth, innerHeight] as [number, number];
  const rows: { width: number; layout: string; area: number; collisions: string[]; fails: string[]; pass: boolean; media: string[] }[] = [];
  const fails: string[] = [];
  const notes: string[] = [];
  const breaks = viewportBreaks();
  const ran = await inNarrowedShell(widths, async (width) => {
    await settle(1);
    const one = audit();
    for (const fail of one.fails) fails.push(`${width}: ${fail}`);
    for (const pair of one.collisions) fails.push(`${width}: ${pair} overlap`);
    const media = crossingsAt(width, breaks);
    if (media.length > 0) {
      notes.push(`${width}: laid out in a ${innerWidth}px window; ${media.join(", ")} answered for the window, not this width`);
    }
    rows.push({
      width,
      layout: one.layout,
      area: one.boxes.area?.w ?? 0,
      collisions: one.collisions,
      fails: one.fails,
      pass: one.pass,
      media,
    });
  });
  if (!ran) return { at, widths, rows, notes, emulated: false, fails: ["chrome: no screen to measure"], pass: false };
  return { at, widths, rows, notes, emulated: rows.some((row) => row.media.length > 0), fails, pass: fails.length === 0 };
}

/** The clipped labels of the screen as it stands, one line per element. */
export function auditClips() {
  const found = scanClips();
  const clips = nameFindings(found.filter((finding) => !finding.announced));
  const truncated = nameFindings(found.filter((finding) => finding.announced));
  return { at: [innerWidth, innerHeight] as [number, number], clips, truncated, pass: clips.length === 0 };
}

type ClippedAt = Clip & { widths: number[] };

/** The same scan at every swept width, merged per element: a readout that fits at 1440 can
 *  still be cut off at 1024, and that one element should read as one finding with the widths
 *  it breaks at — not as the same finding repeated for every width. The shell is narrowed
 *  exactly as in the tooltip sweep; reading the scroll box forces the reflow itself, so no
 *  frame has to pass between widths. */
export async function auditClipSweep(widths: number[] = SWEEP_WIDTHS) {
  const at = [innerWidth, innerHeight] as [number, number];
  const merged = new Map<HTMLElement, { text: string; overflow: [number, number]; widths: number[]; announced: boolean }>();
  const breaks = viewportBreaks();
  const emulated = widths.filter((width) => crossingsAt(width, breaks).length > 0);
  const notes =
    emulated.length > 0
      ? [`${emulated.join(", ")}: laid out in a ${innerWidth}px window; width media queries answered for the window`]
      : [];
  const ran = await inNarrowedShell(widths, (width) => {
    for (const finding of scanClips()) {
      const seen = merged.get(finding.node);
      if (!seen) {
        merged.set(finding.node, {
          text: finding.text,
          overflow: finding.overflow,
          widths: [width],
          announced: finding.announced,
        });
        continue;
      }
      if (!seen.widths.includes(width)) seen.widths.push(width);
      // The widest overflow of the widths it does clip at: the worst it gets, not the first.
      seen.overflow = [Math.max(seen.overflow[0], finding.overflow[0]), Math.max(seen.overflow[1], finding.overflow[1])];
    }
  });
  if (!ran) {
    return { at, widths, clips: [] as ClippedAt[], truncated: [] as ClippedAt[], notes, emulated: emulated.length > 0, reason: "clips: no screen to measure", pass: false };
  }
  const nodes = [...merged.keys()];
  const labels = labelFindings(nodes);
  const rows = nodes.map((node, i) => ({ where: labels[i], ...merged.get(node)! }));
  const asClip = ({ where, text, overflow, widths: at }: (typeof rows)[number]): ClippedAt => ({ where, text, overflow, widths: at });
  const clips = rows.filter((row) => !row.announced).map(asClip);
  const truncated = rows.filter((row) => row.announced).map(asClip);
  return { at, widths, clips, truncated, notes, emulated: emulated.length > 0, pass: clips.length === 0 };
}

const TIP_SIDES = ["left", "right", "top", "bottom"] as const;

type TipSweep = {
  width: number;
  /** The viewport breakpoints this width crosses: the composition is real, but the media
   *  queries in it answered for the window, so a row is not a measurement of a window this wide. */
  media: string[];
  /** The tightest gap between a plate's bottom and any region's bounding-box centre, or null when
   *  nothing was measured. A reading, not a verdict: the plate is anchored on the region's own
   *  tip point, which for an archipelago or a long crescent can sit far from the middle of its
   *  box — a negative figure there is the region's shape, not the plate sitting on it. What it is
   *  good for is the trend: the clamp pushing plates back down shows up here first. */
  cover: number | null;
  /** The tightest figures contrast on any plate at this width, or null when it could not be read. */
  contrast: number | null;
  /** The tightest room between a plate's text and the thing painted over it, or null when nothing
   *  covers it: the headroom a longer name or a wider count would eat. */
  clearance: number | null;
  map: number;
  rows: number[];
  /** Narrowest plate, widest plate, tallest plate at this width. */
  plate: [number, number, number];
  /** The tightest room any region had, per side: text inside its plate, plate inside the frame. */
  slack: { text: Slack; frame: Slack };
  /** Per layer: the tightest of its four sides, the floor it should hold at this width, and the
   *  distance between them. A negative drift is that layer closing in, whatever the absolute
   *  number is. */
  tightest: { text: LayerSide; frame: LayerSide };
  floor: { text: number; frame: number };
  drift: { text: number; frame: number };
  warn: boolean;
  regions: number;
  /** Regions whose plate sits partly under something painted over the map, with the px² of text
   *  it costs. Paint only: a transparent layout box is not coverage. A plate is drawn below the
   *  theatre's chrome band when it would land in it, so a line here is a card hanging deeper than
   *  the band — and only the lines whose `area` reaches `INK_AREA` fail. */
  under: string[];
  /** How many regions produced a reading at this width. Zero means the numbers above are
   *  placeholders and the width failed: nothing was drawn to measure. */
  measured: number;
  pass: boolean;
};

const DRIFT_KEY = "uiAudit.tips.v1";

/** Where each width's tightest margin sat the last time this browser swept. A floor catches the
 *  last step; a margin that slides a little on every run only reaches a floor once it is already
 *  a problem, and this is what shows it on the way there. */
/** `open` is the theatre, with a full-bleed map; `classic` is the panelled layout. The plate's
 *  floors differ between them, so the layout is part of what a reading means. */
function layoutOf() {
  return document.querySelector(".game")?.classList.contains("game-open") ? "open" : "classic";
}

function driftSinceLast(swept: TipSweep[]) {
  const layout = layoutOf();
  let before: Record<string, { text: number; frame: number; map: number; layout: string }> = {};
  try {
    before = JSON.parse(localStorage.getItem(DRIFT_KEY) ?? "{}") as typeof before;
  } catch {
    before = {};
  }
  const drift = swept.flatMap((row) => {
    const was = before[String(row.width)];
    // Only against a row drawn at the same map width in the same layout: the floor follows the
    // map, and the theatre's full-bleed map gives the plate more room than the panel does, so a
    // run in another window or layout is a different measurement, not a regression. Without this,
    // opening the preview in a smaller pane read as a 19px collapse at 1200, and switching layout
    // as a 23px gain.
    return was && was.map === row.map && was.layout === layout
      ? [{ width: row.width, text: round(row.tightest.text.px - was.text), frame: round(row.tightest.frame.px - was.frame) }]
      : [];
  });
  try {
    // Merged, not replaced: a sweep of two widths must not throw away the baseline for the other
    // six, or every full sweep is compared against the one before it and nothing older survives.
    localStorage.setItem(
      DRIFT_KEY,
      JSON.stringify({
        ...before,
        ...Object.fromEntries(
          swept.map((row) => [
            String(row.width),
            { text: row.tightest.text.px, frame: row.tightest.frame.px, map: row.map, layout },
          ]),
        ),
      }),
    );
  } catch {
    // Private mode or a full store: the drift is a convenience, not a verdict.
  }
  return drift;
}

/** The speed chips both bars draw, in one order: 0 pauses, 1–3 are ×1–×3. */
function speedChips() {
  return [...document.querySelectorAll<HTMLButtonElement>(".speed-btn")];
}

/** Every region at every width: the tooltip is the one label read while pointing at the map,
 *  so it is checked where it is easiest to break — a narrow map, a resized one, and the width
 *  where the figures stop sharing a line. The clock is parked for the duration and put back
 *  afterwards: a run that ends mid-sweep flips the layout and takes the map with it, and a
 *  measurement that depends on the caller remembering to pause is a measurement that fails
 *  eventually. */
export async function auditTooltips(widths: number[] = TIP_WIDTHS) {
  // The screen's own root, whichever screen is up: narrowing it reflows the whole composition,
  // so the map reports the width it would have had in a window this wide and the tooltip's
  // observer follows it. (The theatre's readouts fold by their composition's width rather than
  // the window's — see `auditChromeSweep` — so the narrow arrangement is measured here too; the
  // map widths that come out still span every width the game can draw, 440px and narrower
  // included, which is the stricter case for the plate.)
  const at = [innerWidth, innerHeight] as [number, number];
  const swept: TipSweep[] = [];
  const fails: string[] = [];
  const warnings: string[] = [];
  const inconclusive: string[] = [];
  const notes: string[] = [];
  const breaks = viewportBreaks();
  const idle = {
    at,
    widths: swept,
    fails,
    warnings,
    inconclusive,
    notes,
    warn: false,
    pass: true,
    skipped: null as string | null,
    emulated: false,
    drift: [] as { width: number; text: number; frame: number }[],
    clock: { before: -1, after: -1, restored: false },
  };
  if (!shellRoot()) return { ...idle, fails: ["tooltip: no screen to measure"], pass: false };
  // A screen with no flat map — the setup screen — has nothing to measure here, and that is not a
  // failure of the screen: its chrome is judged by the other sweeps.
  if (!document.querySelector(".map-svg path[aria-label]")) {
    return { ...idle, skipped: "no flat map on screen", notes: ["no flat map on screen; nothing to sweep"] };
  }

  // Park the clock before the first width is drawn: a day that ticks over during the sweep can
  // end the run, and the end takes the map's composition with it. A screen with no speed row at
  // all (the setup screen) has no clock to park. A row with no lit chip has a clock but no way to
  // say what it was: it is parked all the same — a sweep that runs a live clock is the failure
  // this exists to prevent — and reported as unrestorable rather than left ticking.
  const chips = speedChips();
  const wasSpeed = chips.findIndex((chip) => chip.getAttribute("aria-pressed") === "true");
  if (chips.length > 0 && wasSpeed !== 0) {
    chips[0].click();
    await settle(4);
  }
  let clockAfter = wasSpeed;

  try {
    await inNarrowedShell(widths, async (width) => {
      await settle(4);
      // Queried per width rather than once for the sweep: switching layout (the theatre) replaces
      // the map's nodes, and a React handler never sees an event on a detached node — which reads
      // as "no tooltip" even though the plate is drawing perfectly well.
      const paths = [...document.querySelectorAll<SVGPathElement>(".map-svg path[aria-label]")];
      let pass = true;
      let map = 0;
      let scale = 1;
      let baseMap = 0;
      let baseScale = 0;
      let misses = 0;
      const plates: [number, number][] = [];
      const rowCounts: number[] = [];
      const under: string[] = [];
      let cover: number | null = null;
      let contrast: number | null = null;
      let clearance: number | null = null;
      const tightest = { text: [Infinity, Infinity, Infinity, Infinity], frame: [Infinity, Infinity, Infinity, Infinity] } as Record<keyof TipSweep["slack"], Slack>;
      for (const path of paths) {
        if (!path.isConnected) {
          fails.push(`${width}: the map was replaced mid-sweep; sweep a screen that stays put`);
          pass = false;
          break;
        }
        const label = (path.getAttribute("aria-label") ?? "").split(":")[0];
        path.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
        await settle(2);
        // A hover React never saw is not a missing tooltip: wait for the plate to name this
        // region, and give a miss one more try before believing it.
        if (!(await until(() => tipName() === label, 12))) {
          path.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
          await settle(1);
          path.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
          await until(() => tipName() === label, 12);
        }
        let tip = readTip();
        // A plate measured one commit early can still carry its previous width; a reading that
        // fails once is taken again after the observer has run before it is reported.
        if (tip && (Math.min(...tip.textSlack) < 0.6 || Math.min(...tip.frameSlack) < -0.5)) {
          await settle(6);
          tip = readTip();
        }
        if (!tip) {
          // One region that did not take the hover, twice, is not evidence of a defect; a run of
          // them means nothing is drawing tooltips at all, and then one line says more than
          // thirty-four of them.
          misses += 1;
          inconclusive.push(`${width}/${label}: no tooltip after a retry`);
          if (misses === 3) {
            fails.push(`${width}: only ${plates.length} of ${paths.length} regions drew a tooltip; stopping this width`);
            pass = false;
            break;
          }
          continue;
        }
        misses = 0;
        if (plates.length === 0) {
          baseMap = tip.map;
          baseScale = tip.scale;
        } else if (Math.abs(tip.map - baseMap) > 1 || Math.abs(tip.scale - baseScale) > 0.002) {
          // The screen changed under the sweep: the run ended and the layout flipped, or the
          // window moved. Margins from two different compositions cannot be compared, so this
          // width is reported as unusable instead of being folded into a verdict.
          fails.push(
            `${width}: the screen changed mid-sweep (map ${baseMap}px → ${tip.map}px); sweep a screen that stays put`,
          );
          pass = false;
          break;
        }
        map = tip.map;
        scale = tip.scale;
        plates.push(tip.plate);
        rowCounts.push(tip.rows);
        if (tip.under) under.push(`${(tip.region || "region").split(":")[0]} ${tip.under}`);
        // The plate floats above the region it names. When the frame's clamp pushes it back
        // down, the next pixel of plate height lands it on the region itself — which is the
        // trade a fix for a plate under the chrome would be making, so it is measured.
        if (tip.contrast.figures > 0) {
          contrast = contrast === null ? tip.contrast.figures : Math.min(contrast, tip.contrast.figures);
          // 4.5 is the floor for text this size: under it the figures take effort to read, whatever
          // the margins say.
          if (tip.contrast.figures < 4.5) {
            warnings.push(`${width}/${tip.region}: figures contrast ${tip.contrast.figures}:1`);
          }
        }
        // A covered letter is a defect; a covered corner of padding is not. The finding says
        // which it is, and only ink is a failure.
        if (tip.ink) {
          fails.push(`${width}/${tip.region}: ${tip.inkArea}px² of the plate's text is painted over`);
          pass = false;
        }
        if (tip.clearance !== null) clearance = clearance === null ? tip.clearance : Math.min(clearance, tip.clearance);
        const region = path.getBoundingClientRect();
        const gap = round(region.top + region.height / 2 - tip.bottom);
        cover = cover === null ? gap : Math.min(cover, gap);
        for (const layer of ["text", "frame"] as const) {
          tip[`${layer}Slack` as const].forEach((px, side) => {
            tightest[layer][side] = Math.min(tightest[layer][side], px);
          });
        }
        const textOutside = Math.min(...tip.textSlack);
        const frameOutside = Math.min(...tip.frameSlack);
        if (textOutside < 0.6) {
          fails.push(`${width}/${tip.region}: text ${textOutside}px inside the plate`);
          pass = false;
        }
        if (frameOutside < -0.5) {
          fails.push(`${width}/${tip.region}: plate ${frameOutside}px outside the frame`);
          pass = false;
        }
      }
      const measured = plates.length;
      if (measured === 0) {
        // Two different screens look the same from here: a map with nothing hovering it, and no
        // flat map at all. The line should say which one was found.
        fails.push(
          paths.length === 0
            ? `${width}: no flat map on screen at this width`
            : `${width}: no tooltip was drawn`,
        );
        pass = false;
      }
      const tight = measured > 0 ? tightestByLayer(tightest) : { text: { side: 0, px: 0 }, frame: { side: 0, px: 0 } };
      const floor = tipFloors(scale);
      const drift = {
        text: measured > 0 ? round(tight.text.px - floor.text) : 0,
        frame: measured > 0 ? round(tight.frame.px - floor.frame) : 0,
      };
      const warn = measured > 0 && (drift.text < -TIP_DRIFT_PX || drift.frame < -TIP_DRIFT_PX);
      if (warn) {
        for (const layer of ["text", "frame"] as const) {
          if (drift[layer] >= -TIP_DRIFT_PX) continue;
          warnings.push(
            `${width}: ${layer} ${TIP_SIDES[tight[layer].side]} ${tight[layer].px}px, ${Math.abs(drift[layer])}px under its ${floor[layer]}px floor`,
          );
        }
      }
      swept.push({
        width,
        media: crossingsAt(width, breaks),
        cover,
        contrast,
        clearance,
        map,
        rows: [Math.min(...rowCounts), Math.max(...rowCounts)],
        plate: [
          Math.min(...plates.map((p) => p[0])),
          Math.max(...plates.map((p) => p[0])),
          Math.max(...plates.map((p) => p[1])),
        ],
        slack: tightest,
        tightest: tight,
        floor,
        drift,
        warn,
        regions: paths.length,
        under,
        measured,
        pass,
      });
    });
  } finally {
    // The sweep leaves the last region open; close it so an audit does not change what is seen.
    for (const path of document.querySelectorAll(".map-svg path[aria-label]")) {
      path.dispatchEvent(new MouseEvent("mouseout", { bubbles: true }));
    }
    // The clock goes back to the speed it was found at, not to a guessed default: a paused run
    // stays paused, and a running one resumes. With no chip lit there is nothing to go back to,
    // so the clock stays parked and `clock.restored` reports that.
    if (wasSpeed > 0) speedChips()[wasSpeed]?.click();
    await settle(2);
    clockAfter = speedChips().findIndex((chip) => chip.getAttribute("aria-pressed") === "true");
  }

  return {
    ...idle,
    warn: warnings.length > 0,
    pass: fails.length === 0,
    emulated: swept.some((row) => row.media.length > 0),
    drift: driftSinceLast(swept),
    /** Which speed chip was lit before the sweep, which one is lit after it, and whether the
     *  speed it found could be put back. `before: -1` is a screen that showed no lit chip (or no
     *  speed row at all); the clock is parked anyway, and `restored: false` says the speed it was
     *  running at is unknown, so the game is handed back paused. */
    clock: { before: wasSpeed, after: clockAfter, restored: wasSpeed >= 0 && clockAfter === wasSpeed },
  };
}

/** The two widths that catch most of it, for a run between changes. */
export const QUICK_WIDTHS = [1024, 1200];

/** Findings a human has looked at and accepted, with the reason they are not defects. Each entry
 *  names the place (`where`) and the kind of fault (`what`), so accepting one cannot hide a
 *  different fault at the same width and region. Empty today: the entry it held — a theatre card
 *  over a plate's padding at 1024×640 — was resolved by drawing the plate below the chrome band
 *  instead, and retired rather than kept. */
const ACCEPTED: Known[] = [];

/** One call, one verdict: the chrome's rectangles and collisions (at the window and at every
 *  swept width), the text that no longer fits its box, and — when asked, since it takes about
 *  25 seconds — the tooltip sweep. The tooltip pass runs last because it re-sizes the shell,
 *  parks the clock and moves the hover while it works. `quick` narrows every sweep to two
 *  widths, which is what a run between edits can afford. */
export async function auditAll(options: { tooltips?: boolean; widths?: number[]; quick?: boolean } = {}) {
  const widths = options.widths ?? (options.quick ? QUICK_WIDTHS : SWEEP_WIDTHS);
  const chrome = audit();
  const chromeSweep = await auditChromeSweep(widths);
  const clips = await auditClipSweep(widths);
  const tips = options.tooltips ? await auditTooltips(widths) : null;
  // Only lines that fail a run, never warnings or readings: an accepted warning would vanish from
  // the record, and an accepted under-line is padding that was never a failure.
  const findings = [
    ...chromeSweep.fails,
    ...clips.clips.map((clip) => `${clip.where}: ${clip.text}`),
    ...(tips?.fails ?? []),
  ];
  const { accepted, fresh } = splitKnown(findings, ACCEPTED);
  return {
    at: chrome.at,
    layout: chrome.layout,
    widths,
    chrome,
    chromeSweep,
    clips,
    tips,
    notes: [...chromeSweep.notes, ...clips.notes, ...(tips?.notes ?? [])],
    emulated: chromeSweep.emulated || clips.emulated || (tips?.emulated ?? false),
    inconclusive: tips?.inconclusive ?? [],
    drift: tips?.drift ?? [],
    skipped: tips?.skipped ?? null,
    known: accepted,
    fresh,
    warnings: tips?.warnings ?? [],
    warn: (tips?.warnings.length ?? 0) > 0,
    // A finding a human has already judged does not fail the run again: the verdict is about what
    // is new, which is the only thing that can be a regression. The sweeps' own verdicts are
    // already folded into `findings`, so a failed sweep fails this through `fresh` alone.
    pass: chrome.pass && clips.pass && fresh.length === 0,
  };
}

/** One deliberate breakage, and what the audit is expected to say about it. */
type SelfCheck = { name: string; expected: string; found: string; pass: boolean };

/** Breaks the screen on purpose and checks that the sweeps still see it. A sweep that has gone
 *  blind prints green exactly like a healthy one — the corner that slid under a card without
 *  being sampled is that failure mode — so the tool has to be able to show that it can still
 *  fail. Every check puts the screen back in a `finally`, its injected style included. */
export async function selfTest(options: { only?: string[] } = {}) {
  const checks: SelfCheck[] = [];
  // A full run costs five sweeps and outruns a console's ten-second budget, so each check can be
  // asked for on its own: `__uiSelfTest({ only: ["paintedWrapper"] })`.
  const want = (name: string) => !options.only || options.only.includes(name);
  const note = (name: string, expected: string, found: string, pass: boolean) => {
    checks.push({ name, expected, found, pass });
  };
  const withStyle = async (css: string, run: () => Promise<void> | void) => {
    const style = document.createElement("style");
    style.textContent = css;
    document.head.append(style);
    await settle(2);
    try {
      await run();
    } finally {
      style.remove();
      await settle(2);
    }
  };

  if (document.querySelector(".tc-tl")) {
    if (want("offwindow")) await withStyle(".tc-br { right: -40px !important; }", () => {
      const found = audit().fails.find((fail) => fail.startsWith("offwindow"));
      note("offwindow", "br reported outside the window", found ?? "(nothing)", !!found);
    });
    if (want("collision")) await withStyle(".theatre-toggles { left: 20% !important; }", () => {
      const found = audit().collisions.find((pair) => pair.includes("toggles"));
      note("collision", "toggles×tl reported", found ?? "(nothing)", !!found);
    });
    // A block of the reader's own, rather than a corner card: the cards' insets are window-based
    // and their corner is open water in a narrowed shell, so placing the probe there tested the
    // layout instead of the reader. Full-window and painted, every plate samples it — and its
    // transparent twin must report nothing, because a layout box is not coverage.
    const overlay = async (background: string, run: () => Promise<void>) => {
      const block = document.createElement("div");
      block.style.cssText = `position:fixed;inset:0;z-index:9;pointer-events:auto;background:${background}`;
      document.body.append(block);
      try {
        return await run();
      } finally {
        block.remove();
      }
    };
    if (want("paintedWrapper"))
      await overlay("rgba(255,0,0,0.5)", async () => {
        const run = await auditTooltips([1200]);
        const found = run.widths.flatMap((row) => row.under)[0];
        note("paintedWrapper", "a plate under a painted block is reported", found ?? (run.skipped ?? "(nothing)"), !!found);
      });
    if (want("clearWrapper"))
      await overlay("rgba(255,0,0,0)", async () => {
        const run = await auditTooltips([1200]);
        const found = run.widths.flatMap((row) => row.under)[0];
        note("clearWrapper", "no under-line for a transparent block", found ?? "(nothing)", !found);
      });
  }

  const shell = shellRoot();
  if (shell && want("clip")) {
    const probe = document.createElement("div");
    probe.textContent = "W".repeat(40);
    probe.style.cssText = "position:absolute;left:0;top:0;width:40px;overflow:hidden;white-space:nowrap;font:12px sans-serif";
    shell.append(probe);
    await settle(2);
    const found = auditClips().clips.some((clip) => clip.text.includes("WWWW"));
    probe.remove();
    await settle(2);
    note("clip", "a label that cannot fit its box", found ? "reported" : "(nothing)", found);
  }

  if (document.querySelector(".map-svg path[aria-label]")) {
    if (want("contrast")) await withStyle(".map-tip-line { fill: #0b1418 !important; }", async () => {
      const run = await auditTooltips([1024]);
      const found = run.warnings.find((line) => line.includes("contrast"));
      note("contrast", "a contrast warning at 1024", found ?? "(nothing)", !!found);
    });
    if (want("tipMargin")) await withStyle(".map-tip-name { font-size: 12px !important; }", async () => {
      const run = await auditTooltips([1440]);
      const found = run.warnings.length > 0 || run.fails.length > 0;
      note("tipMargin", "a warning or a failure at 1440", found ? (run.warnings[0] ?? run.fails[0]) : "(nothing)", found);
    });
  }

  return {
    at: [innerWidth, innerHeight] as [number, number],
    checks,
    pass: checks.every((check) => check.pass),
  };
}

/** Window heights worth measuring: a small laptop, 720p, the height this preview uses, and two
 *  desks. The map is letterboxed inside its frame, so the tooltip's scale and the theatre's fixed
 *  cards move with the height — a width sweep cannot see any of that. */
export const HEIGHT_STEPS = [640, 720, 780, 900, 1080];

/** The same screen at other window heights, emulated by shortening the screen's root. `vh` units
 *  still measure the real window, which the notes say rather than pretending otherwise. */
export async function auditHeights(heights: number[] = HEIGHT_STEPS, options: { tips?: boolean } = {}) {
  const at = [innerWidth, innerHeight] as [number, number];
  const rows: { height: number; layout: string; area: number; collisions: string[]; fails: string[]; pass: boolean }[] = [];
  const tips: { height: number; text: number; frame: number; floor: number; under: string[]; pass: boolean }[] = [];
  const fails: string[] = [];
  const notes = ["emulated height: the root is shortened, so `vh` units keep the window's height"];
  const ran = await inResizedShell("height", heights, async (height) => {
    await settle(1);
    const one = audit({ emulated: true });
    for (const fail of one.fails) fails.push(`${height}: ${fail}`);
    for (const note of one.notes) notes.push(`${height}: ${note}`);
    for (const pair of one.collisions) fails.push(`${height}: ${pair} overlap`);
    if (options.tips && document.querySelector(".map-svg path[aria-label]")) {
      const run = await auditTooltips([innerWidth]);
      const row = run.widths[0];
      if (row) {
        tips.push({ height, text: row.tightest.text.px, frame: row.tightest.frame.px, floor: row.floor.frame, under: row.under, pass: row.pass });
      }
      for (const fail of run.fails) fails.push(`${height}: ${fail}`);
      for (const warning of run.warnings) fails.push(`${height}: ${warning}`);
    }
    rows.push({
      height,
      layout: one.layout,
      area: one.boxes.area?.w ?? 0,
      collisions: one.collisions,
      fails: one.fails,
      pass: one.pass,
    });
  });
  if (!ran) return { at, heights, rows, tips, notes, emulated: true, fails: ["heights: no screen to measure"], pass: false };
  return { at, heights, rows, tips, notes, emulated: true, fails, pass: fails.length === 0 };
}

/** Overlaps that exist only while the layout is changing. A switch moves every readout at once,
 *  and a cluster that reflows can cover a plate for a few frames — which no end-state measurement
 *  sees, and which is exactly what a player watches when they press the button. */
export async function auditTransition() {
  const at = [innerWidth, innerHeight] as [number, number];
  const frames = 24;
  const control = document.querySelector<HTMLElement>(".layout-switch");
  // No switch on screen (the setup): nothing to watch, and nothing to report as a pass either —
  // the caller gets an empty list and the shift in `transient`.
  if (!control) return { at, frames, transient: [] as string[], pass: true, switched: false };
  // At an emulated moment the off-window check is withheld (bottom-anchored chrome follows its
  // container), so a mid-flight animation is judged on overlaps and failures only.
  const now = () => {
    const one = audit({ emulated: true });
    return [...one.collisions.map((pair) => `${pair} overlap`), ...one.fails];
  };
  const before = new Set(now());
  const seen = new Set<string>();
  control.click();
  for (let i = 0; i < frames; i += 1) {
    await settle(1);
    for (const line of now()) seen.add(line);
  }
  await settle(6);
  const after = new Set(now());
  const transient = [...seen].filter((line) => !before.has(line) && !after.has(line));
  return { at, frames, transient, pass: transient.length === 0, switched: true };
}

/** Everything one run found, in one pasteable block: the console hands back objects, and a report
 *  is what goes into a commit message or a bug. */
export function report(run: Awaited<ReturnType<typeof auditAll>>) {
  const lines = [
    `ui audit ${run.at[0]}×${run.at[1]} (${run.layout}), widths ${run.widths.join(", ")}${run.emulated ? " — emulated" : ""}`,
    `chrome ${run.chrome.pass ? "ok" : "FAIL"} · clips ${run.clips.pass ? "ok" : "FAIL"} · tooltips ${run.tips ? (run.tips.pass ? "ok" : "FAIL") : "not run"}${run.skipped ? ` · skipped: ${run.skipped}` : ""}`,
  ];
  const add = (title: string, list: string[]) => {
    if (list.length > 0) lines.push(`${title}:`, ...list.map((line) => `  ${line}`));
  };
  add("new", run.fresh);
  add("known", run.known.map((entry) => `${entry.line} — ${entry.reason}`));
  add("inconclusive", run.inconclusive);
  add("drift", run.drift.map((row) => `${row.width}: text ${row.text >= 0 ? "+" : ""}${row.text}, frame ${row.frame >= 0 ? "+" : ""}${row.frame}`));
  add("notes", run.notes);
  return lines.join("\n");
}

export function installAudit() {
  const w = window as unknown as Record<string, unknown>;
  w.__uiAudit = audit;
  w.__uiChromeSweep = auditChromeSweep;
  w.__uiAuditClips = auditClips;
  w.__uiClipSweep = auditClipSweep;
  w.__uiAuditAll = auditAll;
  w.__uiTooltips = auditTooltips;
  w.__uiSelfTest = selfTest;
  w.__uiHeights = auditHeights;
  w.__uiHeightSteps = HEIGHT_STEPS;
  w.__uiTransition = auditTransition;
  w.__uiReport = report;
  w.__uiSweepWidths = SWEEP_WIDTHS;
  w.__uiTipWidths = TIP_WIDTHS;
  w.__uiQuickWidths = QUICK_WIDTHS;
}
