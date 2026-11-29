import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { RegionDef, RegionState } from "../game/types";
import { fmtCount } from "../game/format";
import { borderStatusFor, regionClipFor, regionFieldFor } from "./regionReport";

/**
 * The picked country's field report: the only part of the rail that shows the social layer as a place
 * rather than as numbers. It is deliberately short — a 16:9 window, four bars, one sentence and three
 * pills — because it sits in a 396px rail and has to be read at a glance, not studied.
 *
 * The window is a Google Flow clip chosen by the country's own state (`regionReport.ts`); when that
 * state has no clip, or the only clip it had fails to load, the window draws a tactical plate of the
 * country's own numbers instead of showing the same smugglers' dock for half the world.
 */

const METERS: Array<{
  key: "fear" | "econStrain" | "unrest" | "compliance";
  label: string;
  color: string;
  icon: ReactNode;
}> = [
  {
    key: "fear",
    label: "FEAR",
    color: "var(--dna)",
    icon: (
      <>
        <path d="M1 6s2-3.4 5-3.4S11 6 11 6s-2 3.4-5 3.4S1 6 1 6Z" />
        <circle cx="6" cy="6" r="1.5" />
      </>
    ),
  },
  {
    key: "econStrain",
    label: "ECONOMY",
    color: "var(--holo)",
    icon: <path d="M2 10V6M6 10V3M10 10V7" />,
  },
  {
    key: "unrest",
    label: "UNREST",
    color: "var(--let)",
    icon: (
      <path d="M6 1.5c2.4 2.4 3.4 4 3.4 5.6A3.4 3.4 0 0 1 6 10.5a3.4 3.4 0 0 1-3.4-3.4C2.6 5.6 3.6 4 6 1.5Z" />
    ),
  },
  {
    key: "compliance",
    label: "COMPLIANCE",
    color: "var(--inf)",
    icon: <path d="M2 6.5 4.8 9 10 3.5" />,
  },
];

const BORDERS: Array<{ key: "air" | "sea" | "land"; label: string }> = [
  { key: "air", label: "AIR" },
  { key: "sea", label: "SEA" },
  { key: "land", label: "LAND" },
];

export function RegionFeed({
  def,
  rs,
  cure = 0,
  capacity = 0,
}: {
  def: RegionDef;
  rs: RegionState;
  cure?: number;
  capacity?: number;
}) {
  // Which clip failed, not a boolean: a new state brings a new src, and that one deserves its own try.
  const [broken, setBroken] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const clip = regionClipFor(rs, def, cure, capacity);
  const feed = clip !== null && broken !== clip.src ? clip : null;
  const borders = borderStatusFor(rs);
  const line = regionFieldFor(rs, def, cure, capacity);
  const share = Math.min(1, rs.infected / Math.max(1, def.pop));

  // The window keeps one <video> node and swaps its source, rather than keying a new one per clip:
  // a keyed swap left the previous element in the DOM, so the rail slowly stacked live feeds on top
  // of each other. Re-setting the source is also what makes the browser start the new clip.
  useEffect(() => {
    const el = video.current;
    if (!el || !feed) return;
    el.load();
    void el.play().catch(() => {});
  }, [feed?.src]);

  return (
    <section className="ground" aria-label={`Field report ${def.name}`} data-shot={feed?.shot ?? "telemetry"}>
      <div className="gnn" data-feed={feed ? "on" : "off"}>
        <video
          ref={video}
          className="gnn-video"
          src={feed?.src}
          poster={feed?.poster}
          autoPlay
          loop
          muted
          playsInline
          preload="metadata"
          aria-hidden="true"
          onError={() => feed && setBroken(feed.src)}
        />
        {!feed && (
          // No feed for this state, or the only one it had is gone: the panel draws the tactical
          // plate it owns rather than putting the same clip in every country with that status.
          <div className="gnn-telemetry" aria-hidden="true">
            <span className="gt-kicker">SAT-LINK · {def.name.toUpperCase()}</span>
            <span className="gt-rows">
              <span className="gt-row">
                <i>POP</i>
                <b>{fmtCount(def.pop)}</b>
              </span>
              <span className="gt-row">
                <i>BORDER</i>
                <b>{borders.air ? "OPEN" : "SEALED"}</b>
              </span>
              <span className="gt-row">
                <i>INFECTED</i>
                <b>{`${(share * 100).toFixed(1)}%`}</b>
              </span>
            </span>
            <span className="gt-scan" />
          </div>
        )}
        <div className="gnn-bar">
          <span className="gnn-live">
            <span className="gnn-dot" aria-hidden="true" />
            GNN LIVE
          </span>
          <span className="gnn-sep" aria-hidden="true">
            •
          </span>
          <span className="gnn-place">{def.name.toUpperCase()}</span>
        </div>
        {/* A 150ms studio cut, not a crossfade: the window changes source like a live feed. */}
        <span className="gnn-cut" aria-hidden="true" />
      </div>

      <div className="ground-meters">
        {METERS.map(({ key, label, color, icon }) => {
          const value = Math.max(0, Math.min(100, Number(rs[key]) || 0));
          return (
            <div className="gm" key={key}>
              {/* Icon and label on the left, the figure on the right of the same line; the bar
                  is the row's second line, so a number never drops below its label. */}
              <span className="gm-row">
                <span className="gm-head">
                  <svg className="gm-icon" viewBox="0 0 12 12" aria-hidden="true" style={{ stroke: color }}>
                    {icon}
                  </svg>
                  {label}
                </span>
                <span className="gm-value">{Math.round(value)}</span>
              </span>
              <span className="gm-track" role="img" aria-label={`${label} ${Math.round(value)} of 100`}>
                <span className="gm-fill" style={{ width: `${Math.max(2, value)}%`, background: color }} />
              </span>
            </div>
          );
        })}
      </div>

      <p className="ground-line">{line}</p>

      <div className="ground-borders" aria-label="Borders">
        {BORDERS.map(({ key, label }) => {
          const open = borders[key];
          return (
            <span
              key={key}
              className={`bd-pill${open ? " is-open" : " is-shut"}`}
              data-border={key}
              data-state={open ? "open" : "shut"}
            >
              {label}
              <b>{open ? "OPEN" : "SHUT"}</b>
            </span>
          );
        })}
      </div>
    </section>
  );
}
