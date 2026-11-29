import { createPortal } from "react-dom";

interface Props {
  /** The replay's only control: stop it and hand the run back. */
  onStop: () => void;
  /** The run is over: the strip lingers under the result card, out of reach. */
  dormant?: boolean;
}

/**
 * The replay strip, shown for as long as a replay is running. It portals to
 * `document.body` like the news desk: a `position: fixed` box still belongs to
 * its ancestors, so a `transform`, `filter` or `contain` above it would trap,
 * clip and re-stack it. From the body it always sits against the viewport.
 */
export function ReplayBanner({ onStop, dormant = false }: Props) {
  return createPortal(
    // `inert` takes the strip out of the tab order and the accessibility tree
    // once the result card covers it; it still paints, so the layer stays real.
    <div className="replay-banner" inert={dormant || undefined}>
      <span>REPLAY</span>
      <button type="button" onClick={onStop}>
        STOP
      </button>
    </div>,
    document.body,
  );
}
