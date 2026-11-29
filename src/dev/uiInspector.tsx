/**
 * The in-browser UI controller.
 *
 * It opens on `?inspect=1` or Ctrl/Cmd+Shift+I, rests as a small `[ INSPECT ]` pill, and does
 * three things once open:
 *
 *  - CHECKS runs the shared contract (`ui-contract.json` through `uiContract.ts`) against the
 *    screen as the player left it.
 *  - PICK turns the game into a target: click any element and its spacing, width, radius, font
 *    size and numeric CSS variables become sliders that apply live. SAVE writes only the changed
 *    declarations into the marked block at the foot of `src/styles.css`, through the dev-only
 *    `/__dev/save-css` endpoint.
 *  - FIXES turns every failed check into a repair order (file, selector, current, expected,
 *    exact CSS) and can apply the safe ones through the same endpoint.
 *
 * Loaded by `main.tsx` behind `import.meta.env.DEV`, so none of it is in a production build.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { createRoot } from "react-dom/client";
import {
  fixOrder,
  fixOrderMarkdown,
  measureScreen,
  reportToMarkdown,
  screenLabel,
  type Declaration,
  type UiFix,
  type UiReport,
} from "./uiContract";

const PANEL_WIDTH = 400;
const TONE = {
  ink: "#f0f4f8",
  muted: "#9aa7b4",
  dim: "#6c7a89",
  line: "#2a323d",
  panel: "#171c22",
  panel2: "#1e242c",
  dna: "#e08244",
  holo: "#4b96e6",
  cure: "#3b82f6",
  fail: "#dc4c4c",
  skip: "#e59a3c",
  pass: "#6fae8f",
  mono: 'ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, monospace',
} as const;

/** CSS variables with a pixel value are the ones a slider can drive. */
const VAR_NAMES = ["--radius", "--map-pad", "--card-gap", "--tc-edge", "--speed-btn"];

type Pos = { x: number; y: number };
type View = "checks" | "pick" | "fixes";
type Pickable = HTMLElement | SVGElement;

interface Draft {
  fontSize: number;
  width: number;
  padding: number;
  gap: number;
  radius: number;
  vars: Record<string, number>;
}

interface Picked {
  el: Pickable;
  selector: string;
  label: string;
  originalStyle: string | null;
}

const panelStyle = (pos: Pos | null): CSSProperties => (pos ? { left: pos.x, top: pos.y } : { right: 16, bottom: 16 });

function clampPos(p: Pos): Pos {
  return {
    x: Math.min(Math.max(8, p.x), Math.max(8, window.innerWidth - 120)),
    y: Math.min(Math.max(8, p.y), Math.max(8, window.innerHeight - 48)),
  };
}

const buttonStyle = (tone: "primary" | "plain" | "quiet"): CSSProperties => ({
  flex: "1 1 auto",
  padding: "7px 9px",
  border: `1px solid ${tone === "primary" ? "rgba(224, 130, 68, 0.5)" : TONE.line}`,
  borderRadius: 4,
  background: tone === "primary" ? "rgba(224, 130, 68, 0.14)" : tone === "quiet" ? "transparent" : TONE.panel2,
  color: tone === "primary" ? TONE.dna : tone === "quiet" ? TONE.muted : TONE.ink,
  fontFamily: TONE.mono,
  fontSize: 10.5,
  letterSpacing: "0.06em",
  cursor: "pointer",
});

function statusOf(report: UiReport | null) {
  if (!report) return { label: "MEASURING", color: TONE.dim };
  if (!report.pass) return { label: `${report.summary.failed} FAIL`, color: TONE.fail };
  // Skipped checks are not evidence either way — the theatre has no rail to measure — so the
  // verdict names how many were not applicable instead of hiding them inside a green fraction.
  const applicable = report.summary.total - report.summary.skipped;
  const label =
    report.summary.skipped > 0
      ? `${report.summary.passed}/${applicable} PASS · ${report.summary.skipped} N/A`
      : `${report.summary.passed}/${report.summary.total} PASS`;
  return { label, color: TONE.pass };
}

