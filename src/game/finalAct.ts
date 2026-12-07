import { REGIONS, TOTAL_POP } from "./regions";
import { everInfected } from "./sim";
import type { Totals } from "./sim";
import type { GameState } from "./types";

/**
 * Climactic Final Act detection and Post-Run World Epilogue.
 * Pure read-only derivation over `GameState` + `Totals`: zero balance mutation,
 * zero RNG, and 100% deterministic across replays and challenge links.
 */

export interface FinalActState {
  /** Short uppercase tag for the HUD badge. */
  phaseLabel: string;
  /** One-line escalation headline. */
  headline: string;
  /** Plain-English tactical context for the tooltip. */
  detail: string;
  /** Accent tone matching the crisis driver. */
  tone: "cure" | "bastion" | "collapse";
}

export interface WorldEpilogue {
  /** Short classification badge (e.g. TOTAL ERADICATION, ENDEMIC EQUILIBRIUM). */
  verdict: string;
  /** Narrative epilogue sentence describing the post-outbreak world. */
  narrative: string;
  /** Count of regions still carrying active dormant reservoirs at run end. */
  survivingReservoirs: number;
  /** Tone for visual styling on the End Screen. */
  tone: "eradication" | "endemic" | "collapse" | "burnout";
}

const RESERVOIR_THRESHOLD = 15;

/**
 * Returns the active Final Act crisis state once a run crosses into its decisive
 * endgame window, or `null` during the opening and midgame.
 */
export function finalActStatus(st: GameState, totals: Totals): FinalActState | null {
  if (st.phase !== "playing") return null;

  const deadShare = totals.dead / TOTAL_POP;
  const cleanRegions = REGIONS.filter((r) => {
    const rs = st.regions[r.id];
    return rs && everInfected(rs) === 0;
  }).length;

  if (deadShare >= 0.5) {
    return {
      phaseLabel: "FINAL ACT // COLLAPSE",
      headline: `${Math.round(deadShare * 100)}% GLOBAL CASUALTIES`,
      detail:
        st.mode === "cure"
          ? "Global infrastructure is failing. Every remaining lab and vaccination order counts before society collapses."
          : "Humanity is past the tipping point. Finish the last surviving regions before an emergency cure breaks through.",
      tone: "collapse",
    };
  }

  if (st.cure >= 75) {
    return {
      phaseLabel: "FINAL ACT // CURE SPRINT",
      headline: `CURE AT ${Math.round(st.cure)}% — FINAL WINDOW`,
      detail:
        st.mode === "cure"
          ? "The global cure is entering final deployment. Hold compliance and suppress unrest to bring it home."
          : "The global cure is nearing completion. Deploy covert operations, abilities, or lethal pressure now to break its momentum.",
      tone: "cure",
    };
  }

  if (cleanRegions > 0 && cleanRegions <= 3 && totals.ever >= 100_000_000) {
    return {
      phaseLabel: "FINAL ACT // LAST BASTIONS",
      headline: `${cleanRegions} CLEAN REGION${cleanRegions === 1 ? "" : "S"} REMAINING`,
      detail:
        st.mode === "cure"
          ? `Only ${cleanRegions} untouched bastion${cleanRegions === 1 ? "" : "s"} remain. Keep borders sealed and fund the labs while they hold.`
          : `Only ${cleanRegions} clean bastion${cleanRegions === 1 ? "" : "s"} remain. Use air/sea upgrades, breach sealed borders, or fire spores to break in.`,
      tone: "bastion",
    };
  }

  return null;
}

/**
 * Derives a decisive post-run World Epilogue, distinguishing between true Total Eradication
 * and Endemic Equilibrium when dormant reservoirs survive a Cure victory.
 */
export function worldEpilogue(st: GameState, totals: Totals): WorldEpilogue {
  const survivingReservoirs = REGIONS.filter(
    (r) => (st.regions[r.id]?.dormantReservoir ?? 0) >= RESERVOIR_THRESHOLD,
  ).length;
  const deadPct = (totals.dead / TOTAL_POP) * 100;
  const survivedPct = Math.max(0, 100 - deadPct);

  if (st.phase === "won") {
    return {
      verdict: "BIOSPHERE COLLAPSE",
      narrative: `Organized response fractured by Day ${st.day}. With ${deadPct.toFixed(1)}% of humanity gone, only silent quarantine shelters remain on the map.`,
      survivingReservoirs,
      tone: "collapse",
    };
  }

  if (st.ending === "burnout") {
    return {
      verdict: "HOST BURNOUT",
      narrative: `${st.diseaseName} burned through its hosts before crossing the last sealed borders. ${survivedPct.toFixed(1)}% of the world survived and begins rebuilding.`,
      survivingReservoirs,
      tone: "burnout",
    };
  }

  if (survivingReservoirs > 0) {
    return {
      verdict: "ENDEMIC EQUILIBRIUM",
      narrative: `The emergency ended on Day ${st.day} (${survivedPct.toFixed(1)}% survived), but dormant reservoirs endure across ${survivingReservoirs} region${survivingReservoirs === 1 ? "" : "s"}. Humanity enters an endemic era of seasonal boosters and border screening.`,
      survivingReservoirs,
      tone: "endemic",
    };
  }

  return {
    verdict: "TOTAL ERADICATION",
    narrative: `The last transmission chain broke on Day ${st.day} with zero surviving reservoirs. ${survivedPct.toFixed(1)}% of humanity endured, and global BSL-4 alerts stand down.`,
    survivingReservoirs: 0,
    tone: "eradication",
  };
}
