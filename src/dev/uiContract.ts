/**
 * The data-driven UI contract engine.
 *
 * The requirements live in `ui-contract.json` at the project root: every screen, its fixture
 * path, its checks, the file and selector a failure belongs to, and the exact CSS that repairs
 * it. This module only knows how to measure a `kind` against the live DOM, so the browser
 * toolbar, the headless gate and a human reading the JSON cannot disagree about what "the tree
 * is wide enough" means.
 *
 * A check is a sentence, the rectangles behind it and a repair. Checks whose subject is not on
 * the current screen say so (`skipped`) instead of passing by accident: a skip is not evidence.
 * A screen can mount in either shell — `classic` is the panelled stage with its rail, `open` is
 * the theatre with a full-bleed map and no rail at all — so a check whose subject belongs to one
 * shell is skipped in the other (`skipIn`) rather than reported as a misplaced element.
 */

import contractJson from "../../ui-contract.json";

export type ScreenId = "start" | "world-pathogen" | "world-cure" | "lab" | "end" | "unknown";

export interface Declaration {
  property: string;
  value: string;
}

export interface ApplyDef {
  selector: string;
  declarations: Declaration[];
}

export interface CheckDef {
  id: string;
  kind: string;
  label: string;
  file: string;
  fix: string;
  selector?: string;
  selectors?: string[];
  pattern?: string;
  parent?: string;
  parentOpen?: string;
  other?: string;
  map?: string;
  card?: string;
  cta?: string;
  min?: number;
  value?: number;
  tolerance?: number;
  minSpacing?: number;
  maxOverlaps?: number;
  minRadius?: number;
  minPadding?: number;
  minFontSize?: number;
  minHeight?: number;
  enabled?: boolean;
  /** The shell that draws this check's subject; in the other shell it is not applicable. */
  skipIn?: "open" | "classic";
  skipReason?: string;
  apply?: ApplyDef;
}

export interface ScreenDef {
  label: string;
  path: string;
  wait: string;
  checks: CheckDef[];
}

export interface Contract {
  version: number;
  viewport: { width: number; height: number };
  palette: Record<string, string>;
  global: CheckDef[];
  screens: Record<Exclude<ScreenId, "unknown">, ScreenDef>;
}

const CONTRACT = contractJson as unknown as Contract;

export function contractScreenIds(): Array<Exclude<ScreenId, "unknown">> {
  return Object.keys(CONTRACT.screens) as Array<Exclude<ScreenId, "unknown">>;
}

export function screenLabel(screen: ScreenId) {
  if (screen === "unknown") return "Unknown";
  return CONTRACT.screens[screen]?.label ?? screen;
}

