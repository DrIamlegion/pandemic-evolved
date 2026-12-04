import {
  APP_VERSION,
  DESKTOP_ISSUE_TEMPLATE,
  DISCORD_BUG_CHANNEL,
  GITHUB_ISSUES_URL,
  MOBILE_ISSUE_TEMPLATE,
} from "./config";
import { DIFFICULTIES, PATHOGENS } from "./game/evolution";
import { REGION_BY_ID } from "./game/regions";
import type { GameState } from "./game/types";

/**
 * The three texts a field report is made of: what the player says, what the run can prove, and the
 * one line that turns a finished run into a post for the community.
 *
 * Kept out of the component and free of React so the suite can hold the exact wording, the issue URL
 * and the privacy line without rendering anything. Nothing here reads the clock, storage or the DOM:
 * the caller passes the tab state and the viewport in, which is also what keeps the module usable
 * from a node test.
 *
 * Privacy is a rule, not a promise: the diagnostics carry the run (seed, day, chair, origin) and a
 * *summary* of browser and OS. The raw user agent, the page URL, the player's strain name and the
 * career record never leave the tab, so a report cannot leak more than the letters the player types.
 */

export type BugCategory = "visual" | "gameplay" | "audio" | "other";

export const BUG_CATEGORIES: { id: BugCategory; label: string }[] = [
  { id: "visual", label: "Visual / Map" },
  { id: "gameplay", label: "Gameplay / Balance" },
  { id: "audio", label: "Audio / Controls" },
  { id: "other", label: "Other" },
];

export function categoryLabel(id: BugCategory): string {
  return BUG_CATEGORIES.find((entry) => entry.id === id)?.label ?? "Other";
}

const BROWSERS: [RegExp, string][] = [
  // Order is the whole parse: Edge and Opera both present themselves as Chrome, and Safari's token
  // is the only one a Chrome user agent does not carry.
  [/Edg\/(\d+)/, "Edge"],
  [/OPR\/(\d+)/, "Opera"],
  [/Firefox\/(\d+)/, "Firefox"],
  [/Chrome\/(\d+)/, "Chrome"],
  [/Version\/(\d+)[^)]*Safari/, "Safari"],
];

/** A browser and OS summary, never the raw user agent: "Chrome 141 on Windows". */
export function browserSummary(ua: string): string {
  const os = /Windows NT/.test(ua)
    ? "Windows"
    : /iPhone|iPad|iPod/.test(ua)
      ? "iOS"
      : /Android/.test(ua)
        ? "Android"
        : /Mac OS X/.test(ua)
          ? "macOS"
          : /CrOS/.test(ua)
            ? "ChromeOS"
            : /Linux|X11/.test(ua)
              ? "Linux"
              : "an unknown OS";
  for (const [pattern, name] of BROWSERS) {
    const hit = pattern.exec(ua);
    if (hit) return `${name} ${hit[1]} on ${os}`;
  }
  return `an unknown browser on ${os}`;
}

/**
 * The runtime a report came from. Detected once, when the card opens, so the badge, the stamp and
 * the issue form cannot disagree with the diagnostics underneath them.
 */
export type Platform = "mobile" | "desktop";
export type DisplayMode = "standalone" | "embed" | "browser";

export interface EnvironmentInput {
  /** `matchMedia('(hover: none)')` — a device with no pointer that can hover. */
  hoverNone: boolean;
  /** `matchMedia('(pointer: coarse)')` — the primary pointer is a finger. */
  coarsePointer: boolean;
  /** `navigator.maxTouchPoints`; a touch laptop keeps a fine pointer and stays desktop. */
  touchPoints: number;
  /** `matchMedia('(display-mode: standalone)')` — installed to the home screen. */
  standaloneMedia: boolean;
  /** iOS Safari's own flag for a home-screen launch, which predates the media query. */
  navigatorStandalone: boolean;
  /** The tab is inside another document: itch.io serves the game in an iframe. */
  embedded: boolean;
  width: number;
  height: number;
}

