import { NODE_BY_ID } from "../game/evolution";
import { REGION_BY_ID, TOTAL_POP } from "../game/regions";
import { totals } from "../game/sim";
import type { GameState } from "../game/types";
import type { IntelSnapshot } from "./intel";

/**
 * When the live desk is allowed to speak, and what it is told. Both are read off state the
 * simulation already publishes — the milestone list, `cure`, `bordersClosed` and the toll — so the
 * trigger can never invent an event the run did not have, and nothing here writes back.
 */

/** What the desk has already seen, so one milestone is reported once and not once per tick. */
export interface IntelCursor {
  newsId: number;
  cureTier: number;
  closed: string[];
  fatal: boolean;
}

/** The cure thresholds a run crosses on its way to a vaccine. */
const CURE_TIERS = [25, 50, 80];

/** The share of the world's population that turns a death toll into a mass-casualty story. */
const FATAL_SHARE = 0.05;

export interface IntelEdge {
  eventType: string;
  regionName: string;
}

export function intelCursor(st: GameState): IntelCursor {
  const total = totals(st);
  return {
    newsId: st.news[0]?.id ?? 0,
    cureTier: CURE_TIERS.filter((tier) => st.cure >= tier).length,
    closed: Object.entries(st.regions)
      .filter(([, rs]) => rs.bordersClosed)
      .map(([id]) => id),
    fatal: total.dead / TOTAL_POP > FATAL_SHARE,
  };
}

/**
 * The first edge since the previous cursor, in the order a desk would rank them: the newest
 * milestone first, then a cure tier, then a country sealing itself, then the mass-casualty line.
 */
export function intelEdge(st: GameState, prev: IntelCursor): IntelEdge | null {
  const next = intelCursor(st);
  const newest = st.news[0];
  if (newest && next.newsId > prev.newsId) {
    return { eventType: newest.topic ?? "milestone", regionName: "" };
  }
  if (next.cureTier > prev.cureTier) return { eventType: "cure-breakthrough", regionName: "" };
  const closed = next.closed.find((id) => !prev.closed.includes(id));
  if (closed) return { eventType: "border-closure", regionName: REGION_BY_ID[closed]?.name ?? "" };
  if (next.fatal && !prev.fatal) return { eventType: "mass-casualties", regionName: "" };
  return null;
}

/** The compact card the desk gets: percentages, not counts, and only the traits already bought. */
export function intelSnapshot(st: GameState, edge: IntelEdge): IntelSnapshot {
  const total = totals(st);
  const pop = Math.max(1, total.pop);
  return {
    strainName: st.diseaseName,
    pathogenType: st.pathogen,
    day: st.day,
    infectedPct: Math.round((total.infected / pop) * 1000) / 10,
    deadPct: Math.round((total.dead / pop) * 1000) / 10,
    cureProgress: Math.round(st.cure * 10) / 10,
    eventType: edge.eventType,
    regionName: edge.regionName,
    evolvedTraits: Object.keys(st.purchased)
      .map((id) => NODE_BY_ID[id]?.name)
      .filter((name): name is string => Boolean(name))
      .slice(0, 10),
  };
}
