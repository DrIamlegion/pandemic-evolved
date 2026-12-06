import { createElement } from "react";
import type { ErrorInfo, ReactElement } from "react";
import { ErrorBoundary } from "../src/components/ErrorBoundary";
import { renderToStaticMarkup } from "react-dom/server";
import { SidePanel } from "../src/components/SidePanel";
import type { RailSection } from "../src/components/SidePanel";
import { StartScreen, beginConfig } from "../src/components/StartScreen";
import { AwardBody, MapView, SampleBody } from "../src/components/MapView";
import { defaultManifesto } from "../src/game/manifesto";
import { TheatreChrome } from "../src/components/TheatreChrome";
import { BugReportModal } from "../src/components/BugReportModal";
import { startGame, stepDay, totals } from "../src/game/sim";
import type { GameState } from "../src/game/types";
// The plate's highlight rule, exported so the suite can hold the country list to the same state the
// pointer produces without a browser or a WebGL canvas.
export { PICK_ZOOM, cameraTargetFor, focusZoomFor, mapHighlight } from "../src/mapFocus";
export { REGION_LONLAT } from "../src/game/map";

/**
 * The two screens the cure mode touched, mounted as real React: the rail in both chairs, and the
 * setup screen with its side choice. A panel that only exists inside a conditional branch has to
 * actually render to pass, which is the point of rendering the component instead of grepping it.
 *
 * The rail is three tabs now, so each room is rendered on its own: `initialTab` is the same prop the
 * app ships, which keeps the suite reading the real component rather than a test-only branch.
 * `renderDefaultRail` is the other half of that: it passes no room at all, so the component's own
 * default (actions, or the picked country's dossier) is what renders.
 */

function run(mode: "pathogen" | "cure"): GameState {
  const st = startGame({
    diseaseName: "HARNESS",
    pathogen: "virus",
    difficulty: "normal",
    origin: "usa",
    seed: 11,
    mode,
  });
  for (let i = 0; i < 8; i++) stepDay(st);
  // Both purses are filled so the buttons are live: this covers what the panel prints, not what the
  // levers cost.
  st.credits = 20;
  st.budget = 40;
  return st;
}

const noop = () => {};

function rail(
  st: GameState,
  tab: RailSection = "status",
  pickedRegion: string | null = "usa",
): string {
  return renderToStaticMarkup(
    createElement(SidePanel, {
      st,
      onBuy: noop,
      onSell: noop,
      onSpore: noop,
      onOperation: noop,
      onCure: noop,
      onOpenLab: noop,
      variant: "rail",
      pickedRegion,
      initialTab: tab,
    }),
  );
}

export const renderCureRail = (tab: RailSection = "status") => rail(run("cure"), tab);
export const renderPathogenRail = (tab: RailSection = "status") => rail(run("pathogen"), tab);

/**
 * The rail with the three institutions driven to a given state. The rail derives the stance from the
 * alert and the day a body was last hit, so the harness sets those two and lets the component do the
 * reading — nothing here re-implements the rule the simulation owns.
 */
export const renderInstitutionsRail = (
  patch: Partial<
    Record<
      "lab" | "regulator" | "media",
      { alert: number; hitDay: number | null; hack?: number; bribe?: number; trial?: number }
    >
  >,
  tab: RailSection = "status",
): string => {
  const st = run("pathogen");
  for (const [id, next] of Object.entries(patch) as [
    "lab" | "regulator" | "media",
    { alert: number; hitDay: number | null; hack?: number; bribe?: number; trial?: number },
  ][]) {
    st.institutions[id].alert = next.alert;
    st.institutions[id].hitDay = next.hitDay;
    // The reading under the bar is read from the run's own record of the last operation, so the
    // harness sets that record and lets the component do the reading.
    if (next.hack !== undefined) st.ops.hack = next.hack;
    if (next.bribe !== undefined) st.ops.bribe = next.bribe;
    if (next.trial !== undefined) st.ops.trial = next.trial;
  }
  return rail(st, tab);
};

/** The rail the way the app mounts it: no room named, so its own default decides. */
function railDefault(st: GameState, pickedRegion: string | null): string {
  return renderToStaticMarkup(
    createElement(SidePanel, {
      st,
      onBuy: noop,
      onSell: noop,
      onSpore: noop,
      onOperation: noop,
      onCure: noop,
      variant: "rail",
      pickedRegion,
    }),
  );
}

export const renderDefaultRail = (
  mode: "pathogen" | "cure" = "pathogen",
  pickedRegion: string | null = null,
) => railDefault(run(mode), pickedRegion);

/**
 * The laboratory page. The fourth tab is part of its tab bar, so rendering the page is enough to
 * hold the pathogen-specific label and its one-sentence explanation to the component, without
 * adding a test-only "open the special room" prop.
 */
