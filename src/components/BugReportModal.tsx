import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { DISCORD_BUG_CHANNEL, DISCORD_INVITE_URL } from "../config";
import {
  BUG_CATEGORIES,
  bugReportMarkdown,
  bugReportUrl,
  detectEnvironment,
  diagnosticsLines,
  type BugCategory,
  type Environment,
} from "../bugReport";
import type { GameState } from "../game/types";

/**
 * The field report: what went wrong, what the run can prove, and two ways out of the tab.
 *
 * It is a dialog for the same reason the manual is one — it opens over a live world or the setup and
 * must not resize either — but it is a form, so it owns its own keys: Esc closes, Tab stays inside,
 * and a textarea keeps the letters it is given (the app's global handler ignores typing targets and
 * returns early while this card is up).
 *
 * Nothing is sent from here. "Submit on GitHub" is an ordinary link to the repository's issue form
 * with the title and body already filled in, and the Discord path is the clipboard: a static build has
 * no endpoint to post to, and a webhook in the bundle would be a secret every player could read.
 */

/**
 * What the browser knows about this tab, read once when the card opens. Kept out of `bugReport.ts`
 * so that module stays free of the DOM and the suite can call the rule with plain flags.
 */
function readEnvironment(): Environment {
  const media = (query: string) =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(query).matches
      : false;
  return detectEnvironment({
    hoverNone: media("(hover: none)"),
    coarsePointer: media("(pointer: coarse)"),
    touchPoints: typeof navigator === "undefined" ? 0 : (navigator.maxTouchPoints ?? 0),
    standaloneMedia: media("(display-mode: standalone)"),
    navigatorStandalone:
      typeof navigator !== "undefined" &&
      (navigator as Navigator & { standalone?: boolean }).standalone === true,
    embedded: typeof window !== "undefined" && window.self !== window.top,
    width: typeof window === "undefined" ? 0 : window.innerWidth,
    height: typeof window === "undefined" ? 0 : window.innerHeight,
  });
}

/** The card's Esc, exported so the suite can hold the close key without a DOM. */
export function handleDialogKey(
  event: { key: string; preventDefault: () => void; stopPropagation: () => void },
  onClose: () => void,
): boolean {
  if (event.key !== "Escape") return false;
  event.preventDefault();
  event.stopPropagation();
  onClose();
  return true;
}

export function BugReportModal({ st, onClose }: { st: GameState | null; onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [category, setCategory] = useState<BugCategory>("visual");
  const [description, setDescription] = useState("");
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<number | null>(null);

  // Read once, on open: a viewport or a tab state that changes while the player types is not what
  // they are reporting, and a report that keeps moving is one the reader cannot trust. The platform
  // is read here too, so the badge, the stamp and the issue form all describe the same tab.
  const [environment] = useState(readEnvironment);
  const [diagnostics] = useState(() =>
    diagnosticsLines({
      st,
      visibility: typeof document === "undefined" ? "unknown" : document.visibilityState,
      viewport:
        typeof window === "undefined"
          ? { width: 0, height: 0 }
          : { width: window.innerWidth, height: window.innerHeight },
      userAgent: typeof navigator === "undefined" ? "" : navigator.userAgent,
      environment,
    }),
  );

  useEffect(() => {
    opener.current = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    return () => {
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
      const back = opener.current;
      if (back && document.contains(back)) back.focus();
    };
  }, []);

  const report = { category, description, diagnostics, environment };

  const copyReport = async () => {
    const text = bugReportMarkdown(report);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      window.prompt("Copy this report", text);
    }
    setCopied(true);
    if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    copiedTimer.current = window.setTimeout(() => setCopied(false), 2600);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (handleDialogKey(event, onClose)) return;
    if (event.key !== "Tab") return;
    const nodes = dialogRef.current?.querySelectorAll<HTMLElement>(
      'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
    );
    const list = Array.from(nodes ?? []).filter((node) => node.offsetParent !== null);
    if (!list.length) return;
    const first = list[0];
    const last = list[list.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const dialog = (
    <div className="fm-scrim">
      <div
        className="br-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="br-title"
        tabIndex={-1}
        ref={dialogRef}
        onKeyDown={onKeyDown}
      >
        <header className="fm-head">
          <span className="fm-kicker">BSL-4 // FIELD REPORT</span>
          <h2 className="fm-title" id="br-title">
            REPORT A DEFECT
          </h2>
          <button type="button" className="fm-close" onClick={onClose} aria-label="Close bug report">
            ×
          </button>
        </header>

        <div className="br-body">
          {/* What the card detected, and the line it will paste. A player can see which queue the
              report will land in before either button leaves the tab. */}
          <div className="br-env">
            <span className={`br-detect is-${environment.platform}`}>{environment.badge}</span>
            <span className="br-stamp">{environment.stamp}</span>
          </div>

          <fieldset className="br-cats">
            <legend>What went wrong</legend>
            {BUG_CATEGORIES.map((entry) => (
              <label
                key={entry.id}
                className={`br-cat${category === entry.id ? " is-active" : ""}`}
              >
                <input
                  type="radio"
                  name="bug-category"
                  value={entry.id}
                  checked={category === entry.id}
                  onChange={() => setCategory(entry.id)}
                />
                {entry.label}
              </label>
            ))}
          </fieldset>

          <label className="br-field">
            <span>What happened</span>
            <textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={4}
              maxLength={1200}
              placeholder="Day 90, sealing a border in Europe dropped the rail's alert figure to zero…"
            />
          </label>

          {/* Shown, not hidden: the player can read exactly what ships with the report before either
              button leaves the tab. */}
          <div className="br-diag">
            <span className="br-diag-title">RUN DIAGNOSTICS · NO PERSONAL DATA</span>
            <ul>
              {diagnostics.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        </div>

        <div className="br-actions">
          <a
            className="br-btn is-primary"
            href={bugReportUrl(report)}
            target="_blank"
            rel="noreferrer noopener"
          >
            SUBMIT ON GITHUB ↗
          </a>
          <button
            type="button"
            className={`br-btn${copied ? " is-copied" : ""}`}
            onClick={copyReport}
            title={bugReportMarkdown(report)}
          >
            {copied ? `Copied — paste in ${DISCORD_BUG_CHANNEL}` : "COPY REPORT FOR DISCORD"}
          </button>
          <a className="br-btn" href={DISCORD_INVITE_URL} target="_blank" rel="noreferrer noopener">
            OPEN DISCORD ↗
          </a>
        </div>

        <footer className="fm-foot">
          <span aria-live="polite">
            {copied ? `Copied — paste in ${DISCORD_BUG_CHANNEL}` : "Nothing is sent until you choose a button"}
          </span>
          <span className="fm-dot" aria-hidden="true">
            ·
          </span>
          <span>
            <b>ESC</b> closes this card
          </span>
        </footer>
      </div>
    </div>
  );

  return typeof document === "undefined" ? dialog : createPortal(dialog, document.body);
}
