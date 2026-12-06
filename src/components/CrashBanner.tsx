import { useEffect, useState } from "react";
import { APP_VERSION } from "../config";
import { crashIssueUrl, dismissCrash, lastCrash, subscribeToCrashes, type CrashRecord } from "../game/telemetry";

/**
 * The card a catcher asks the player for: one line of what broke, the run it broke on, and the link
 * that files it.
 *
 * It is an `aside` with `role="alert"` rather than a dialog on purpose. A crash can land on any
 * screen — including one whose own React tree is the thing that threw — so the card is mounted once
 * beside the app instead of inside it, sits in the corner, and never takes focus or the pointer the
 * player was using. Dismissing it drops the record; the session keeps running.
 */
export function CrashBanner() {
  const [crash, setCrash] = useState<CrashRecord | null>(() => lastCrash());

  useEffect(() => subscribeToCrashes(setCrash), []);

  // A render crash is drawn by `ErrorBoundary` as a full-screen card carrying both exits: two
  // reports of one crash would be one too many.
  if (!crash || crash.kind === "render") return null;

  return (
    <aside className="crash-banner" role="alert" aria-live="assertive">
      <p className="crash-head">CRASH LOGGED · {APP_VERSION}</p>
      <p className="crash-line">{crash.message}</p>
      <p className="crash-meta">
        {crash.run
          ? `DAY ${crash.run.day} · SEED ${crash.run.seed} · ${crash.run.chair === "cure" ? "CURE" : "PATHOGEN"} CHAIR`
          : "SETUP SCREEN"}
      </p>
      <div className="crash-actions">
        <a
          className="crash-report"
          href={crashIssueUrl(crash)}
          target="_blank"
          rel="noreferrer noopener"
          title="Open a GitHub issue with this crash already written in it"
        >
          REPORT CRASH TO GITHUB ↗
        </a>
        <button type="button" className="crash-dismiss" onClick={dismissCrash}>
          DISMISS
        </button>
      </div>
    </aside>
  );
}