export const renderLabTab = (pathogen: "virus" | "bacteria" | "fungus"): string => {
  const st = startGame({
    diseaseName: "HARNESS",
    pathogen,
    difficulty: "normal",
    origin: "usa",
    seed: 11,
    mode: "pathogen",
  });
  st.dna = 100;
  return renderToStaticMarkup(
    createElement(SidePanel, {
      st,
      onBuy: noop,
      onSell: noop,
      onSpore: noop,
      onOperation: noop,
      onCure: noop,
      onOpenLab: noop,
      onUnique: () => null,
      variant: "lab",
    }),
  );
};
/** The region room with nothing picked: the rail's own empty state. */
export const renderEmptyRegionRail = (mode: "pathogen" | "cure" = "pathogen") =>
  rail(run(mode), "region", null);

/**
 * The open layout's chrome. It has no rail, so the world's levers have to exist here as a strip of
 * their own; the pathogen's chair passes no `onCure` and must render exactly as before.
 */
function chrome(st: GameState, picked: string | null, onCure?: () => void): string {
  return renderToStaticMarkup(
    createElement(TheatreChrome, {
      st,
      totals: totals(st),
      alertAvg: 40,
      threat: "LOW",
      speed: 1,
      onSpeed: noop,
      onOpenLab: onCure ? undefined : noop,
      onCure,
      pickedRegion: picked,
    }),
  );
}

export const renderCureTheatre = (picked: string | null = "usa") => chrome(run("cure"), picked, noop);
export const renderPathogenTheatre = () => chrome(run("pathogen"), "usa");

export function renderStart(): string {
  return renderToStaticMarkup(createElement(StartScreen, { onStart: noop }));
}

/** The field report as a player sees it, with the run's diagnostics and both exits in place. */
export function renderBugReport(st: GameState | null): string {
  return renderToStaticMarkup(createElement(BugReportModal, { st, onClose: noop }));
}

// The card's own Esc handler, so the suite can hold the close key without a browser.
export { handleDialogKey } from "../src/components/BugReportModal";
// The report's words, read through the same bundle the card renders from: `src/` uses extensionless
// imports, which node cannot load on its own, so the suite gets the module here instead.
export * as bugReport from "../src/bugReport";
// The crash net's wording and its issue link, read through the bundle for the same reason.
export * as telemetry from "../src/game/telemetry";
export { ErrorBoundary };

/**
 * The boundary as React drives it, replayed against a real instance of the class the app mounts: the
 * static derivation flips the state, the commit hands the error to the reporter, and the fallback is
 * what renders. `renderToStaticMarkup` cannot run an error boundary — server rendering rethrows
 * instead of catching — so the suite performs those same three steps rather than mount a DOM.
 */
export function renderErrorBoundary(error: Error): string {
  const instance = new ErrorBoundary({ children: null });
  Object.assign(instance.state, ErrorBoundary.getDerivedStateFromError());
  instance.componentDidCatch(error, { componentStack: "\n    at Boom (boom.tsx:3:9)" } as ErrorInfo);
  return renderToStaticMarkup(instance.render() as ReactElement);
}

/**
 * The plate exactly as the setup mounts it, pointed at one country by the list. The rule tests hold
 * the precedence; this holds the wiring between the rule and what the DOM rings, which is the only
 * part a player's eye can check without a browser.
 */
/**
 * The two markers the plate draws on a country, mounted as the plate mounts them. Both pay DNA, so
 * the suite can hold the rule that only the award wears the helix — two helix pills under one
 * country read as one award drawn twice, which is the bug this renders for.
 */
export function renderAwardMarkup(): string {
  return renderToStaticMarkup(
    createElement(
      "div",
      { className: "award-sample" },
      createElement("div", { className: "map-bubble" }, createElement(AwardBody, { amount: 3 })),
      createElement("div", { className: "map-sample" }, createElement(SampleBody, { amount: 4 })),
    ),
  );
}

export function renderSetupPlate(preview: string | null): string {
  return renderToStaticMarkup(
    createElement(MapView, { states: null, selected: null, mode: "setup", preview, onSelect: noop }),
  );
}

/**
 * A run begun from an origin the setup flow picked, through the same `beginConfig` the begin button
 * calls: the test that uses this starts from the option list, so the list has to be a door into the
 * game, not a decoration next to a map that may never arrive.
 */
export function startFromOrigin(origin: string, seed: number): GameState {
  const cfg = beginConfig({
    name: "HARNESS",
    pathogen: "bacteria",
    difficulty: "normal",
    origin,
    genes: [],
    scenario: "standard",
    seed,
    mode: "pathogen",
    manifesto: defaultManifesto,
  });
  return startGame({ ...cfg, titan: true, live: true });
}