export interface UiRect {
  x: number;
  y: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

export interface UiBox {
  selector: string;
  found: boolean;
  visible: boolean;
  tag: string;
  classes: string;
  text: string;
  rect: UiRect | null;
  style: Record<string, string>;
}

export interface UiCheck {
  id: string;
  label: string;
  pass: boolean;
  skipped?: boolean;
  detail: string;
  file: string;
  selector: string;
  current: string;
  expected: string;
  fix: string;
  apply?: ApplyDef;
}

export interface UiReport {
  tool: "ui-inspector";
  version: 1;
  contractVersion: number;
  capturedAt: string;
  screen: ScreenId;
  route: { url: string; pathname: string; search: string; hash: string };
  viewport: { width: number; height: number; dpr: number };
  layout: "classic" | "open";
  boxes: UiBox[];
  checks: UiCheck[];
  fails: string[];
  pass: boolean;
  summary: { total: number; passed: number; failed: number; skipped: number };
  structure: { html: string; css: string };
}

export interface UiFix {
  id: string;
  label: string;
  file: string;
  selector: string;
  current: string;
  expected: string;
  fix: string;
  apply?: ApplyDef;
}

const BOXES: Record<ScreenId, string[]> = {
  start: [
    ".start",
    ".start-stage",
    ".setup-panel",
    ".start-title",
    ".setup-map",
    ".setup-map .map-svg",
    ".setup-actions .begin-btn",
  ],
  "world-pathogen": [
    ".hud",
    ".stage",
    ".map-area",
    ".map-svg",
    ".map-satellite",
    ".map-legend",
    ".sidebar",
    ".side-tabs",
    ".side-body",
    ".op-card",
    ".world-summary",
    ".ticker",
  ],
  "world-cure": [
    ".hud",
    ".stage",
    ".map-area",
    ".map-svg",
    ".map-satellite",
    ".map-legend",
    ".sidebar",
    ".side-tabs",
    ".side-body",
    ".op-card",
    ".world-summary",
    ".ticker",
  ],
  lab: [
    ".lab-screen",
    ".lab-header",
    ".lat-stage",
    ".lat-tree",
    ".lat-dossier",
    ".dossier-req",
    ".req-rows",
    ".req-none",
    ".dossier-cta",
    ".lab-footer",
  ],
  end: [".end-screen", ".end-card", ".end-title", ".end-stats", ".end-actions", ".end-restart"],
  unknown: ["#root"],
};

const round = (n: number) => Math.round(n * 10) / 10;
const px = (n: number) => `${round(n)}px`;

/** Which screen owns the window right now. The result card is portalled beside the world, so it
 *  is checked before the map: an ended run still has both in the DOM. */
export function detectScreen(): ScreenId {
  if (document.querySelector(".end-screen")) return "end";
  if (document.querySelector(".lab-screen")) return "lab";
  if (document.querySelector(".start")) return "start";
  if (document.querySelector(".theatre")) {
    return document.querySelector(".tc-cure-bar") ? "world-cure" : "world-pathogen";
  }
  if (document.querySelector(".sidebar")) {
    // Read the chair from the bar that is always mounted: the status card (the other cure-only
    // marker) is unmounted while the rail is in a different room.
    return document.querySelector(".hud-mode.cure, .response-card, .cure-card") ? "world-cure" : "world-pathogen";
  }
  return "unknown";
}

function styleOf(el: Element): Record<string, string> {
  const cs = getComputedStyle(el);
  return {
    display: cs.display,
    position: cs.position,
    width: cs.width,
    height: cs.height,
    padding: cs.padding,
    gap: cs.gap,
    gridTemplateColumns: cs.gridTemplateColumns,
    fontSize: cs.fontSize,
    color: cs.color,
    background: cs.backgroundColor,
  };
}

function boxOf(selector: string): UiBox {
  const el = document.querySelector(selector);
  if (!el) {
    return { selector, found: false, visible: false, tag: "", classes: "", text: "", rect: null, style: {} };
  }
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  return {
    selector,
    found: true,
    visible:
      r.width > 0.5 &&
      r.height > 0.5 &&
      cs.display !== "none" &&
      cs.visibility !== "hidden" &&
      Number(cs.opacity) > 0.05,
    tag: el.tagName.toLowerCase(),
    classes: el instanceof HTMLElement ? el.className : "",
    text: (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 80),
    rect: { x: round(r.x), y: round(r.y), width: round(r.width), height: round(r.height), right: round(r.right), bottom: round(r.bottom) },
    style: styleOf(el),
  };
}

function rectOf(selector: string): UiRect | null {
  return boxOf(selector).rect;
}

/** Half a pixel of tolerance: adjacent plates share an edge on purpose. */
function intersects(a: UiRect, b: UiRect) {
  return a.right - 0.5 > b.x && b.right - 0.5 > a.x && a.bottom - 0.5 > b.y && b.bottom - 0.5 > a.y;
}

/** The gap between two boxes on their widest separating axis: positive when they do not touch,
 *  negative when they overlap. Honeycomb cells in one column are 32px apart vertically; two in
 *  neighbouring columns are 48px apart across, however far their rows cross. */
function separation(a: UiRect, b: UiRect) {
  return Math.max(a.x - b.right, b.x - a.right, a.y - b.bottom, b.y - a.bottom);
}

function fontSizeOf(el: Element) {
  return parseFloat(getComputedStyle(el).fontSize) || 0;
}

function visibleRect(el: Element) {
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  return r.width > 0.5 && r.height > 0.5 && cs.display !== "none" && cs.visibility !== "hidden";
}

function directText(el: Element) {
  return [...el.childNodes]
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => (node.textContent ?? "").trim())
    .filter(Boolean)
    .join(" ");
}

type Layout = "classic" | "open";

