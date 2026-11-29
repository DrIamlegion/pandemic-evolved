import { createPortal } from "react-dom";

/** The one line a run speaks, when it has something worth saying. Which lines
 *  qualify is the announcement policy's job, not this component's.
 *
 *  It sits on `document.body`: the world goes `inert` behind the result card,
 *  and an inert ancestor would silence this region in the very render that
 *  announces the run's ending. */
export function LiveRegion({ text }: { text: string }) {
  return createPortal(
    <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {text}
    </div>,
    document.body,
  );
}
