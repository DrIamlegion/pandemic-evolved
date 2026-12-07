import { REGION_BY_ID } from "./regions";
import type { GameState, TitanPattern } from "./types";

/**
 * Pure readouts for the anticipatory Titan AI (`TitanDirector` and `ApexStrain`).
 * No React imports and zero state mutation: it translates the rival's existing
 * `GameState.titan` memory, traps, and last move into crisp BSL-4 intercept callouts
 * and a post-run debrief card.
 */

export interface TitanIntercept {
  /** Which opponent is speaking: TITAN DIRECTOR (against pathogen) or APEX STRAIN (against cure). */
  rival: string;
  /** Short status headline for the map banner. */
  headline: string;
  /** Plain-English explanation + counter-tip for the floating tooltip. */
  detail: string;
  /** Visual urgency tone: trap is highest, read is medium, move is standard. */
  tone: "trap" | "read" | "move";
}

export interface TitanDebrief {
  rival: string;
  patternLabel: string;
  confidencePct: number;
  lastMove: string;
  summary: string;
}

const PATTERN_LABEL: Record<TitanPattern, string> = {
  stealth: "Stealth Spread",
  unrest: "Unrest & Disinformation",
  smuggling: "Smuggling Corridors",
  lockdown: "Lockdown Reflex",
};

const PATTERN_COUNTER: Record<TitanPattern, string> = {
  stealth:
    "The Director detected low-severity silent spread and is prioritizing border screening. Diversify routes or pivot to symptoms before screening locks hubs down.",
  unrest:
    "The Director spotted high public fear and unrest and is running media stabilization. Expect counter-messaging to restore compliance.",
  smuggling:
    "The Director noticed smuggling pressure across closed borders and may deploy a bait corridor trap to catch incoming cases.",
  lockdown:
    "Apex Strain read your rapid border closures and lab rush, and will target low-compliance regions or save mutation pulses for cure milestones.",
};

/**
 * Current live rival intercept, or `null` when Titan is disabled or quiet.
 * A trap always takes priority so the player can spot and react to it in time.
 */
export function titanIntercept(st: GameState): TitanIntercept | null {
  const t = st.titan;
  if (!t || st.phase !== "playing") return null;

  const rival = t.side === "director" ? "TITAN DIRECTOR" : "APEX STRAIN";

  if (t.trap && st.day <= t.trap.closesOn) {
    const place = REGION_BY_ID[t.trap.region]?.name ?? t.trap.region;
    const daysLeft = Math.max(0, t.trap.closesOn - st.day);
    return {
      rival,
      tone: "trap",
      headline: `BAIT CORRIDOR IN ${place.toUpperCase()} · CLOSES IN ${daysLeft}D`,
      detail: `${rival} deliberately opened ${place} as a quarantine trap. Expect an alert/screening slam and testing sweep when it closes.`,
    };
  }

  if (t.dominant && t.confidence >= 0.35) {
    const label = PATTERN_LABEL[t.dominant];
    const pct = Math.round(t.confidence * 100);
    return {
      rival,
      tone: "read",
      headline: `READ: ${label.toUpperCase()} (${pct}%)`,
      detail: PATTERN_COUNTER[t.dominant],
    };
  }

  if (t.lastMove && t.lastMoveDay > 0 && st.day - t.lastMoveDay <= 6) {
    return {
      rival,
      tone: "move",
      headline: t.lastMove.toUpperCase(),
      detail: `${rival} executed this counter-move on Day ${t.lastMoveDay} based on live outbreak telemetry.`,
    };
  }

  return null;
}

/** Post-run AI debrief for the End Screen, or `null` if the run had no Titan opponent. */
export function titanDebrief(st: GameState): TitanDebrief | null {
  const t = st.titan;
  if (!t) return null;

  const rival = t.side === "director" ? "Titan Director" : "Apex Strain";
  const patternLabel = t.dominant ? PATTERN_LABEL[t.dominant] : "Unreadable";
  const confidencePct = Math.round(t.confidence * 100);
  const lastMove = t.lastMove || "Held reserves";
  const summary = t.dominant
    ? `${rival} profiled your play as ${patternLabel} (${confidencePct}% confidence) and countered accordingly.`
    : `${rival} never locked onto a predictable pattern — you kept the opponent off balance.`;

  return {
    rival,
    patternLabel,
    confidencePct,
    lastMove,
    summary,
  };
}