function copyText(text: string) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
  return new Promise<void>((resolve, reject) => {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand("copy");
      resolve();
    } catch (error) {
      reject(error);
    } finally {
      area.remove();
    }
  });
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
}

/** A selector that points at this element and no other, built from stable classes and
 *  `:nth-of-type` only where siblings share a tag. */
function selectorFor(target: Element): string {
  const matches = (candidate: string) => {
    try {
      return document.querySelector(candidate) === target;
    } catch {
      return false;
    }
  };
  if (target.id && matches(`#${CSS.escape(target.id)}`)) return `#${CSS.escape(target.id)}`;
  const parts: string[] = [];
  let node: Element | null = target;
  while (node && node !== document.body && node !== document.documentElement && parts.length < 4) {
    const current: Element = node;
    if (current.id) {
      parts.unshift(`#${CSS.escape(current.id)}`);
      break;
    }
    const classes = [...current.classList]
      .filter((name) => !name.startsWith("is-"))
      .slice(0, 2)
      .map((name) => `.${CSS.escape(name)}`)
      .join("");
    const parent = current.parentElement;
    let nth = "";
    if (parent) {
      const same = [...parent.children].filter((child) => child.tagName === current.tagName);
      if (same.length > 1) nth = `:nth-of-type(${same.indexOf(current) + 1})`;
    }
    parts.unshift(`${current.tagName.toLowerCase()}${classes}${nth}`);
    const candidate = parts.join(" > ");
    if (matches(candidate)) return candidate;
    node = parent;
  }
  return parts.join(" > ");
}

function numericVar(el: Element, name: string): number | null {
  const raw = getComputedStyle(el).getPropertyValue(name).trim();
  const found = /^(-?\d+(?:\.\d+)?)px$/.exec(raw);
  return found ? Number(found[1]) : null;
}

function readDraft(el: Element): Draft {
  const cs = getComputedStyle(el);
  const rect = el.getBoundingClientRect();
  const vars: Record<string, number> = {};
  for (const name of VAR_NAMES) {
    const value = numericVar(el, name);
    if (value !== null) vars[name] = value;
  }
  return {
    fontSize: Math.round(parseFloat(cs.fontSize) || 0),
    width: Math.round(rect.width),
    padding: Math.round(parseFloat(cs.paddingTop) || 0),
    gap: Math.round(parseFloat(cs.gap) || 0),
    radius: Math.round(parseFloat(cs.borderTopLeftRadius) || 0),
    vars,
  };
}

function applyValue(el: Pickable, key: string, value: number, draft: Draft) {
  switch (key) {
    case "fontSize":
      el.style.fontSize = `${value}px`;
      break;
    case "width":
      el.style.width = `${value}px`;
      break;
    case "padding":
      el.style.padding = `${value}px`;
      break;
    case "gap":
      el.style.gap = `${value}px`;
      break;
    case "radius":
      el.style.borderRadius = `${value}px`;
      break;
    default:
      if (key in draft.vars) el.style.setProperty(key, `${value}px`);
  }
}

function changedDeclarations(initial: Draft, draft: Draft): Declaration[] {
  const declarations: Declaration[] = [];
  const add = (property: string, value: number, before: number) => {
    if (Math.abs(value - before) > 0.01) declarations.push({ property, value: `${value}px` });
  };
  add("font-size", draft.fontSize, initial.fontSize);
  add("width", draft.width, initial.width);
  add("padding", draft.padding, initial.padding);
  add("gap", draft.gap, initial.gap);
  add("border-radius", draft.radius, initial.radius);
  for (const [name, value] of Object.entries(draft.vars)) {
    add(name, value, initial.vars[name] ?? value);
  }
  return declarations;
}

const SNIPPET_LIMIT = 1200;

function compact(text: string, limit = SNIPPET_LIMIT) {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length > limit ? `${oneLine.slice(0, limit)} …` : oneLine;
}

