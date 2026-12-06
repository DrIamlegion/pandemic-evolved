import { CURE, CURE_WORLD } from "./cure";
import type { CureActionId } from "./cure";
import { OPERATIONS } from "./ops";
import type { OperId } from "./ops";
import { deriveStats } from "./evolution";
import { withGenes } from "./genes";
import { fmtCount } from "./format";
import { REGION_BY_ID } from "./regions";
import type { DiseaseStats, EvolutionNode, GameState } from "./types";

/**
 * The numbers an order would move, read before it is given.
 *
 * Every row here is a pair the simulation already owns — research capacity, a region's immune
 * share, the cure's own percentage, the strain's stats — and the after-value is computed with the
 * same expression the order uses, not with an estimate of it. That is the whole point of the
 * readout: a card that says "CURE PACE ×1.18" and an order that moves it by something else is worse
 * than no readout at all.
 */
export interface DeltaLine {
  label: string;
  before: string;
  after: string;
}

const cap = (n: number) => Math.round(Math.min(100, Math.max(0, n)));
/** The programme's own capacity term, the half of the cure rate a lab purchase can move. */
const paceTerm = (capacity: number) => 0.24 + (capacity / 100) * 0.9;
const ratio = (before: number, after: number) =>
  before <= 0 ? "—" : `×${(after / before).toFixed(2)}`;

/** The share of a region's people a single purchase protects, exactly as `CURE_ACTIONS.rollout.run` adds it. */
function rolloutGain(st: GameState, regionId: string | null) {
  if (!regionId) return null;
  const def = REGION_BY_ID[regionId];
  const r = st.regions[regionId];
  if (!def || !r) return null;
  const alive = Math.max(0, def.pop - r.dead - r.immune - r.infected);
  return { r, add: Math.min(alive, def.pop * CURE.rolloutShare), alive };
}

/** The trial's current multiplier, read the way `opPower` reads it. */
function trialPower(st: GameState): number {
  const live = st.opEffects.find((effect) => effect.id === "trial" && effect.until > st.day);
  return live ? live.power : 1;
}

export function cureDeltas(st: GameState, id: CureActionId, regionId: string | null): DeltaLine[] {
  if (id === "lab") {
    const after = cap(st.researchCapacity + CURE.labCapacity);
    return [
      {
        label: "RESEARCH CAPACITY",
        before: `${cap(st.researchCapacity)}`,
        after: `${after}`,
      },
      {
        label: "CURE PACE",
        before: "×1.00",
        after: ratio(paceTerm(st.researchCapacity), paceTerm(after)),
      },
      {
        label: `LABS / ${CURE_WORLD.labsToOwn}`,
        before: `${st.labs}`,
        after: `${st.labs + 1}`,
      },
    ];
  }

  const gain = rolloutGain(st, regionId);
  if (!gain) return [];

  if (id === "rollout") {
    return [
      { label: "IMMUNE", before: fmtCount(gain.r.immune), after: fmtCount(gain.r.immune + gain.add) },
      { label: "SUSCEPTIBLE", before: fmtCount(gain.alive), after: fmtCount(Math.max(0, gain.alive - gain.add)) },
    ];
  }

  return [
    { label: "TRAVEL", before: gain.r.bordersClosed ? "SEALED" : "OPEN", after: "SEALED" },
    { label: "ALERT", before: `${Math.round(gain.r.alert)}`, after: "100" },
  ];
}

