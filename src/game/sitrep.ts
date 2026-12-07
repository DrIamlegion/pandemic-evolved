import { DIFFICULTIES } from "./evolution";
import { CURE, CURE_ACTIONS } from "./cure";
import { fmtCount } from "./format";
import { detectionRisk } from "./sim";
import type { Totals } from "./sim";
import { REGIONS } from "./regions";
import type { GameState } from "./types";

/**
 * The one line the instrument bar carries: where the outbreak is worst, and what the player should
 * do about it next.
 *
 * It reads the run and nothing else — no clock, no `Math.random`, no copy from `news` — so the bar
 * says the same thing on a replay of the same day. The sentence is a *directive*, not a second
 * status panel: the readouts above it already carry the totals, and a SitRep that repeated them
 * would be the third copy of the same three numbers.
 */
export interface SitRep {
  chair: "cure" | "pathogen";
  /** The region the line is about, or null when nothing is burning yet. */
  hotspot: string | null;
  /** What is happening: the region named, with the one number that makes it the hotspot. */
  line: string;
  /** The next objective, in the imperative the order cards use. */
  objective: string;
}

/** A region's ill share, the scale both chairs rank a hotspot on. */
const illShare = (infected: number, pop: number) => (pop > 0 ? infected / pop : 0);

function hotspotOf(st: GameState): { id: string; name: string; infected: number; share: number; alert: number; sealed: boolean } | null {
  let best: { id: string; name: string; infected: number; share: number; alert: number; sealed: boolean } | null = null;
  for (const def of REGIONS) {
    const r = st.regions[def.id];
    if (!r || r.infected < 1) continue;
    const share = illShare(r.infected, def.pop);
    // The share, not the head count: 40 million ill in India is a bad week, the same 40 million in
    // Brazil is the end of it. Ties fall to the larger population, which is the bigger absolute fire.
    if (
      !best ||
      share > best.share + 1e-9 ||
      (Math.abs(share - best.share) <= 1e-9 && r.infected > best.infected)
    ) {
      best = { id: def.id, name: def.name, infected: r.infected, share, alert: r.alert, sealed: r.bordersClosed };
    }
  }
  return best;
}

/**
 * The strain's chair. Its directive is the race: detection first (a quiet strain is not researched),
 * then the awards left on the map (free DNA), then the purse (DNA the player is sitting on), and only
 * then the endgame — because "spread faster" is not advice a player can act on.
 */
function pathogenRep(st: GameState, totals: Totals, hot: ReturnType<typeof hotspotOf>): SitRep {
  // A save from before either system has no arrays to count; a resumed run should read an empty map,
  // not throw on the way to the bar.
  const awards = (st.bubbles?.length ?? 0) + (st.fieldSamples?.length ?? 0);
  const risk = detectionRisk(totals.ever, st.stats.severity, DIFFICULTIES[st.difficulty].detection);
  const line = hot
    ? `${hot.name} burns: ${fmtCount(hot.infected)} ill · alert ${Math.round(hot.alert)}%${
        hot.sealed ? " · sealed" : ""
      }`
    : "No cases yet — the index case is still incubating.";

  let objective: string;
  if (!hot) {
    objective = "PICK AN ORIGIN AND LET IT GROW";
  } else if (awards > 0) {
    objective = `BANK ${awards} AWARD${awards === 1 ? "" : "S"} ON THE MAP`;
  } else if (st.detectedDay === null) {
    objective = `STAY QUIET — DETECTION ${Math.round(risk * 100)}%`;
  } else if (st.cure >= 75) {
    objective = `CURE ${st.cure.toFixed(0)}% — SPREAD PAST THE TRIALS`;
  } else if (Math.floor(st.dna) >= 10) {
    objective = `EVOLVE — ${Math.floor(st.dna)} DNA UNSPENT`;
  } else {
    objective = `GROW ${hot.name} TO PAY FOR THE NEXT TRAIT`;
  }
  return { chair: "pathogen", hotspot: hot?.id ?? null, line, objective };
}

/**
 * The world's chair. Its directive is the purse first: every lever is a purchase, and naming a lever
 * the budget cannot reach would be advice that cannot be taken. After that it is the programme
 * (capacity), then the country the wave is winning in.
 */
function cureRep(st: GameState, hot: ReturnType<typeof hotspotOf>): SitRep {
  const line = hot
    ? `${hot.name}: ${(hot.share * 100).toFixed(1)}% ill · cure ${st.cure.toFixed(1)}%`
    : `Cure ${st.cure.toFixed(1)}% · no active cases`;
  const labCost = CURE_ACTIONS.lab.cost;
  const doseCost = CURE_ACTIONS.rollout.cost;
  const sealCost = CURE_ACTIONS.lockdown.cost;

  let objective: string;
  if (st.budget < sealCost) {
    objective = `HOLD — THE NEXT LEVER NEEDS $${sealCost}m`;
  } else if (st.researchCapacity < 40 && st.budget >= labCost) {
    objective = `FUND THE LABS — $${labCost}m FOR +${CURE.labCapacity} CAPACITY`;
  } else if (hot && !hot.sealed && hot.alert >= 45) {
    objective = `CLOSE ${hot.name.toUpperCase()} — $${sealCost}m`;
  } else if (hot && st.budget >= doseCost) {
    objective = `VACCINATE ${hot.name.toUpperCase()} — $${doseCost}m`;
  } else if (st.researchCapacity < 40) {
    objective = `HOLD — FUND THE LABS NEEDS $${labCost}m`;
  } else if (hot) {
    objective = `HOLD — VACCINATE NEEDS $${doseCost}m`;
  } else {
    objective = "HOLD — ROLL OUT WHERE THE WAVE LANDS";
  }
  return { chair: "cure", hotspot: hot?.id ?? null, line, objective };
}

export function sitrep(st: GameState, totals: Totals): SitRep {
  if (st.phase !== "playing") {
    return {
      chair: st.mode === "cure" ? "cure" : "pathogen",
      hotspot: null,
      line: "Run closed — the report card holds the detail.",
      objective: "START A NEW RUN",
    };
  }
  const hot = hotspotOf(st);
  return st.mode === "cure" ? cureRep(st, hot) : pathogenRep(st, totals, hot);
}