export interface Environment {
  platform: Platform;
  display: DisplayMode;
  orientation: "Portrait" | "Landscape";
  /** "Mobile / Touch" or "Desktop". */
  label: string;
  /** "Standalone PWA", "itch.io Embed" or "Direct Browser". */
  displayLabel: string;
  /** `420×912`; kept apart from the orientation so the stamp and the form can share it. */
  viewport: string;
  /** The chip in the card: `DETECTED: MOBILE / PWA`. */
  badge: string;
  /** The one line a Discord post or an issue body leads with. */
  stamp: string;
}

const DISPLAY_LABEL: Record<DisplayMode, string> = {
  standalone: "Standalone PWA",
  embed: "itch.io Embed",
  browser: "Direct Browser",
};

/**
 * The environment rule, kept pure: the modal reads the browser's flags and this turns them into the
 * one vocabulary the badge, the stamp, the clipboard block and the issue form all use.
 */
export function detectEnvironment(input: EnvironmentInput): Environment {
  const platform: Platform =
    input.hoverNone || (input.touchPoints > 0 && input.coarsePointer) ? "mobile" : "desktop";
  const display: DisplayMode =
    input.standaloneMedia || input.navigatorStandalone
      ? "standalone"
      : input.embedded
        ? "embed"
        : "browser";
  const orientation = input.width >= input.height ? "Landscape" : "Portrait";
  const viewport = `${input.width}×${input.height}`;
  const label = platform === "mobile" ? "Mobile / Touch" : "Desktop";
  const displayLabel = DISPLAY_LABEL[display];
  const badge =
    platform === "desktop"
      ? "DETECTED: DESKTOP"
      : display === "standalone"
        ? "DETECTED: MOBILE / PWA"
        : display === "embed"
          ? "DETECTED: MOBILE / EMBED"
          : "DETECTED: MOBILE / TOUCH";
  return {
    platform,
    display,
    orientation,
    label,
    displayLabel,
    viewport,
    badge,
    stamp: `${APP_VERSION} | ${label} | ${displayLabel} | ${viewport} ${orientation}`,
  };
}

export interface DiagnosticsInput {
  /** Null on the setup screen: a bug there has no run to describe. */
  st: GameState | null;
  visibility: string;
  viewport: { width: number; height: number };
  userAgent: string;
  /** Omitted only where there is no browser to read (the node render harness). */
  environment?: Environment;
}

/** The report's diagnostic block, one line per fact, already ordered for reading. */
export function diagnosticsLines(input: DiagnosticsInput): string[] {
  const { st } = input;
  const lines = [`App: Pandemic: Evolved ${APP_VERSION}`];
  if (st) {
    const pathogen = PATHOGENS[st.pathogen];
    const difficulty = DIFFICULTIES[st.difficulty];
    const origin = REGION_BY_ID[st.origin]?.name ?? st.origin;
    lines.push(
      `Mode: ${st.mode === "cure" ? "Cure (the world)" : "Pathogen"}`,
      `Run: day ${st.day} · seed ${st.seed} · ${st.phase}`,
      `Chair: ${st.mode === "cure" ? "world response" : pathogen.name} · ${difficulty.name} · origin ${origin}`,
    );
  } else {
    lines.push("Mode: none — setup screen");
  }
  lines.push(
    `Tab: ${input.visibility}`,
    `Viewport: ${input.viewport.width}×${input.viewport.height}`,
    `Browser: ${browserSummary(input.userAgent)}`,
  );
  if (input.environment) {
    const env = input.environment;
    lines.push(
      `Environment: ${env.label} · ${env.displayLabel} · ${env.viewport} ${env.orientation}`,
    );
  }
  return lines;
}

export interface BugReportInput {
  category: BugCategory;
  description: string;
  diagnostics: string[];
  /** The platform decides the issue form and the `[MOBILE]` / `[DESKTOP]` tag. */
  environment?: Environment;
}

