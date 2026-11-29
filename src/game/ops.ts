import { INSTITUTION, institutionStance } from "./institutions";
import type { GameState, InstitutionId } from "./types";

/**
 * Operations: the second economy. DNA buys what the pathogen *is*; credits buy what the world
 * *believes* — a lab that loses a week, a regulator who signs late, a trial nobody will repeat.
 *
 * The currency is earned from the outbreak itself (see `creditStep` in `sim.ts`), and every operation
 * writes an effect the simulation already reads, so nothing here can invent a rule: a hack is cure
 * points off, a bribe is research capacity gone, a trial is a multiplier on the cure rate while it
 * lasts. Bots in the balance sweeps never buy one, which is why the calibration cells do not move.
 *
 * Prices are in credits and cool-downs in days. A run earns roughly 10-25 credits over its length, so
 * the four together cost more than one campaign's worth: credits are a budget, not a tap.
 */
export type OperId = "hack" | "bribe" | "trial" | "variant" | "rollout";

/** Suffixes a new wave takes: the strain's own name, then a letter, so the news reads as one story. */
const WAVE = ["B", "C", "D"];

export interface OperationDef {
  id: OperId;
  name: string;
  cost: number;
  /** Days before the same operation can run again. */
  cooldown: number;
  /** One line, shown on the button. */
  desc: string;
  /** What it does to the run. Mutates the state the sim already reads. */
  run: (st: GameState, regionId: string | null) => void;
  /** Set when the operation needs a country picked on the map. */
  needsRegion?: boolean;
  /**
   * The institution this operation is aimed at. Only a body can be played for a fool, so only these
   * three raise an alert and can harden; the wave and the rollout are aimed at the world itself.
   */
  target?: InstitutionId;
}

export const OPERATIONS: Record<OperId, OperationDef> = {
  hack: {
    id: "hack",
    name: "Hack the lab",
    cost: 4,
    cooldown: 45,
    target: "lab",
    desc: "Their sequencing queue dies with the samples in it: cure progress falls by ten points.",
    run: (st) => {
      st.cure = Math.max(0, st.cure - 10);
    },
  },
  bribe: {
    id: "bribe",
    name: "Bribe the regulator",
    cost: 3,
    cooldown: 60,
    target: "regulator",
    desc: "Approvals sit in a drawer: research capacity drops by eighteen points and recovers slowly.",
    run: (st) => {
      st.researchCapacity = Math.max(0, st.researchCapacity - 18);
    },
  },
  trial: {
    id: "trial",
    name: "Publish a bad trial",
    cost: 6,
    cooldown: 90,
    target: "media",
    desc: "One retracted study is enough to stall the programme: the cure runs at 55% for 90 days.",
    run: (st) => {
      st.opEffects = [
        ...st.opEffects.filter((e) => e.id !== "trial"),
        { id: "trial", until: st.day + 90, power: 0.55 },
      ];
    },
  },
  variant: {
    id: "variant",
    name: "Release a variant",
    cost: 8,
    cooldown: 120,
    desc: "Your strain speciates: a tenth of the protected catch it again the day it lands, and the rest of the world's immunity no longer stops it cleanly.",
    run: (st) => {
      const gen = st.variant.gen + 1;
      st.variant = { gen, name: `${st.diseaseName}-${WAVE[gen - 1]}`, escape: 0.15 * gen };
      // The wave has to be visible, not a quiet multiplier: the protected who catch it again show up
      // as infected on the map the day it is released, and the escape in `stepDay` handles the rest.
      for (const r of Object.values(st.regions)) {
        const back = r.immune * 0.1;
        r.immune -= back;
        r.infected += back;
      }
    },
  },
  rollout: {
    id: "rollout",
    name: "Sabotage the rollout",
    cost: 5,
    cooldown: 30,
    needsRegion: true,
    desc: "Pick a country on the map first: its doses rot in a warehouse, the people who took them are exposed again, and the region does not forget.",
    run: (st, regionId) => {
      const r = regionId ? st.regions[regionId] : null;
      if (!r) return;
      r.immune *= 0.6;
      // A country that has been played for a fool watches harder than one that has not.
      r.alert = Math.max(r.alert, 40);
    },
  },
};

export const OPERATION_ORDER: OperId[] = ["hack", "bribe", "trial", "variant", "rollout"];

/**
 * What the operation costs today. The world charges more for the trick it has already seen: the
 * first hack is four credits, the fourth is seven. That is the whole of the escalation — no new
 * currency, no new system, just a price that remembers.
 *
 * A hardened institution is the second memory: the body that has changed its procedures charges a
 * third more for the same trick, which is what makes spreading the operations across the three
 * worth more than hammering one. The floor stays a whole credit, so the price is never a fraction
 * the player has to read.
 */
export function opCost(st: GameState, id: OperId): number {
  const base = OPERATIONS[id].cost + Math.min(3, st.opUses[id] ?? 0);
  const target = OPERATIONS[id].target;
  if (target && institutionStance(st, target) === "hardened") {
    return Math.ceil(base * INSTITUTION.surcharge);
  }
  return base;
}

/** Days left before the operation can run again, 0 when it is ready. */
export function cooldownLeft(st: GameState, id: OperId): number {
  const last = st.ops[id];
  if (last === undefined) return 0;
  return Math.max(0, last + OPERATIONS[id].cooldown - st.day);
}

/** Why the button is unavailable, or null when it can run. */
export function operationBlocked(
  st: GameState,
  id: OperId,
  regionId?: string | null,
): string | null {
  const left = cooldownLeft(st, id);
  if (left > 0) return `Ready again in ${left} day${left === 1 ? "" : "s"}`;
  if (id === "variant" && st.variant.gen >= WAVE.length) return "No further wave will take hold";
  if (OPERATIONS[id].needsRegion && !regionId) return "Pick a country on the map first";
  const cost = opCost(st, id);
  if (st.credits < cost) return `Needs ${cost} credits`;
  return null;
}

