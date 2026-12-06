import { Component, type ErrorInfo, type ReactNode } from "react";
import { APP_VERSION, GITHUB_ISSUES_URL } from "../config";
import { crashIssueUrl, lastCrash, reportCrash, type CrashRecord } from "../game/telemetry";

/**
 * The screen behind the screen.
 *
 * `window.onerror` sees what escapes React; it never sees a render that throws, because React
 * unmounts the subtree and, before 19's `reportError`, left nothing but a blank `#root`. This class
 * is the last thing between a broken component and an empty tab: it keeps the failure, hands the
 * error and React's component stack to the same reporter the window listeners feed, and draws a card
 * that either reloads the simulation or opens the pre-filled issue.
 *
 * It sits above `App`, outside the game's own tree, so it cannot be the component that threw. The
 * recovery is a reload rather than a re-render of the child: the run lives in `App`'s state and the
 * autosave already holds the last settled day, so the honest offer is "come back to the last save",
 * not "pretend the tree that just threw is fine".
 */

interface Props {
  children: ReactNode;
}

interface State {
  failed: boolean;
  record: CrashRecord | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false, record: null };

  /** React's first ask: flip to the fallback. Reporting waits for the commit, as `didCatch` does. */
  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    const record = reportCrash("render", error, {
      stack: [error.stack, info.componentStack].filter(Boolean).join("\n\n"),
    });
    this.setState({ record });
  }

  /** The card's facts: the run if the reporter could read it, the setup screen otherwise. */
  private facts(record: CrashRecord | null): string {
    if (!record?.run) return "NO RUN IN PROGRESS";
    const { chair, day, seed } = record.run;
    return `DAY ${day} · SEED ${seed} · ${chair === "cure" ? "CURE" : "PATHOGEN"} CHAIR`;
  }

  render() {
    if (!this.state.failed) return this.props.children;

    // `didCatch` lands one commit after the fallback, so the first paint reads the announced record
    // instead; either way the card has a link, and the issue form is the fallback for the fallback.
    const record = this.state.record ?? lastCrash();
    const message = record?.message ?? "A screen failed to render.";
    return (
      <div className="crash-fallback" role="alert" aria-live="assertive">
        <div className="crash-card">
          <p className="crash-head">SIMULATION HALTED · {APP_VERSION}</p>
          <p className="crash-line">{message}</p>
          <p className="crash-meta">{this.facts(record)}</p>
          <p className="crash-note">
            The last autosave is still on this browser: reloading resumes the run from its last settled
            day. The crash is already packaged — the report carries the version, the chair, the day and
            the seed, not your keys or your strain name.
          </p>
          <div className="crash-actions">
            <button
              type="button"
              className="crash-retry"
              onClick={() => window.location.reload()}
              title="Reload and resume from the last autosave"
            >
              RELOAD SIMULATION
            </button>
            <a
              className="crash-report"
              href={record ? crashIssueUrl(record) : GITHUB_ISSUES_URL}
              target="_blank"
              rel="noreferrer noopener"
              title="Open a GitHub issue with this crash already written in it"
            >
              REPORT CRASH TO GITHUB ↗
            </a>
          </div>
        </div>
      </div>
    );
  }
}