/** The element the sync block is about: the picked node, else the first failing selector. */
function syncTarget(report: UiReport, picked: Picked | null): { el: Pickable; selector: string } | null {
  if (picked) return { el: picked.el, selector: picked.selector };
  const check = report.checks.find((entry) => !entry.pass && entry.selector);
  if (!check) return null;
  try {
    const el = document.querySelector(check.selector);
    if (el instanceof HTMLElement || el instanceof SVGElement) return { el, selector: check.selector };
  } catch {
    // A contract selector that this screen cannot parse is reported by the check itself.
  }
  return null;
}

function computedCss(el: Pickable, selector: string) {
  const cs = getComputedStyle(el);
  const rect = el.getBoundingClientRect();
  const rows: Array<[string, string]> = [
    ["display", cs.display],
    ["width", `${Math.round(rect.width)}px`],
    ["height", `${Math.round(rect.height)}px`],
    ["padding", cs.padding],
    ["gap", cs.gap],
    ["font-size", cs.fontSize],
    ["border-radius", cs.borderTopLeftRadius],
  ];
  return `${selector} {\n${rows.map(([property, value]) => `  ${property}: ${value};`).join("\n")}\n}`;
}

/** One compact block for a chat agent: what failed, what the sliders changed, and the exact
 *  element it is about. Clipboard-sized on purpose; the full report still has its own button. */
function geminiMarkdown(report: UiReport, picked: Picked | null, initial: Draft | null, draft: Draft | null) {
  const fails = report.checks.filter((check) => !check.pass);
  const changes = initial && draft ? changedDeclarations(initial, draft) : [];
  const target = syncTarget(report, picked);
  const lines: string[] = [
    `# UI sync · ${screenLabel(report.screen)}`,
    "",
    `Route: \`${report.route.url}\` · ${report.viewport.width}×${report.viewport.height} @${report.viewport.dpr}x · contract v${report.contractVersion}`,
    `Result: ${report.summary.passed}/${report.summary.total} pass · **${fails.length} FAIL**`,
    "",
    "Repair these in the repository, then run `npm run ui:gate` until it prints 5/5 PASS.",
    "",
    `## FAIL (${fails.length})`,
    "",
  ];
  if (fails.length === 0) lines.push("None on this screen.");
  for (const check of fails) {
    lines.push(`- **${check.id}** — ${check.label}`);
    lines.push(`  - file: \`${check.file}\``);
    lines.push(`  - selector: \`${check.selector}\``);
    lines.push(`  - current: ${check.current}`);
    lines.push(`  - expected: ${check.expected}`);
    lines.push(`  - fix: ${check.fix}`);
    if (check.apply) {
      lines.push(
        `  - apply: \`${check.apply.selector} { ${check.apply.declarations.map((d) => `${d.property}: ${d.value};`).join(" ")} }\``,
      );
    }
  }
  lines.push("", "## Live CSS edits", "");
  if (picked && changes.length > 0) {
    lines.push(
      "```css",
      `${picked.selector} {\n${changes.map((d) => `  ${d.property}: ${d.value};`).join("\n")}\n}`,
      "```",
    );
  } else if (picked) {
    lines.push(`No live changes on \`${picked.selector}\`.`);
  } else {
    lines.push("No element picked; no live changes.");
  }
  lines.push("", "## Relevant snippet", "");
  if (target) {
    lines.push("```html", compact(target.el.outerHTML), "```", "", "```css", computedCss(target.el, target.selector), "```");
  } else if (report.structure.html) {
    lines.push("```html", compact(report.structure.html, 1800), "```");
  } else {
    lines.push("No matching element on this screen.");
  }
  lines.push("");
  return lines.join("\n");
}

async function postRules(rules: Array<{ selector: string; declarations: Declaration[] }>) {
  const response = await fetch("/__dev/save-css", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rules }),
  });
  const payload = (await response.json()) as { ok?: boolean; file?: string; rules?: number; error?: string };
  if (!response.ok || !payload.ok) throw new Error(payload.error ?? `HTTP ${response.status}`);
  return payload;
}

