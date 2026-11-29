import { useEffect, useRef, useState } from "react";
import type { FocusEvent } from "react";
import { createPortal } from "react-dom";
import { fmtCount, gameDate } from "../game/format";
import { TOTAL_POP } from "../game/regions";
import type { Totals } from "../game/sim";
import type { GameState } from "../game/types";
import { newsClipFor } from "../news/footage";
import type { NewsClip } from "../news/footage";
import { newsEventClip } from "./regionReport";
import { useReducedMotion } from "../useReducedMotion";
import type { IntelReport } from "../news/intel";
import type { Bulletin } from "./useBulletin";

interface Props {
  bulletin: Bulletin | null;
  /** The live desk's answer for this bulletin, when one arrived in time. */
  intel?: IntelReport | null;
  st: GameState;
  totals: Totals;
  onClose: () => void;
  /** Classic docks the region card in this corner, so the desk stands beside it. */
  besideCard?: boolean;
  /** The run is over: the desk stands under the result card, out of reach. */
  dormant?: boolean;
}

/**
 * The desk's footage strip: decoration over copy that already says everything. It is hidden
 * from assistive tech and takes no focus, so its only decisions are how to show the shot —
 * a clip that fails to decode takes the strip away rather than leaving a black box, and under
 * reduced motion the still stands in for the moving clip. The desk keys it on the clip, so a
 * new bulletin starts clean and a file that failed is not retried for the rest of the report.
 */
function NewsFeed({ src, poster }: NewsClip) {
  const reducedMotion = useReducedMotion();
  const [broken, setBroken] = useState(false);
  if (broken) return null;

  return (
    <div className="news-feed" aria-hidden>
      {reducedMotion ? (
        <img src={poster} alt="" />
      ) : (
        <video
          src={src}
          poster={poster}
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          onError={() => setBroken(true)}
        />
      )}
    </div>
  );
}

/**
 * The world's news desk, cutting in on a milestone. The live region speaks each
 * event as it happens and the desk is never announced on its own, so it carries
 * no `aria-hidden`: it is here to be read, and its dismiss control is a real stop
 * in the tab order rather than a focusable button inside a hidden subtree.
 *
 * It renders into a portal on `document.body`: the desk is `position: fixed`
 * for the viewport, but a fixed box still belongs to its ancestors, so any
 * ancestor that gains `transform`, `filter` or `contain` would trap it, clip it
 * to that box and re-root its `z-index`. From the body it always sits against
 * the viewport and in the root stacking order, above the chrome.
 */
export function NewsReport({
  bulletin,
  intel = null,
  st,
  totals,
  onClose,
  besideCard,
  dormant = false,
}: Props) {
  const returnTo = useRef<HTMLElement | null>(null);
  const shown = useRef(false);

  // The desk never takes focus itself: the player tabs into it, so the stop they
  // came from is where closing it should put them back. Without this the browser
  // drops focus on `<body>` and the next Tab starts over at the top of the page.
  const enterDesk = (e: FocusEvent<HTMLElement>) => {
    const from = e.relatedTarget;
    if (from instanceof HTMLElement && from !== document.body) returnTo.current = from;
  };

  // Either way it goes away — the button or the insert's own timeout — hand the
  // focus back, but only if it actually fell out of the desk.
  useEffect(() => {
    if (bulletin || !shown.current) {
      shown.current = Boolean(bulletin);
      return;
    }
    const back = returnTo.current;
    returnTo.current = null;
    shown.current = false;
    if (document.activeElement === document.body && back?.isConnected) back.focus();
  }, [bulletin]);

  if (!bulletin) return null;

  const deadShare = totals.dead / TOTAL_POP;
  // The live desk's strap and verdict win when it answered in time; the local rule is the fallback,
  // so a run without a key (or with a slow model) reads exactly as it did before.
  const breaking = intel?.isBreaking ?? (deadShare > 0.01 || st.cure >= 50);
  const strap = intel?.strap ?? (breaking ? "BREAKING" : "DEVELOPING");
  const headline = intel?.headline ?? bulletin.text;
  // A live desk cuts to what is happening: while a country is rioting or running a smuggling line,
  // that is the picture, whatever the bulletin was already showing. Quiet worlds keep the topic's
  // own footage, so a cure milestone still cuts to the lab.
  const clip = newsEventClip(st) ?? newsClipFor(bulletin.topic, bulletin.id);

  const desk = (
    <aside
      className={`news-report${besideCard ? " news-beside-card" : ""}${breaking ? " is-breaking" : ""}`}
      aria-label="Global News Network bulletin"
      inert={dormant || undefined}
      onFocus={enterDesk}
    >
      <div className="news-bug">
        <span className="news-live">
          <i />
          LIVE
        </span>
        <span className="news-net">GNN NEWS</span>
        <span className="news-net-name">GLOBAL NEWS NETWORK</span>
        <span className="news-clock">{gameDate(bulletin.day)}</span>
        <button type="button" className="news-close" onClick={onClose} aria-label="Dismiss bulletin">
          ×
        </button>
      </div>

      {/* A desk cuts in with a strap, not with a fade: the band runs under the bug on a breaking
          report, which is also what tells the red border apart from a decorative one. */}
      {breaking && <div className="news-alert" aria-hidden />}

      {/* The desk cuts to footage behind its strap, between the bug and the copy. */}
      {clip && <NewsFeed key={`${bulletin.id}-${clip.src}`} {...clip} />}

      {/* The desk cuts rather than fades: a single scanline/static pass on every new bulletin. */}
      <span key={`cut-${bulletin.id}`} className="news-cut" aria-hidden="true" />

      <div className="news-body" key={bulletin.id}>
        {/* The strap is a badge and a desk name: the badge carries the colour, so a developing
            report reads steel and a breaking one reads crimson without tinting the headline. */}
        <div className="news-kicker">
          <b className="news-strap">{strap}</b>
          <span>WORLD DESK</span>
        </div>
        <p className="news-headline">{headline}</p>
        <div className="news-meta">
          <span>
            INFECTED <b>{fmtCount(totals.infected)}</b>
          </span>
          <span>
            DEAD <b>{fmtCount(totals.dead)}</b>
          </span>
          <span>
            CURE <b>{st.cure.toFixed(0)}%</b>
          </span>
        </div>
      </div>

      <div className="news-scan" />
    </aside>
  );

  // A portal needs a document. Server-rendered markup (the test harness) has
  // none, and the desk is only ever laid out in a browser anyway.
  return typeof document === "undefined" ? desk : createPortal(desk, document.body);
}
