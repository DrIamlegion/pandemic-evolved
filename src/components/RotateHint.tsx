import { useState } from "react";

const ROTATE_KEY = "pandemic.rotate.v1";

/**
 * A phone held upright gets a line, not a lecture: landscape is the widest the plate ever is, so the
 * banner says so once. It sits under the instrument strip and is `display: none` outside the narrow
 * portrait band, which means the media query — not this component — decides where it can appear at
 * all, and a dismissed hint stays dismissed on every later run on that device.
 */
export function RotateHint() {
  const [dismissed, setDismissed] = useState(() => {
    try {
      return window.localStorage.getItem(ROTATE_KEY) === "1";
    } catch {
      return false;
    }
  });

  if (dismissed) return null;

  return (
    <div className="rotate-hint" role="status">
      <span className="rotate-icon" aria-hidden="true">
        ⟳
      </span>
      <span className="rotate-text">
        ROTATE FOR THE WIDEST TACTICAL MAP · PORTRAIT PLAYS THE SAME RUN
      </span>
      <button
        type="button"
        className="rotate-close"
        onClick={() => {
          setDismissed(true);
          try {
            window.localStorage.setItem(ROTATE_KEY, "1");
          } catch {
            // The hint simply returns next visit; nothing in the run depends on it.
          }
        }}
        aria-label="Dismiss the rotate hint"
      >
        ✕
      </button>
    </div>
  );
}
