import { detectEnvironment, type Environment } from "./bugReport";

/**
 * The tab's own runtime, read from the browser.
 *
 * `bugReport.ts` owns the rule but must stay free of the DOM, so the one read that touches `window`,
 * `navigator` and `matchMedia` lives here. Two callers share it: the field report, which picks the
 * Mobile or Desktop issue form, and the crash link, which carries the same platform label — one
 * detector, so a crash and a typed report about the same tab cannot land in different queues.
 *
 * Every access is guarded: the node render harness mounts these components without a browser, and a
 * missing window must read as a desktop tab instead of throwing inside a crash handler.
 */
export function readEnvironment(): Environment {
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