type Outcome = {
  pass: boolean;
  skipped?: boolean;
  detail: string;
  current: string;
  expected: string;
};

function outcome(pass: boolean, detail: string, current: string, expected: string, skipped = false): Outcome {
  return { pass, skipped, detail, current, expected };
}

/** Which shell is mounted. `open` is the theatre: one full-bleed map, floating readouts, no
 *  rail. `classic` is the panelled stage the gate measures. */
function layoutNow(): Layout {
  return document.querySelector(".game-open") ? "open" : "classic";
}

function runCheck(def: CheckDef, layout: Layout): Outcome {
  switch (def.kind) {
    case "exists": {
      const box = boxOf(def.selector ?? "");
      return outcome(box.found && box.visible, box.found ? (box.visible ? "visible" : "present but hidden") : "missing", box.rect ? `${px(box.rect.width)}×${px(box.rect.height)}` : "absent", "visible");
    }
    case "absent": {
      const el = document.querySelector(def.selector ?? "");
      return outcome(!el, el ? "present" : "absent", el ? "present" : "absent", "absent");
    }
    case "fillViewport": {
      const r = rectOf(def.selector ?? "");
      const pass = !!r && Math.abs(r.width - innerWidth) <= 1 && Math.abs(r.height - innerHeight) <= 1;
      return outcome(pass, pass ? "fills the viewport" : "does not fill the viewport", r ? `${px(r.width)}×${px(r.height)}` : "absent", `${innerWidth}×${innerHeight}`);
    }
    case "count": {
      const els = [...document.querySelectorAll(def.selector ?? "")].filter(visibleRect);
      const pass = els.length >= (def.min ?? 1);
      return outcome(pass, `${els.length} found`, `${els.length}`, `>= ${def.min ?? 1}`);
    }
    case "minWidth":
    case "minHeight":
    case "exactWidth":
    case "exactHeight": {
      const r = rectOf(def.selector ?? "");
      if (!r) return outcome(false, "missing", "absent", `${def.kind.startsWith("min") ? ">=" : ""} ${def.value ?? def.min}px`);
      const actual = def.kind.endsWith("Width") ? r.width : r.height;
      const pass =
        def.kind.startsWith("min")
          ? actual >= (def.min ?? 0)
          : Math.abs(actual - (def.value ?? 0)) <= (def.tolerance ?? 1);
      const expected = def.kind.startsWith("min")
        ? `>= ${def.min}px`
        : `${def.value}px ±${def.tolerance ?? 1}px`;
      return outcome(pass, `${px(actual)}`, px(actual), expected);
    }
    case "minFontSize": {
      const el = document.querySelector(def.selector ?? "");
      if (!el) return outcome(false, "missing", "absent", `>= ${def.min}px`);
      const size = fontSizeOf(el);
      return outcome(size >= (def.min ?? 0), px(size), px(size), `>= ${def.min}px`);
    }
    case "minTextSize": {
      const min = def.min ?? 11;
      const seen = new Set<Element>();
      const offenders: Array<{ el: Element; size: number; text: string }> = [];
      let smallest = Infinity;
      for (const selector of def.selectors ?? []) {
        for (const el of document.querySelectorAll(selector)) {
          if (seen.has(el) || el.closest("[data-ui-inspector-root]")) continue;
          seen.add(el);
          if (!visibleRect(el) || !directText(el)) continue;
          const size = fontSizeOf(el);
          smallest = Math.min(smallest, size);
          if (size < min) offenders.push({ el, size, text: directText(el).slice(0, 24) });
        }
      }
      const names = offenders.slice(0, 3).map((o) => `${o.el.className || o.el.tagName.toLowerCase()} "${o.text}" ${px(o.size)}`);
      if (seen.size === 0) {
        return outcome(true, "no labels from this list are on this layout", "not applicable", "every label >= 11px", true);
      }
      return outcome(
        offenders.length === 0,
        offenders.length === 0
          ? `${seen.size} labels, smallest ${px(smallest)}`
          : `${offenders.length} under ${min}px: ${names.join("; ")}`,
        offenders.length === 0 ? `smallest ${px(smallest)}` : names.join("; "),
        `every label >= ${min}px`,
      );
    }
    case "text": {
      const el = document.querySelector(def.selector ?? "");
      const text = (el?.textContent ?? "").trim().replace(/\s+/g, " ");
      const pass = !!text && new RegExp(def.pattern ?? "").test(text);
      return outcome(pass, text ? `"${text.slice(0, 80)}"` : "missing", text ? `"${text.slice(0, 60)}"` : "absent", `/${def.pattern}/`);
    }
    case "cta": {
      const el = document.querySelector<HTMLButtonElement>(def.selector ?? "");
      const r = el?.getBoundingClientRect() ?? null;
      const text = (el?.textContent ?? "").trim();
      const reasons: string[] = [];
      if (!el || !r) reasons.push("missing");
      if (el && !visibleRect(el)) reasons.push("hidden");
      if (text && !new RegExp(def.pattern ?? "").test(text)) reasons.push(`reads "${text}"`);
      if (def.enabled && el?.disabled) reasons.push("disabled");
      if (r && r.height < (def.minHeight ?? 0)) reasons.push(`${px(r.height)} tall`);
      const pass = reasons.length === 0;
      return outcome(
        pass,
        pass ? "active" : reasons.join(", "),
        el && r ? `"${text}" ${px(r.width)}×${px(r.height)}${el.disabled ? " disabled" : ""}` : "absent",
        `/${def.pattern}/ enabled, >= ${def.minHeight ?? 0}px tall`,
      );
    }
    case "hexGrid": {
      const hexes = [...document.querySelectorAll<HTMLElement>(def.selector ?? "")]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0)
        .map<UiRect>((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom }));
      let overlaps = 0;
      let nearest = Infinity;
      for (let i = 0; i < hexes.length; i++) {
        for (let j = i + 1; j < hexes.length; j++) {
          const gap = separation(hexes[i], hexes[j]);
          if (gap < -0.5) overlaps += 1;
          nearest = Math.min(nearest, gap);
        }
      }
      const spacing = def.minSpacing ?? 24;
      const maxOverlaps = def.maxOverlaps ?? 0;
      const pass = hexes.length >= 2 && overlaps <= maxOverlaps && nearest >= spacing;
      return outcome(
        pass,
        hexes.length >= 2 ? `${hexes.length} hexes, ${overlaps} overlapping, nearest ${px(nearest)}` : "not enough hexes",
        `${overlaps} overlapping, nearest ${hexes.length >= 2 ? px(nearest) : "n/a"}`,
        `${maxOverlaps} overlapping, spacing >= ${spacing}px`,
      );
    }
    case "pills": {
      const els = [...document.querySelectorAll<HTMLElement>(def.selector ?? "")];
      if (els.length === 0) return outcome(false, "no pills rendered", "0 pills", "at least one pill");
      let radius = Infinity;
      let padding = Infinity;
      let font = Infinity;
      for (const el of els) {
        const cs = getComputedStyle(el);
        radius = Math.min(radius, parseFloat(cs.borderTopLeftRadius) || 0);
        padding = Math.min(padding, parseFloat(cs.paddingTop) || 0);
        font = Math.min(font, parseFloat(cs.fontSize) || 0);
      }
      const pass =
        radius >= (def.minRadius ?? 0) && padding >= (def.minPadding ?? 0) && font >= (def.minFontSize ?? 0);
      return outcome(
        pass,
        `${els.length} pills`,
        `radius ${px(radius)}, padding ${px(padding)}, ${px(font)}`,
        `radius >= ${def.minRadius}px, padding >= ${def.minPadding}px, font >= ${def.minFontSize}px`,
      );
    }
    case "actionCards": {
      const cards = [...document.querySelectorAll<HTMLElement>(def.card ?? "")];
      const complete = cards.filter((card) => {
        const cta = card.querySelector<HTMLElement>(def.cta ?? "");
        return !!cta && visibleRect(cta) && (cta.textContent ?? "").trim().length > 0;
      });
      const pass = cards.length >= (def.min ?? 1) && complete.length === cards.length;
      return outcome(
        pass,
        `${cards.length} cards, ${complete.length} visible CTAs`,
        `${cards.length} cards / ${complete.length} CTAs`,
        `>= ${def.min ?? 1} cards, every card with a visible ${def.cta}`,
      );
    }
    case "dockedLegend": {
      const legend = rectOf(def.selector ?? ".map-legend");
      if (!legend) return outcome(true, "no legend on this layout (the rail carries the summary)", "absent", "absent or docked");
      const map = rectOf(def.map ?? ".map-svg");
      const area = rectOf(".map-area");
      const inside =
        !!area &&
        legend.x >= area.x - 0.5 &&
        legend.y >= area.y - 0.5 &&
        legend.right <= area.right + 0.5 &&
        legend.bottom <= area.bottom + 0.5;
      const clear = !!map && !intersects(legend, map);
      return outcome(
        inside && clear,
        `${clear ? "clear of the map" : "over the map"}, ${inside ? "inside the area" : "outside the area"}`,
        map ? `legend left ${legend.x}, map right ${map.right}` : "no map",
        "legend outside the map, inside .map-area",
      );
    }
    case "fillsParent": {
      const r = rectOf(def.selector ?? "");
      // The theatre has no stage: its map fills the composition itself.
      const parentSelector = layout === "open" && def.parentOpen ? def.parentOpen : (def.parent ?? "");
      const parent = rectOf(parentSelector);
      const tolerance = def.tolerance ?? 1;
      if (!r || !parent) return outcome(false, "missing box", r ? "parent missing" : "absent", `same box as ${parentSelector}`);
      const pass =
        Math.abs(r.height - parent.height) <= tolerance &&
        Math.abs(r.bottom - parent.bottom) <= tolerance &&
        r.y >= parent.y - tolerance;
      return outcome(pass, `${px(r.height)} in ${px(parent.height)}`, `${px(r.height)}, bottom ${px(r.bottom)}`, `height ${px(parent.height)} ±${tolerance}px, same bottom`);
    }
    case "rowFill": {
      const a = rectOf(def.selector ?? "");
      const b = rectOf(def.other ?? "");
      const parent = rectOf(def.parent ?? "");
      const tolerance = def.tolerance ?? 1;
      if (!a || !b || !parent) return outcome(false, "missing box in the row", "absent", `two boxes filling ${def.parent}`);
      const pass =
        Math.abs(a.x - parent.x) <= tolerance &&
        Math.abs(b.right - parent.right) <= tolerance &&
        a.right <= b.x + 0.5 &&
        Math.abs(a.width + b.width - parent.width) <= tolerance * 2 &&
        Math.abs(a.height - parent.height) <= tolerance &&
        Math.abs(b.height - parent.height) <= tolerance;
      return outcome(pass, `${px(a.width)} + ${px(b.width)} in ${px(parent.width)}`, `${px(a.width)} + ${px(b.width)}`, `sum ${px(parent.width)} ±${tolerance}px, no gap`);
    }
    case "noOverflow": {
      const doc = document.documentElement;
      const pass = doc.scrollWidth <= innerWidth + 1 && doc.scrollHeight <= innerHeight + 1;
      return outcome(pass, `${doc.scrollWidth}×${doc.scrollHeight}`, `${doc.scrollWidth}×${doc.scrollHeight}`, `${innerWidth}×${innerHeight}`);
    }
    case "palette": {
      const root = getComputedStyle(document.documentElement);
      const bad = Object.entries(CONTRACT.palette)
        .filter(([name, value]) => root.getPropertyValue(name).trim() !== value)
        .map(([name, value]) => `${name} is "${root.getPropertyValue(name).trim()}", expected "${value}"`);
      return outcome(bad.length === 0, bad.length === 0 ? `${Object.keys(CONTRACT.palette).length} tokens match` : bad.join("; "), bad.length === 0 ? "exact" : bad.join("; "), "exact frozen palette");
    }
    case "labFooter": {
      const r = rectOf(def.selector ?? ".lab-footer");
      if (!r) return outcome(false, "missing", "absent", `${def.value}px on the bottom edge`);
      const tolerance = def.tolerance ?? 1;
      const pass = Math.abs(r.height - (def.value ?? 30)) <= tolerance && Math.abs(r.bottom - innerHeight) <= tolerance;
      return outcome(pass, `${px(r.height)} tall, bottom ${px(r.bottom)}`, `${px(r.height)}, bottom ${px(r.bottom)}`, `${def.value}px ±${tolerance}px, bottom ${innerHeight}px`);
    }
    default:
      return outcome(false, `unknown check kind "${def.kind}"`, "n/a", "a known kind");
  }
}

