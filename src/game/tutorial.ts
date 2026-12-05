/**
 * The first-run field briefing: four steps, in the order the map teaches them.
 *
 * It is a reading of `localStorage`, not of the run: a player who dismissed it never has it open on
 * its own again, and the instrument bar can replay it at any time. The steps are data, so the card,
 * the tests and the field manual cannot drift apart, and nothing here is read by the simulation.
 */

export const TUTORIAL_KEY = "pandemic.briefing.v1";

export interface TutorialStep {
  id: string;
  /** The card's headline: what the step is about, in the lab's own voice. */
  title: string;
  body: string;
  hint: string;
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    id: "inspect",
    title: "INSPECT A REGION",
    body: "Tap any country on the map. The rail opens its dossier: its population, how much of it is infected, and whether its border is still open.",
    hint: "The same tap is what aims your operations and your breach at that country.",
  },
  {
    id: "harvest",
    title: "HARVEST DNA & CREDITS",
    body: "The amber bubbles carry DNA — tap them before their days run out. The clock is held while the laboratory or a card is open, so nothing fades while you read.",
    hint: "An award you never tap is still banked: you lose the timing, never the DNA.",
  },
  {
    id: "lab",
    title: "OPEN THE BSL-4 LAB",
    body: "The door on the rail opens the workbench. Spend DNA on transmission, symptoms and abilities — or on another incubation dish, to grow two traits at once.",
    hint: "A trait is grown, not granted: 3–7 days, one dish per trait unless you widen the matrix.",
  },
  {
    id: "cure",
    title: "COUNTER THE GLOBAL CURE",
    body: "Watch the cure bar in the instrument strip. Once the world closes in, credits in COVERT OPS are what buys the labs, the regulator and the news desk out of your way.",
    hint: "The cure hits 100% and the run is lost: the bar is the number the whole run races.",
  },
];

export interface BriefingState {
  step: number;
  done: boolean;
}

/** The card's step, clamped so a stale save can never point past the briefing. */
export function clampStep(step: number): number {
  if (!Number.isFinite(step)) return 0;
  return Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, Math.floor(step)));
}

/** What the browser holds: the step it was left on, and whether it was dismissed. */
export function readBriefing(raw: string | null): BriefingState {
  if (!raw) return { step: 0, done: false };
  try {
    const parsed = JSON.parse(raw) as Partial<BriefingState>;
    return {
      step: clampStep(typeof parsed.step === "number" ? parsed.step : 0),
      done: parsed.done === true,
    };
  } catch {
    return { step: 0, done: false };
  }
}

export function writeBriefing(state: BriefingState): string {
  return JSON.stringify({ step: clampStep(state.step), done: state.done });
}

/** One step on, from any state: the last step finishes the briefing instead of overrunning it. */
export function nextBriefing(state: BriefingState): BriefingState {
  if (state.step >= TUTORIAL_STEPS.length - 1) return { step: state.step, done: true };
  return { step: state.step + 1, done: state.done };
}

export function backBriefing(state: BriefingState): BriefingState {
  return { step: clampStep(state.step - 1), done: state.done };
}

/** A dismissed briefing is never offered on its own again; the bar's chip still opens it. */
export function dismissBriefing(state: BriefingState): BriefingState {
  return { step: state.step, done: true };
}

/** The browser's copy, tolerant of private mode and of a storage that throws on read. */
export function loadBriefing(): BriefingState {
  try {
    return readBriefing(window.localStorage.getItem(TUTORIAL_KEY));
  } catch {
    return { step: 0, done: false };
  }
}

export function saveBriefing(state: BriefingState): void {
  try {
    window.localStorage.setItem(TUTORIAL_KEY, writeBriefing(state));
  } catch {
    // A briefing that cannot be remembered is still one the player has just read.
  }
}
