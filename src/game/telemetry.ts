import {
  APP_VERSION,
  AUTO_BUG_LABEL,
  BUG_LABEL,
  DESKTOP_PLATFORM_LABEL,
  GITHUB_ISSUES_URL,
  MOBILE_PLATFORM_LABEL,
} from "../config";
import { readEnvironment } from "../environment";
import type { Platform } from "../bugReport";
import type { GameState } from "./types";

/**
 * The tab's crash net.
 *
 * A static build has no server to catch a stack trace, so the only two things that can happen to a
 * crash are a console line the player never reads and a GitHub issue nobody files. This module is
 * the third: `error` and `unhandledrejection` are caught once, and a render error is handed in by
 * `ErrorBoundary` through the same door, so all three arrive as one record — the app's version, the
 * chair, the day and the seed — and one card whose link opens a written issue. When the owner has set
 * a Sentry DSN the same record is forwarded there too; with no DSN nothing leaves the tab but the
 * click the player makes.
 *
 * Nothing here reads the run itself: the app installs a reader, so a crash on the setup screen and a
 * crash on day 400 both describe what was actually open. The record carries a *summary* of the
 * browser, never the raw user agent or the page URL, which is the same privacy line `bugReport.ts`
 * draws for a typed report.
 *
 * A crash is view state, not run state: the record is stamped with the wall clock because a reader
 * needs to know *when* it happened, and the simulation never sees it.
 */

export type CrashKind = "error" | "rejection" | "render";

const KIND_LABEL: Record<CrashKind, string> = {
  error: "uncaught error",
  rejection: "unhandled promise",
  render: "render error",
};

/** The run the crash interrupted. Null on the setup screen, where there is no run to describe. */
export interface CrashRun {
  chair: "pathogen" | "cure";
  day: number;
  seed: number;
}

export interface CrashRecord {
  /** The thrown value as one readable line. */
  message: string;
  /** The message with its numbers removed: two crashes of the same bug share it. */
  signature: string;
  stack: string | null;
  kind: CrashKind;
  /** ISO stamp; diagnostics only, never gameplay. */
  at: string;
  /** "Chrome 141 on Windows" — the summary, not the user agent. */
  browser: string;
  run: CrashRun | null;
}

const MESSAGE_LIMIT = 240;
const SIGNATURE_LIMIT = 120;
const STACK_LIMIT = 4000;
/** A crash loop can throw in every frame: five forwards is a report, fifty is an attack. */
const SENTRY_LIMIT = 5;

function firstLine(text: string): string {
  const line = text.split("\n", 1)[0]?.trim() ?? "";
  return line.length > MESSAGE_LIMIT ? `${line.slice(0, MESSAGE_LIMIT - 1)}…` : line;
}

