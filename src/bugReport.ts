import { APP_VERSION, DISCORD_BUG_CHANNEL, GITHUB_ISSUES_URL, ISSUE_TEMPLATE } from "./config";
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

export interface DiagnosticsInput {
  /** Null on the setup screen: a bug there has no run to describe. */
  st: GameState | null;
  visibility: string;
  viewport: { width: number; height: number };
  userAgent: string;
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
  return lines;
}

export interface BugReportInput {
  category: BugCategory;
  description: string;
  diagnostics: string[];
}

/** The clipboard block: short enough for one Discord message, structured enough to triage. */
export function bugReportMarkdown({ category, description, diagnostics }: BugReportInput): string {
  const text = description.trim() || "(no description)";
  return [
    `**BUG LOG // ${categoryLabel(category).toUpperCase()}**`,
    "",
    text,
    "",
    `**DIAGNOSTICS** (${APP_VERSION})`,
    ...diagnostics.map((line) => `- ${line}`),
    "",
    `_Pasted into ${DISCORD_BUG_CHANNEL}._`,
  ].join("\n");
}

/** The issue title: the category first, then as much of the player's own sentence as fits. */
export function bugReportTitle({ category, description }: { category: BugCategory; description: string }): string {
  const flat = description.replace(/\s+/g, " ").trim();
  const short = flat.length > 64 ? `${flat.slice(0, 61).trimEnd()}…` : flat;
  return short ? `[Bug] ${categoryLabel(category)}: ${short}` : `[Bug] ${categoryLabel(category)}`;
}

/**
 * The GitHub issue form, pre-filled through its own template so the repo's checkboxes still apply.
 * `bug_report.yml` is a form, and GitHub accepts `template=` plus `title=` and `body=` for it.
 */
export function bugReportUrl(input: BugReportInput): string {
  const params = [
    `template=${encodeURIComponent(ISSUE_TEMPLATE)}`,
    `title=${encodeURIComponent(bugReportTitle(input))}`,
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