function displaySelector(def: CheckDef) {
  return def.selector ?? def.selectors?.join(", ") ?? def.card ?? def.map ?? "";
}

function runChecks(screen: ScreenId): UiCheck[] {
  const defs = [...CONTRACT.global, ...(screen === "unknown" ? [] : CONTRACT.screens[screen].checks)];
  const layout = layoutNow();
  const checks = defs.map<UiCheck>((def) => {
    const result =
      def.skipIn === layout
        ? outcome(
            true,
            def.skipReason ?? `not applicable in the ${layout} layout`,
            "not applicable",
            `checked in the ${def.skipIn === "open" ? "classic" : "open"} layout`,
            true,
          )
        : runCheck(def, layout);
    return {
      id: def.id,
      label: def.label,
      pass: result.pass,
      skipped: result.skipped,
      detail: result.detail,
      file: def.file,
      selector: displaySelector(def),
      current: result.current,
      expected: result.expected,
      fix: def.fix,
      apply: def.apply,
    };
  });
  if (screen === "unknown") {
    checks.push({
      id: "screen.known",
      label: "the contract recognises the screen",
      pass: false,
      detail: "no known screen root in the DOM",
      file: "src/App.tsx",
      selector: "#root",
      current: "unknown",
      expected: contractScreenIds().join(" | "),
      fix: "mount one of the five contract screens",
    });
  }
  return checks;
}

