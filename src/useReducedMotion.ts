import { useEffect, useState } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

/**
 * CSS can stop an animation, but not `<animateMotion>` or a WebGL scene: SMIL
 * and OrbitControls keep running whatever a media query says, so the query is
 * read in JS and the motion is never started in the first place.
 */
export function useReducedMotion() {
  // The news desk is also rendered to static markup by the harness, where there is
  // no `window` to ask; a document without one has no preferences to respect.
  const [reduced, setReduced] = useState(
    () => typeof window !== "undefined" && window.matchMedia(QUERY).matches,
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia(QUERY);
    const sync = () => setReduced(mq.matches);
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return reduced;
}