export function operationDeltas(st: GameState, id: OperId, regionId: string | null): DeltaLine[] {
  switch (id) {
    case "hack":
      return [
        {
          label: "CURE PROGRESS",
          before: `${st.cure.toFixed(1)}%`,
          after: `${Math.max(0, st.cure - 10).toFixed(1)}%`,
        },
      ];
    case "bribe":
      return [
        {
          label: "RESEARCH CAPACITY",
          before: `${cap(st.researchCapacity)}`,
          after: `${cap(st.researchCapacity - 18)}`,
        },
      ];
    case "trial":
      return [
        { label: "CURE RATE", before: `×${trialPower(st).toFixed(2)}`, after: "×0.55" },
        { label: "HOLDS FOR", before: "—", after: "90 DAYS" },
      ];
    case "variant":
      return [
        { label: "WAVE", before: `${st.variant.gen + 1}`, after: `${st.variant.gen + 2}` },
        {
          label: "IMMUNITY ESCAPE",
          before: `${Math.round(st.variant.escape * 100)}%`,
          after: `${Math.round(0.15 * (st.variant.gen + 1) * 100)}%`,
        },
      ];
    case "rollout": {
      const r = regionId ? st.regions[regionId] : null;
      if (!r) return [];
      return [
        { label: "IMMUNE", before: fmtCount(r.immune), after: fmtCount(r.immune * 0.6) },
        { label: "ALERT", before: `${Math.round(r.alert)}`, after: `${Math.round(Math.max(r.alert, 40))}` },
      ];
    }
    default:
      return [];
  }
}

/** The stat fields a trait can move, in the order a player reads them. */
const TRAIT_FIELDS: Array<{ key: keyof DiseaseStats; label: string; percent?: boolean }> = [
  { key: "severity", label: "SEVERITY" },
  { key: "lethality", label: "LETHALITY" },
  { key: "infectivity", label: "INFECTIVITY" },
  { key: "air", label: "AIR TRANSPORT" },
  { key: "water", label: "SEA TRANSPORT" },
  { key: "land", label: "LAND TRANSPORT" },
  { key: "drug", label: "DRUG RESIST" },
  { key: "vaccine", label: "CURE ATTENUATION", percent: true },
  { key: "research", label: "LAB DRAIN", percent: true },
  { key: "detect", label: "STEALTH" },
  { key: "dna", label: "DNA YIELD", percent: true },
  { key: "mutation", label: "MUTATION" },
  { key: "cold", label: "COLD RESIST" },
  { key: "heat", label: "HEAT RESIST" },
  { key: "env", label: "ENVIRONMENT" },
];

/**
 * What buying this trait would do to the strain.
 *
 * Both sides are derived from the purchased set — `before` from the traits the run already owns,
 * `after` from that set plus this one — so the pair is the trait's own line and not the difference
 * between the run's synergies and a fresh genome. Four rows: the card has a dossier under it, not a
 * spreadsheet.
 */
export function traitDeltas(st: GameState, node: EvolutionNode): DeltaLine[] {
  const before = withGenes(deriveStats(st.purchased, st.pathogen), st.geneFx);
  const after = withGenes(deriveStats({ ...st.purchased, [node.id]: true }, st.pathogen), st.geneFx);
  const lines: DeltaLine[] = [];
  for (const field of TRAIT_FIELDS) {
    const from = before[field.key];
    const to = after[field.key];
    if (Math.abs(to - from) < 1e-9) continue;
    const print = (n: number) => (field.percent ? `${Math.round(n * 100)}%` : `${Math.round(n * 100) / 100}`);
    lines.push({ label: field.label, before: print(from), after: print(to) });
    if (lines.length >= 4) break;
  }
  return lines;
}

/** The one-line form of a delta set, for a map echo where a list has no room. */
export function deltaSummary(lines: DeltaLine[], count = 2): string {
  return lines
    .slice(0, count)
    .map((line) => `${line.label} ${line.before}→${line.after}`)
    .join(" • ");
}

/** The name an order is echoed under on the map. The simulation owns the effect; this owns the verb. */
export function cureEchoLabel(id: CureActionId): string {
  return id === "lab" ? "LABS FUNDED" : id === "rollout" ? "DOSES ROLLED OUT" : "BORDERS SEALED";
}

export function operationEchoLabel(id: OperId): string {
  return OPERATIONS[id].name.toUpperCase();
}