function htmlOf(selector: string, max = 1200): string {
  const el = document.querySelector(selector);
  if (!el) return `${selector}: (absent)`;
  if (el instanceof SVGElement || el instanceof HTMLCanvasElement) {
    const attrs = [...el.attributes]
      .map((a) => `${a.name}="${a.value}"`)
      .slice(0, 8)
      .join(" ");
    return `${selector}: <${el.tagName.toLowerCase()} ${attrs}> (${el.childElementCount} children)`;
  }
  const html = el.outerHTML.replace(/\s+/g, " ");
  return `${selector}: ${html.length > max ? `${html.slice(0, max)}…` : html}`;
}

function cssOf(selectors: string[]): string {
  const root = getComputedStyle(document.documentElement);
  const tokens = Object.keys(CONTRACT.palette)
    .map((name) => `${name}: ${root.getPropertyValue(name).trim()}`)
    .join("; ");
  const rules = selectors
    .map((selector) => {
      const el = document.querySelector(selector);
      if (!el) return `${selector} { (absent) }`;
      const s = styleOf(el);
      return `${selector} { display: ${s.display}; position: ${s.position}; width: ${s.width}; height: ${s.height}; padding: ${s.padding}; gap: ${s.gap}; grid-template-columns: ${s.gridTemplateColumns}; font-size: ${s.fontSize}; color: ${s.color}; background: ${s.background}; }`;
    })
    .join("\n");
  return `:root { ${tokens} }\n${rules}`.slice(0, 6000);
}

