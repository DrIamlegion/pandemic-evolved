import { useEffect, useRef } from "react";

/**
 * Put a class on an element for a moment, so a one-shot keyframe can be replayed on demand.
 *
 * The class is removed before it is added again: without that, a second click inside the animation
 * would do nothing, because an animation that is already running on a class never restarts.
 */
export function useFlashClass(duration = 1000) {
  const timers = useRef(new Map<Element, number>());

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const id of pending.values()) window.clearTimeout(id);
      pending.clear();
    };
  }, []);

  return (el: Element | null, cls: string) => {
    if (!el) return;
    el.classList.remove(cls);
    // Reading layout flushes the removal; without it the add is coalesced and the animation never
    // restarts. Works on SVG elements too, which have no offsetWidth.
    void el.getBoundingClientRect();
    el.classList.add(cls);
    const previous = timers.current.get(el);
    if (previous !== undefined) window.clearTimeout(previous);
    timers.current.set(
      el,
      window.setTimeout(() => {
        el.classList.remove(cls);
        timers.current.delete(el);
      }, duration),
    );
  };
}