/** What was thrown, as one line: an `Error`, a string, or whatever a promise rejected with. */
export function crashMessage(value: unknown): string {
  if (value instanceof Error) return firstLine(value.message) || value.name || "an unnamed error";
  if (typeof value === "string") return firstLine(value) || "an empty rejection";
  if (value && typeof value === "object") {
    const message = (value as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return firstLine(message);
    try {
      return firstLine(JSON.stringify(value));
    } catch {
      return "an unprintable rejection";
    }
  }
  if (value === undefined || value === null) return "an empty rejection";
  return firstLine(String(value));
}

/** The stack, when the thrown value kept one. A rejection with a string reason has none. */
export function crashStack(value: unknown): string | null {
  const stack = value instanceof Error ? value.stack : (value as { stack?: unknown } | null)?.stack;
  if (typeof stack !== "string" || !stack.trim()) return null;
  return stack.length > STACK_LIMIT ? `${stack.slice(0, STACK_LIMIT)}\n…` : stack;
}

/**
 * The dedupe key. Two crashes of one bug differ only in their numbers — a day, a count, a build
 * hash — so stripping them is what lets a second report of the same crash be recognised as one.
 */
export function crashSignature(message: string): string {
  const flat = message
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\b[0-9a-f]{8,}\b/g, "#")
    .replace(/\d+/g, "#")
    .replace(/#{2,}/g, "#")
    .trim();
  return flat.slice(0, SIGNATURE_LIMIT).trim();
}

/** The run as a crash report states it: the chair, the day and the seed, and nothing else. */
export function runFacts(st: GameState | null): CrashRun | null {
  if (!st) return null;
  return { chair: st.mode === "cure" ? "cure" : "pathogen", day: st.day, seed: st.seed };
}

/** The report's diagnostic block, one line per fact, already ordered for reading. */
export function crashDiagnostics(record: CrashRecord): string[] {
  const lines = [
    `App: Pandemic: Evolved ${APP_VERSION}`,
    `Crash: ${KIND_LABEL[record.kind]} at ${record.at}`,
    `Browser: ${record.browser}`,
  ];
  if (record.run) {
    lines.push(
      `Run: day ${record.run.day} · seed ${record.run.seed}`,
      `Chair: ${record.run.chair === "cure" ? "world response (cure)" : "pathogen"}`,
    );
  } else {
    lines.push("Run: none — setup screen");
  }
  return lines;
}

/**
 * The labels a crash is filed under: the main bug queue both forms apply, the fuzzer's own queue, and
 * the platform form's label, which is what `discord-issues.yml` reads to put the thread under the
 * Mobile or Desktop forum tag. Without the last one a crash reaches Discord untagged; without `bug`
 * it falls outside the queue a typed report lands in.
 */
export function crashIssueLabels(platform: Platform): string {
  return [
    BUG_LABEL,
    AUTO_BUG_LABEL,
    platform === "mobile" ? MOBILE_PLATFORM_LABEL : DESKTOP_PLATFORM_LABEL,
  ].join(",");
}

/**
 * The one click: an ordinary link to the repository's new-issue form with the crash, the run and the
 * signature marker already in it. Nothing is posted from the tab, so a static build needs no token.
 */
export function crashIssueUrl(record: CrashRecord): string {
  const title = `[Crash] ${APP_VERSION} · ${record.message}`.slice(0, 200);
  const body = [
    `**Crash on Pandemic: Evolved ${APP_VERSION}**`,
    "",
    "```",
    record.stack ?? record.message,
    "```",
    "",
    "**DIAGNOSTICS**",
    ...crashDiagnostics(record).map((line) => `- ${line}`),
    "",
    `<!-- crash-signature: ${record.signature} -->`,
  ].join("\n");
  // The labels put a player's crash in the fuzzer's queue and in the platform queue a typed report
  // would reach; GitHub ignores them for someone who cannot label, which costs the reader nothing.
  const labels = crashIssueLabels(readEnvironment().platform);
  return (
    `${GITHUB_ISSUES_URL}?labels=${encodeURIComponent(labels)}` +
    `&title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`
  );
}

// ---- the session's own record ----------------------------------------------------------------

/** The newest crash the tab caught, or null once it has been dismissed. */
let current: CrashRecord | null = null;
const listeners = new Set<(record: CrashRecord | null) => void>();

function announce(record: CrashRecord | null) {
  current = record;
  for (const listener of listeners) listener(record);
}

/** The card's source of truth, read on mount. */
export function lastCrash(): CrashRecord | null {
  return current;
}

/** The banner's dismiss: the record is dropped, the listeners hear about it. */
export function dismissCrash() {
  if (!current) return;
  announce(null);
}

export function subscribeToCrashes(listener: (record: CrashRecord | null) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// ---- the listeners ---------------------------------------------------------------------------

interface SentryTarget {
  key: string;
  url: string;
}

/** `https://<key>@<host>/<project>` → the legacy store endpoint, which needs no SDK. */
function sentryTarget(dsn: string): SentryTarget | null {
  const match = /^https?:\/\/([^@]+)@([^/]+)\/(\d+)\/?$/.exec(dsn.trim());
  if (!match) return null;
  return { key: match[1], url: `https://${match[2]}/api/${match[3]}/store/` };
}

async function forwardToSentry(dsn: string, record: CrashRecord): Promise<void> {
  const target = sentryTarget(dsn);
  if (!target || typeof fetch !== "function") return;
  const eventId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "")
      : String(Date.now());
  await fetch(target.url, {
    method: "POST",
    mode: "cors",
    keepalive: true,
    headers: {
      "Content-Type": "application/json",
      "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${target.key}, sentry_client=pandemic-evolved/${APP_VERSION}`,
    },
    body: JSON.stringify({
      event_id: eventId,
      timestamp: record.at,
      platform: "javascript",
      level: "error",
      release: APP_VERSION,
      message: record.message,
      tags: {
        signature: record.signature,
        chair: record.run?.chair ?? "none",
        browser: record.browser,
      },
      extra: { day: record.run?.day ?? null, seed: record.run?.seed ?? null, stack: record.stack },
    }),
  });
}

/**
 * What the session knows about itself. Installed once by `installCrashReporter`; a boundary that
 * catches before the install lands still reports, with the default browser label and no forwarding.
 */
interface Session {
  browser: string;
  dsn: string;
  forwarded: number;
}

const session: Session = { browser: "an unknown runtime", dsn: "", forwarded: 0 };
let runReader: () => GameState | null = () => null;

export interface ReportOptions {
  /** A stack the thrown value did not carry — React's component stack, or an error event's site. */
  stack?: string | null;
}

/**
 * Package a crash and announce it. This is the single door: the window listeners, the error boundary
 * and any future catcher all arrive here, so the card, the signature and the Sentry forward cannot
 * disagree about what happened.
 */
export function reportCrash(kind: CrashKind, value: unknown, options: ReportOptions = {}): CrashRecord {
  const message = crashMessage(value);
  let run: CrashRun | null = null;
  try {
    run = runFacts(runReader());
  } catch {
    // A reader that itself throws is the one failure this module must survive: report the crash
    // without a run rather than lose it inside the handler that was meant to keep it.
    run = null;
  }
  const record: CrashRecord = {
    message,
    signature: crashSignature(message),
    // A caller's stack wins: the boundary hands in React's component stack appended to the error's,
    // which is strictly more than the thrown value alone carries.
    stack: options.stack?.trim() ? options.stack : crashStack(value),
    kind,
    at: new Date().toISOString(),
    browser: session.browser,
    run,
  };
  announce(record);
  if (session.dsn && session.forwarded < SENTRY_LIMIT) {
    session.forwarded += 1;
    void forwardToSentry(session.dsn, record).catch(() => {});
  }
  return record;
}

export interface CrashReporterOptions {
  /** "Chrome 141 on Windows", from `browserSummary`; the reporter never reads the user agent itself. */
  browser?: string;
  /** Overrides `VITE_SENTRY_DSN`, which is the build-time secret the deploy workflow passes in. */
  sentryDsn?: string;
}

/**
 * Install the tab's two listeners. Returns the uninstall, so a remount cannot double-report.
 *
 * `read` is called at the moment of the crash, not at install: the run that broke is the run the
 * record describes, even if the crash lands in a frame the last render never reached.
 */
export function installCrashReporter(
  read: () => GameState | null,
  options: CrashReporterOptions = {},
): () => void {
  if (typeof window === "undefined") return () => {};
  const env = (import.meta as unknown as { env?: { VITE_SENTRY_DSN?: string } }).env;
  runReader = read;
  if (options.browser) session.browser = options.browser;
  session.dsn = (options.sentryDsn ?? env?.VITE_SENTRY_DSN ?? "").trim();

  const onError = (event: ErrorEvent) => {
    const value = event.error ?? event.message ?? "an error without a message";
    const site = event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : null;
    reportCrash("error", value, {
      stack: crashStack(value) ?? site,
    });
  };
  const onRejection = (event: PromiseRejectionEvent) => reportCrash("rejection", event.reason);

  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}