function measureNow(screen: ScreenId): UiReport {
  const checks = runChecks(screen);
  const fails = checks.filter((c) => !c.pass).map((c) => `${c.id}: ${c.detail}`);
  const selectors = BOXES[screen];
  const passed = checks.filter((c) => c.pass && !c.skipped).length;
  const skipped = checks.filter((c) => c.skipped).length;
  return {
    tool: "ui-inspector",
    version: 1,
    contractVersion: CONTRACT.version,
    capturedAt: new Date().toISOString(),
    screen,
    route: {
      url: location.href,
      pathname: location.pathname,
      search: location.search,
      hash: location.hash,
    },
    viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
    layout: layoutNow(),
    boxes: selectors.map(boxOf),
    checks,
    fails,
    pass: fails.length === 0,
    summary: { total: checks.length, passed, failed: fails.length, skipped },
    structure: {
      html: selectors.map((selector) => htmlOf(selector)).join("\n").slice(0, 9000),
      css: cssOf(selectors),
    },
  };
}

/** The reading the headless gate asks for: the screen as it stands, nothing clicked. */
export async function inspectScreen(): Promise<UiReport> {
  return measureNow(detectScreen());
}

/** The synchronous reading the toolbar uses. */
export function measureScreen(): UiReport {
  return measureNow(detectScreen());
}