function Slider({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  return (
    <label style={{ display: "grid", gridTemplateColumns: "82px minmax(0, 1fr) 44px", gap: 8, alignItems: "center", padding: "3px 0" }}>
      <span style={{ color: TONE.muted, fontSize: 10, letterSpacing: "0.04em" }}>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={1}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        style={{ width: "100%", accentColor: TONE.dna }}
      />
      <span style={{ textAlign: "right", color: TONE.ink, fontVariantNumeric: "tabular-nums", fontSize: 10.5 }}>
        {Math.round(value)}
      </span>
    </label>
  );
}

export function UiInspector() {
  const [open, setOpen] = useState(() => new URLSearchParams(window.location.search).get("inspect") === "1");
  const [view, setView] = useState<View>("checks");
  const [report, setReport] = useState<UiReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pos, setPos] = useState<Pos | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [initial, setInitial] = useState<Draft | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const drag = useRef<{ sx: number; sy: number; px: number; py: number; moved: boolean } | null>(null);
  const movedRef = useRef(false);

  const measure = useCallback(() => {
    try {
      setReport(measureScreen());
      setError(null);
    } catch (thrown) {
      setError(thrown instanceof Error ? thrown.message : String(thrown));
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    measure();
    const id = window.setInterval(measure, 2000);
    window.addEventListener("hashchange", measure);
    window.addEventListener("resize", measure);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("hashchange", measure);
      window.removeEventListener("resize", measure);
    };
  }, [open, measure]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "i" || !event.shiftKey || !(event.ctrlKey || event.metaKey) || event.altKey) return;
      event.preventDefault();
      setOpen((value) => !value);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const selectElement = useCallback((el: Pickable) => {
    const next = readDraft(el);
    const label = `${el.tagName.toLowerCase()}${el.classList.length > 0 ? `.${[...el.classList].slice(0, 2).join(".")}` : ""}`;
    setPicked({ el, selector: selectorFor(el), label, originalStyle: el.getAttribute("style") });
    setInitial(next);
    setDraft(next);
    setSaveMessage(null);
    setView("pick");
  }, []);

  // Pick mode: a hover outline and one click, captured before the game sees it.
  useEffect(() => {
    if (!picking) return;
    const outline = document.createElement("div");
    outline.setAttribute("data-ui-inspector-outline", "");
    outline.style.cssText =
      "position:fixed;z-index:2147482999;pointer-events:none;border:1px solid #4b96e6;background:rgba(75,150,230,0.12);border-radius:2px;display:none";
    document.body.appendChild(outline);

    let hovered: Pickable | null = null;
    const fromPoint = (x: number, y: number): Pickable | null => {
      const el = document.elementFromPoint(x, y);
      if (!el || el.closest("[data-ui-inspector-root]")) return null;
      return el instanceof HTMLElement || el instanceof SVGElement ? el : null;
    };
    const onMove = (event: PointerEvent) => {
      hovered = fromPoint(event.clientX, event.clientY);
      if (!hovered) {
        outline.style.display = "none";
        return;
      }
      const rect = hovered.getBoundingClientRect();
      outline.style.display = "block";
      outline.style.left = `${rect.left}px`;
      outline.style.top = `${rect.top}px`;
      outline.style.width = `${rect.width}px`;
      outline.style.height = `${rect.height}px`;
    };
    const suppressClick = (event: MouseEvent) => {
      event.preventDefault();
      event.stopPropagation();
      window.removeEventListener("click", suppressClick, true);
    };
    const onDown = (event: PointerEvent) => {
      if (!hovered) return;
      event.preventDefault();
      event.stopPropagation();
      window.addEventListener("click", suppressClick, true);
      selectElement(hovered);
      setPicking(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPicking(false);
    };
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      outline.remove();
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [picking, selectElement]);

  const beginDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    // A press that starts on a control belongs to that control: capturing the pointer on the
    // header would retarget its click to the header, so HIDE (and any future header button)
    // would never run. The pill itself is the drag handle, so it is not excluded.
    const control = (event.target as Element | null)?.closest("button, a, input, select, textarea");
    if (control && control !== event.currentTarget) return;
    const panel = event.currentTarget.closest<HTMLElement>("[data-ui-inspector-panel]");
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    drag.current = { sx: event.clientX, sy: event.clientY, px: rect.left, py: rect.top, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const current = drag.current;
    if (!current) return;
    const dx = event.clientX - current.sx;
    const dy = event.clientY - current.sy;
    if (Math.abs(dx) + Math.abs(dy) > 4) current.moved = true;
    if (current.moved) setPos(clampPos({ x: current.px + dx, y: current.py + dy }));
  };

  const endDrag = (event: ReactPointerEvent<HTMLElement>) => {
    movedRef.current = drag.current?.moved ?? false;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const copy = async (kind: "report" | "fixes" | "selector" | "gemini") => {
    if (!report && kind !== "selector") return;
    try {
      const text =
        kind === "selector"
          ? picked?.selector ?? ""
          : kind === "gemini"
            ? geminiMarkdown(report!, picked, initial, draft)
            : kind === "fixes"
              ? fixOrderMarkdown(report!)
              : reportToMarkdown(report!);
      await copyText(text);
      setCopied(kind);
      window.setTimeout(() => setCopied(null), 1600);
    } catch {
      setCopied(null);
    }
  };

  const download = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `ui-snapshot-${report.screen}-${stamp()}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const change = (key: keyof Omit<Draft, "vars">, value: number) => {
    if (!draft || !picked) return;
    const next = { ...draft, [key]: value };
    setDraft(next);
    applyValue(picked.el, key, value, next);
  };

  const changeVar = (name: string, value: number) => {
    if (!draft || !picked) return;
    const next = { ...draft, vars: { ...draft.vars, [name]: value } };
    setDraft(next);
    applyValue(picked.el, name, value, next);
  };

  const reset = () => {
    if (!picked || !initial) return;
    if (picked.originalStyle === null) picked.el.removeAttribute("style");
    else picked.el.setAttribute("style", picked.originalStyle);
    setDraft(initial);
    setSaveMessage("reverted the live preview");
  };

  const save = async () => {
    if (!picked || !initial || !draft) return;
    const declarations = changedDeclarations(initial, draft);
    if (declarations.length === 0) {
      setSaveMessage("nothing changed yet");
      return;
    }
    try {
      const result = await postRules([{ selector: picked.selector, declarations }]);
      setSaveMessage(`saved ${declarations.length} declaration(s) to ${result.file}`);
    } catch (thrown) {
      setSaveMessage(`save failed: ${thrown instanceof Error ? thrown.message : String(thrown)}`);
    }
  };

  const applyFixes = async () => {
    if (!report) return;
    const fixes = fixOrder(report).filter((fix): fix is UiFix & { apply: NonNullable<UiFix["apply"]> } => !!fix.apply);
    if (fixes.length === 0) {
      setSaveMessage("no safe mechanical fixes in this report");
      return;
    }
    const merged = new Map<string, Declaration[]>();
    for (const fix of fixes) {
      const declarations = merged.get(fix.apply.selector) ?? [];
      for (const declaration of fix.apply.declarations) {
        if (!declarations.some((d) => d.property === declaration.property)) declarations.push(declaration);
      }
      merged.set(fix.apply.selector, declarations);
    }
    setApplying(true);
    try {
      const result = await postRules([...merged].map(([selector, declarations]) => ({ selector, declarations })));
      setSaveMessage(`applied ${fixes.length} fix(es) in ${result.file}`);
      window.setTimeout(measure, 350);
    } catch (thrown) {
      setSaveMessage(`apply failed: ${thrown instanceof Error ? thrown.message : String(thrown)}`);
    } finally {
      setApplying(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        data-ui-inspector-panel="pill"
        onPointerDown={beginDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClick={() => {
          if (movedRef.current) return;
          setOpen(true);
        }}
        title="UI inspector · Ctrl+Shift+I · ?inspect=1"
        style={{
          ...panelStyle(pos),
          position: "fixed",
          zIndex: 2147483000,
          display: "inline-flex",
          alignItems: "center",
          gap: 7,
          padding: "6px 10px",
          border: `1px solid ${TONE.line}`,
          borderRadius: 4,
          background: TONE.panel,
          color: TONE.dna,
          fontFamily: TONE.mono,
          fontSize: 11,
          letterSpacing: "0.1em",
          cursor: "grab",
          touchAction: "none",
          userSelect: "none",
        }}
      >
        <span aria-hidden="true" style={{ width: 6, height: 6, borderRadius: "50%", background: statusOf(report).color }} />
        [ INSPECT ]
      </button>
    );
  }

  const status = statusOf(report);
  const fixes = report ? fixOrder(report) : [];
  const safeFixes = fixes.filter((fix) => fix.apply);
  const tab = (id: View, text: string) => (
    <button
      type="button"
      onClick={() => {
        setView(id);
        if (id === "pick") setPicking(true);
      }}
      style={{
        ...buttonStyle(view === id ? "primary" : "quiet"),
        flex: "0 0 auto",
        padding: "5px 8px",
        fontSize: 9.5,
      }}
    >
      {text}
    </button>
  );

  return (
    <section
      data-ui-inspector-panel="panel"
      aria-label="UI inspector"
      style={{
        ...panelStyle(pos),
        position: "fixed",
        zIndex: 2147483000,
        width: PANEL_WIDTH,
        maxWidth: "calc(100vw - 24px)",
        maxHeight: "calc(100vh - 24px)",
        display: "flex",
        flexDirection: "column",
        border: `1px solid ${TONE.line}`,
        borderRadius: 6,
        background: TONE.panel,
        color: TONE.ink,
        fontFamily: TONE.mono,
        fontSize: 11,
        boxShadow: "0 18px 40px rgba(0, 0, 0, 0.45)",
        overflow: "hidden",
      }}
    >
      <header
        onPointerDown={beginDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "8px 12px",
          borderBottom: `1px solid ${TONE.line}`,
          background: TONE.panel2,
          cursor: "grab",
          touchAction: "none",
          userSelect: "none",
        }}
      >
        <span style={{ color: TONE.dna, fontWeight: 700, letterSpacing: "0.12em" }}>UI INSPECTOR</span>
        <span style={{ color: TONE.muted, fontSize: 10 }}>{report ? screenLabel(report.screen) : "…"}</span>
        <span
          style={{
            marginLeft: "auto",
            padding: "2px 7px",
            border: `1px solid ${status.color}55`,
            borderRadius: 3,
            background: `${status.color}18`,
            color: status.color,
            fontSize: 9.5,
            letterSpacing: "0.08em",
            whiteSpace: "nowrap",
          }}
        >
          {status.label}
        </span>
        <button
          type="button"
          onClick={() => setOpen(false)}
          style={{
            padding: "2px 6px",
            border: `1px solid ${TONE.line}`,
            borderRadius: 3,
            background: "transparent",
            color: TONE.muted,
            fontFamily: TONE.mono,
            fontSize: 9.5,
            cursor: "pointer",
          }}
        >
          HIDE
        </button>
      </header>

      <div style={{ padding: "7px 12px", borderBottom: `1px solid ${TONE.line}`, color: TONE.muted, lineHeight: 1.5 }}>
        {report ? (
          <>
            <div style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontSize: 10 }} title={report.route.url}>
              {report.route.url}
            </div>
            <div style={{ color: TONE.dim, fontSize: 9.5 }}>
              {report.viewport.width}×{report.viewport.height} @{report.viewport.dpr}x ·{" "}
              <span style={{ color: report.layout === "open" ? TONE.dna : TONE.muted }}>
                {report.layout === "open" ? "THEATRE" : "CLASSIC"}
              </span>{" "}
              · contract v{report.contractVersion} · {report.summary.total} checks
              {report.summary.skipped > 0 ? ` · ${report.summary.skipped} not applicable` : ""}
            </div>
          </>
        ) : (
          <div style={{ color: TONE.dim }}>Waiting for the first measurement…</div>
        )}
        {error ? <div style={{ color: TONE.fail }}>{error}</div> : null}
      </div>

      <div style={{ display: "flex", gap: 5, padding: "7px 10px", borderBottom: `1px solid ${TONE.line}` }}>
        {tab("checks", "CHECKS")}
        {tab("pick", picking ? "PICKING…" : "PICK ELEMENT")}
        {tab("fixes", `FIXES${fixes.length > 0 ? ` (${fixes.length})` : ""}`)}
      </div>

      <div style={{ overflowY: "auto", padding: view === "checks" ? "4px 0" : "10px 12px", minHeight: 0 }}>
        {view === "checks" ? (
          <>
            {(report?.checks ?? []).map((check) => {
              const color = check.skipped ? TONE.skip : check.pass ? TONE.pass : TONE.fail;
              return (
                <div
                  key={check.id}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "42px minmax(0, 1fr)",
                    gap: 8,
                    padding: "5px 12px",
                    borderBottom: `1px solid ${TONE.line}55`,
                    alignItems: "baseline",
                  }}
                  title={check.detail}
                >
                  <span style={{ color, fontSize: 9.5, letterSpacing: "0.08em" }}>
                    {check.skipped ? "SKIP" : check.pass ? "PASS" : "FAIL"}
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ color: check.pass ? TONE.muted : TONE.ink }}>{check.label}</span>
                    {!check.pass || check.skipped ? (
                      <span style={{ display: "block", color, fontSize: 10, lineHeight: 1.45 }}>
                        {check.detail}
                        {check.pass ? "" : ` · expected ${check.expected}`}
                      </span>
                    ) : null}
                  </span>
                </div>
              );
            })}
            {(report?.checks.length ?? 0) === 0 ? (
              <div style={{ padding: "8px 12px", color: TONE.dim }}>No checks for this screen.</div>
            ) : null}
          </>
        ) : null}

        {view === "pick" ? (
          <>
            <div style={{ color: TONE.muted, lineHeight: 1.5, marginBottom: 8 }}>
              {picking
                ? "Click any element in the game. Esc cancels."
                : picked
                  ? "Drag a slider: the change is live. Save writes only the changed declarations."
                  : "Press PICK ELEMENT, then click anything in the game."}
            </div>
            {picked && initial && draft ? (
              <>
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
                  <span style={{ color: TONE.holo, fontSize: 10, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={picked.selector}>
                    {picked.selector}
                  </span>
                  <button
                    type="button"
                    onClick={() => void copy("selector")}
                    style={{ ...buttonStyle("quiet"), flex: "0 0 auto", padding: "3px 6px", fontSize: 9 }}
                  >
                    {copied === "selector" ? "COPIED" : "COPY"}
                  </button>
                </div>
                <div style={{ color: TONE.dim, fontSize: 9.5, marginBottom: 6 }}>{picked.label}</div>
                <Slider label="FONT SIZE" value={draft.fontSize} min={8} max={28} onChange={(v) => change("fontSize", v)} />
                <Slider label="WIDTH" value={draft.width} min={0} max={1440} onChange={(v) => change("width", v)} />
                <Slider label="PADDING" value={draft.padding} min={0} max={40} onChange={(v) => change("padding", v)} />
                <Slider label="GAP" value={draft.gap} min={0} max={48} onChange={(v) => change("gap", v)} />
                <Slider label="RADIUS" value={draft.radius} min={0} max={24} onChange={(v) => change("radius", v)} />
                {Object.entries(draft.vars).map(([name, value]) => (
                  <Slider key={name} label={name.replace(/^--/, "").toUpperCase()} value={value} min={0} max={64} onChange={(v) => changeVar(name, v)} />
                ))}
                <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
                  <button type="button" onClick={reset} style={buttonStyle("plain")}>
                    RESET
                  </button>
                  <button type="button" onClick={() => void save()} style={buttonStyle("primary")}>
                    SAVE TO styles.css
                  </button>
                </div>
              </>
            ) : null}
          </>
        ) : null}

        {view === "fixes" ? (
          <>
            <button
              type="button"
              onClick={() => {
                measure();
                setView("fixes");
              }}
              style={{ ...buttonStyle("primary"), width: "100%", marginBottom: 8 }}
            >
              AUTO-CHECK & GENERATE FIX
            </button>
            {fixes.length === 0 ? (
              <div style={{ color: TONE.pass, lineHeight: 1.5 }}>No failures: the screen satisfies every contract check.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {fixes.map((fix, index) => (
                  <div key={fix.id} style={{ border: `1px solid ${TONE.line}`, borderRadius: 4, padding: "7px 8px", background: TONE.panel2 }}>
                    <div style={{ color: TONE.ink, fontSize: 10.5 }}>
                      {index + 1}. {fix.label}
                    </div>
                    <div style={{ color: TONE.fail, fontSize: 9.5, marginTop: 3 }}>{fix.current} → {fix.expected}</div>
                    <div style={{ color: TONE.dim, fontSize: 9.5, marginTop: 2 }}>
                      {fix.file} · {fix.selector}
                    </div>
                    <code style={{ display: "block", marginTop: 4, color: TONE.dna, fontSize: 9.5, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                      {fix.fix}
                    </code>
                  </div>
                ))}
              </div>
            )}
            <div style={{ display: "flex", gap: 6, marginTop: 10 }}>
              <button type="button" onClick={() => void copy("fixes")} disabled={fixes.length === 0} style={buttonStyle("plain")}>
                {copied === "fixes" ? "COPIED" : "COPY FIX ORDER"}
              </button>
              <button type="button" onClick={() => void applyFixes()} disabled={safeFixes.length === 0 || applying} style={buttonStyle("primary")}>
                {applying ? "APPLYING…" : `APPLY SAFE FIXES (${safeFixes.length})`}
              </button>
            </div>
          </>
        ) : null}

        {saveMessage ? (
          <div style={{ marginTop: 8, color: saveMessage.includes("failed") ? TONE.fail : TONE.pass, fontSize: 9.5, lineHeight: 1.4 }}>
            {saveMessage}
          </div>
        ) : null}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: 10, borderTop: `1px solid ${TONE.line}` }}>
        <button type="button" onClick={() => void copy("gemini")} disabled={!report} style={buttonStyle("primary")}>
          {copied === "gemini" ? "COPIED TO CLIPBOARD" : "SYNC WITH GEMINI"}
        </button>
        <button type="button" onClick={() => void copy("report")} disabled={!report} style={buttonStyle("plain")}>
          {copied === "report" ? "COPIED TO CLIPBOARD" : "COPY REPORT FOR GEMINI"}
        </button>
        <button type="button" onClick={download} disabled={!report} style={buttonStyle("plain")}>
          DOWNLOAD SNAPSHOT
        </button>
        <button type="button" onClick={measure} style={buttonStyle("plain")}>
          RE-RUN
        </button>
      </div>
    </section>
  );
}

/** Mounts the controller beside the game, not inside it: `#root` keeps its own tree and layout. */
export function installInspector() {
  if (typeof document === "undefined") return;
  if (document.querySelector("[data-ui-inspector-root]")) return;
  const host = document.createElement("div");
  host.setAttribute("data-ui-inspector-root", "");
  document.body.appendChild(host);
  createRoot(host).render(<UiInspector />);
}