/** The clipboard block: short enough for one Discord message, structured enough to triage. */
export function bugReportMarkdown({ category, description, diagnostics, environment }: BugReportInput): string {
  const text = description.trim() || "(no description)";
  const tag = (environment?.platform ?? "desktop") === "mobile" ? "[MOBILE]" : "[DESKTOP]";
  return [
    `**${tag} BUG LOG // ${categoryLabel(category).toUpperCase()}**`,
    "",
    text,
    "",
    `**DIAGNOSTICS** (${APP_VERSION})`,
    ...diagnostics.map((line) => `- ${line}`),
    "",
    `_Pasted into ${DISCORD_BUG_CHANNEL}._`,
  ].join("\n");
}

/**
 * The issue title: the platform prefix the form's own `title:` carries (`[Mobile]: `), the category,
 * then as much of the player's sentence as fits.
 */
export function bugReportTitle({
  category,
  description,
  platform = "desktop",
}: {
  category: BugCategory;
  description: string;
  platform?: Platform;
}): string {
  const flat = description.replace(/\s+/g, " ").trim();
  // The platform prefix costs up to 10 characters, so the sentence is cut shorter than it was
  // before the prefix existed: the whole title stays under 90 characters.
  const short = flat.length > 56 ? `${flat.slice(0, 53).trimEnd()}…` : flat;
  const head = `${platform === "mobile" ? "[Mobile]:" : "[Desktop]:"} ${categoryLabel(category)}`;
  return short ? `${head}: ${short}` : head;
}

/**
 * The GitHub issue form, pre-filled through the template that matches the detected platform, so the
 * mobile and desktop queues are separated at the source and the form's labels still apply.
 */
export function bugReportUrl(input: BugReportInput): string {
  const platform = input.environment?.platform ?? "desktop";
  const params = [
    `template=${encodeURIComponent(platform === "mobile" ? MOBILE_ISSUE_TEMPLATE : DESKTOP_ISSUE_TEMPLATE)}`,
    `title=${encodeURIComponent(
      bugReportTitle({ category: input.category, description: input.description, platform }),
    )}`,
    `body=${encodeURIComponent(bugReportMarkdown(input))}`,
  ];
  return `${GITHUB_ISSUES_URL}?${params.join("&")}`;
}

/** The result as the card names it, from the side that was played. */
export function outcomeLabel(st: GameState): string {
  if (st.mode === "cure") {
    if (st.phase === "lost") return st.ending === "eradication" ? "OUTBREAK ERADICATED" : "CURE HOLDS";
    return st.ending === "burnout" ? "NOBODY ANSWERED" : "THE PROGRAMME FAILED";
  }
  return st.phase === "won" ? "OUTBREAK COMPLETE" : "HUMANITY SURVIVES";
}

export interface RunSummaryInput {
  st: GameState;
  /**
   * The link that rebuilds this run — the challenge URL, which carries the seed, origin, pathogen
   * and difficulty. It is the payload of the post: a pasted score is one click from being played.
   */
  runUrl: string;
  /** The synergies the dossier recorded, by name; empty when the run locked none. */
  synergies: string[];
}

/** The after-action post: one compact block a finished run can paste into the community. */
export function runSummaryMarkdown({ st, runUrl, synergies }: RunSummaryInput): string {
  const origin = REGION_BY_ID[st.origin]?.name ?? st.origin;
  const chair =
    st.mode === "cure"
      ? `the world (cure) · ${DIFFICULTIES[st.difficulty].name}`
      : `${PATHOGENS[st.pathogen].name} · ${DIFFICULTIES[st.difficulty].name}`;
  const lines = [
    `**AFTER-ACTION REPORT // PANDEMIC: EVOLVED ${APP_VERSION}**`,
    `- Outcome: ${outcomeLabel(st)}`,
    `- Chair: ${chair}`,
    `- Origin: ${origin} · ended day ${st.day}`,
    `- Seed: ${st.seed}`,
    `- Synergies: ${synergies.length ? synergies.join(" · ") : "none this run"}`,
  ];
  // The link comes last and on its own line: Discord turns a bare URL into the one card a reader
  // can click, and the bullets above stay scannable as text.
  if (runUrl) lines.push("", "**▶ PLAY THIS RUN**", runUrl);
  return lines.join("\n");
}