/** The failed checks, each one a repair order a person or an agent can execute. */
export function fixOrder(report: UiReport): UiFix[] {
  return report.checks
    .filter((check) => !check.pass)
    .map((check) => ({
      id: check.id,
      label: check.label,
      file: check.file,
      selector: check.selector,
      current: check.current,
      expected: check.expected,
      fix: check.fix,
      apply: check.apply,
    }));
}

export function fixOrderMarkdown(report: UiReport): string {
  const fixes = fixOrder(report);
  const lines = [
    `## UI FIX ORDER · ${screenLabel(report.screen).toUpperCase()} · ${fixes.length} FAIL`,
    "",
    `- route: \`${report.route.url}\``,
    `- viewport: ${report.viewport.width}×${report.viewport.height} · layout ${report.layout}`,
    "",
  ];
  if (fixes.length === 0) {
    lines.push("No repairs: every contract check passes.");
    return lines.join("\n");
  }
  fixes.forEach((fix, index) => {
    lines.push(`${index + 1}. ${fix.id} — ${fix.label}`);
    lines.push(`   - file: \`${fix.file}\``);
    lines.push(`   - selector: \`${fix.selector}\``);
    lines.push(`   - current: ${fix.current}`);
    lines.push(`   - expected: ${fix.expected}`);
    lines.push(`   - fix: ${fix.fix}`);
    if (fix.apply) {
      lines.push(`   - apply: \`${fix.apply.selector} { ${fix.apply.declarations.map((d) => `${d.property}: ${d.value};`).join(" ")} }\``);
    }
    lines.push("");
  });
  return lines.join("\n");
}

/** The report as the block to paste into a chat: the verdict first, then the rectangles, the
 *  repairs and the markup behind them, so a wrong margin can be argued about without a second
 *  round trip. */
export function reportToMarkdown(report: UiReport): string {
  const lines: string[] = [];
  lines.push(`## UI INSPECTION · ${screenLabel(report.screen).toUpperCase()} · ${report.pass ? "PASS" : "FAIL"}`);
  lines.push("");
  lines.push(`- route: \`${report.route.url}\``);
  lines.push(
    `- viewport: ${report.viewport.width}×${report.viewport.height} @${report.viewport.dpr}x · layout ${report.layout}`,
  );
  lines.push(
    `- checks: ${report.summary.passed}/${report.summary.total} passed · ${report.summary.failed} failed · ${report.summary.skipped} skipped · contract v${report.contractVersion}`,
  );
  lines.push("");
  if (report.fails.length > 0) {
    lines.push("### FAIL");
    for (const check of report.checks.filter((c) => !c.pass)) {
      lines.push(`- **${check.id}** — ${check.detail}`);
      lines.push(`  - file: \`${check.file}\` · selector: \`${check.selector}\``);
      lines.push(`  - current: ${check.current} · expected: ${check.expected}`);
      lines.push(`  - fix: ${check.fix}`);
    }
    lines.push("");
  }
  lines.push("### Checks");
  for (const check of report.checks) {
    lines.push(`- ${check.skipped ? "SKIP" : check.pass ? "PASS" : "FAIL"} · ${check.id} · ${check.detail}`);
  }
  lines.push("");
  lines.push("### Boxes");
  for (const box of report.boxes) {
    if (!box.rect) {
      lines.push(`- ${box.selector}: (absent)`);
      continue;
    }
    lines.push(
      `- ${box.selector}: ${box.rect.width}×${box.rect.height} at ${box.rect.x},${box.rect.y}${box.visible ? "" : " (hidden)"}`,
    );
  }
  lines.push("");
  lines.push("### Structure (HTML)");
  lines.push("```html");
  lines.push(report.structure.html);
  lines.push("```");
  lines.push("");
  lines.push("### Structure (CSS)");
  lines.push("```css");
  lines.push(report.structure.css);
  lines.push("```");
  lines.push("");
  lines.push("_Paste this into the chat to have the layout corrected._");
  return lines.join("\n");
}
