import type { GameState, PathogenId, RegionState, UniqueState } from "./types";

/**
 * The three pathogens' unique systems: one power each, and the rules that only run once that power has
 * been switched on. This is a lab decision, not a passive stat: the gate's build never fires these, so
 * `npm run balance` and `npm run balance:cure` play exactly the run they were calibrated against, and
 * the player who spends the DNA gets a pathogen that behaves differently from the other two.
 *
 * The door is deliberate. A virus that shifted its surface from turn one would reprice every virus
 * seed in the 288-run gate; a fungus that always crossed oceans badly would do the same to its column.
 * The lab tab is the player's switch, and everything below reads it before it touches a number.
 *
 * Everything here is deterministic: the drift reads the run's own infected-country count, the spore
 * burst reads `seed`, `day` and the number of bursts already fired, and neither ever calls `rand`, so
 * a replay is still the same run.
 */

export type UniqueId = "drift" | "biofilm" | "spores";

export interface UniqueAction {
  id: UniqueId;
  pathogen: PathogenId;
  /** The laboratory's fourth tab, per pathogen. */
  tab: string;
  name: string;
  /** One sentence, the tab's whole explanation. */
  oneLiner: string;
  desc: string;
  /** DNA per activation. */
  cost: number;
  /** Days between activations. */
  cooldown: number;
}

export const UNIQUE_ACTIONS: Record<PathogenId, UniqueAction> = {
  virus: {
    id: "drift",
    pathogen: "virus",
    tab: "MUTATION",
    name: "ANTIGEN DRIFT",
    oneLiner: "The virus redraws its surface, so the protection the world built buys less.",
    desc: "Start a drift: the programme loses ground and the world starts watching. Every peak either costs the cure points or hands the strain a symptom nobody bought. The more countries carry cases, the faster the pressure peaks.",
    cost: 18,
    cooldown: 6,
  },
  bacteria: {
    id: "biofilm",
    pathogen: "bacteria",
    tab: "RESISTANCE",
    name: "BIOFILM SHIELD",
    oneLiner: "Biofilm lets the bacteria ride out the cure and keep a hidden reservoir alive.",
    desc: "Thicken every dormant reservoir at once and blunt the doses while the film holds. Countries where compliance is low leave stronger hidden cases behind, and resistance keeps climbing as long as the world keeps treating.",
    cost: 22,
    cooldown: 8,
  },
  fungus: {
    id: "spores",
    pathogen: "fungus",
    tab: "SPORES",
    name: "SPORE BURST",
    oneLiner: "A spore cloud reaches one to three untouched countries in a single day.",
    desc: "Seed one to three countries with no cases yet, choosing sealed borders and quiet islands first. A fungus travels slowly, so the map is crossed in jumps — and a country with a hidden reservoir blooms faster once it lands.",
    cost: 20,
    cooldown: 9,
  },
};

/**
 * A pathogen the game does not know still gets a working tab: the bacteria rule is the safe one (it
 * builds on state the run already carries) rather than a button that does nothing.
 */
export const FALLBACK_ACTION: UniqueAction = UNIQUE_ACTIONS.bacteria;

export function uniqueFor(pathogen: PathogenId | string): UniqueAction {
  return (UNIQUE_ACTIONS as Record<string, UniqueAction>)[pathogen] ?? FALLBACK_ACTION;
}

export const EMPTY_UNIQUE: UniqueState = { active: false, level: 0, lastUse: -999, uses: 0 };

/** Numbers for the virus's drift. */
const DRIFT = {
  cureHit: 7,
  autoHit: 3,
  charge: 3,
  /** Extra pressure per share of the world that carries cases: a wide outbreak mutates faster. */
  spreadCharge: 1.6,
  autoCost: 40,
  /** Fear points a firing (and each peak) adds to every country that has seen cases. */
  fireFear: 6,
  peakFear: 3,
  /** One peak in this many frees a symptom when one is eligible; the others only set the cure back. */
  mutateEvery: 2,
};
/** Numbers for the bacteria's biofilm. */
const BIOFILM = {
  shield: 18,
  charge: 1.2,
  chargeCure: 0.6,
  /** Days of treatment after which resistance grows at its full rate. */
  rampDays: 90,
  cureDamp: 0.25,
  careDamp: 0.55,
  /** Reservoir strength at full compliance (1.35) and the extra at zero compliance (+0.65). */
  reservoirBase: 1.35,
  reservoirLow: 0.65,
  /** Points of compliance the biofilm takes off the "did anyone notice?" test. */
  complianceBias: 8,
};
/** Numbers for the fungus's spores. */
const SPORES = {
  seed: 40,
  bloomReservoir: 0.35,
  bloomUnrest: 0.2,
  bloomCap: 0.5,
  travelScale: 0.75,
  closedTravel: 0.4,
};

/**
 * A save, fixture or share link from before the unique systems existed carries no `unique`: fill it in
 * with the quiet state instead of reading `undefined` on the first tick.
 */
export function ensureUnique(st: GameState): UniqueState {
  const current = (st as GameState & { unique?: UniqueState }).unique;
  if (!current || typeof current !== "object") {
    st.unique = { ...EMPTY_UNIQUE };
    return st.unique;
  }
  if (typeof current.active !== "boolean") current.active = false;
  if (typeof current.level !== "number" || !Number.isFinite(current.level)) current.level = 0;
  current.level = Math.max(0, Math.min(100, current.level));
  if (typeof current.lastUse !== "number" || !Number.isFinite(current.lastUse)) current.lastUse = -999;
  if (typeof current.uses !== "number" || !Number.isFinite(current.uses)) current.uses = 0;
  return current;
}

/** Why the power cannot be fired, or null. */
export function uniqueBlocked(st: GameState, action = uniqueFor(st.pathogen)): string | null {
  if (st.phase !== "playing") return "The run is over";
  const u = ensureUnique(st);
  if (u.active) {
    const wait = action.cooldown - (st.day - u.lastUse);
    if (wait > 0) return `READY IN ${wait}D`;
  }
  if (Math.floor(st.dna) < action.cost) return `NEED ${action.cost - Math.floor(st.dna)} MORE DNA`;
  return null;
}

/** A cheap deterministic mix: same seed, day and burst count give the same countries. */
function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 1, 0xc2b2ae35) ^ Math.imul(c + 7, 0x27d4eb2f);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2545f491);
  h ^= h >>> 13;
  return Math.abs(h);
}

const everOf = (r: Pick<RegionState, "infected" | "dead" | "immune">) => r.infected + r.dead + r.immune;

/** How many countries have seen a case, dead or recovered: the virus's own measure of its reach. */
export function uniqueReach(st: GameState): number {
  let seen = 0;
  for (const r of Object.values(st.regions)) if (everOf(r) > 0) seen += 1;
  return seen;
}

/**
 * A drift is visible. The countries that already carry the strain are the ones whose people notice a
 * new surface, so the fear is set where the outbreak is rather than everywhere at once. The next
 * `advanceMeters` pass starts from this value, so the bump survives the day's smoothing.
 */
function raiseFear(st: GameState, amount: number): number {
  let touched = 0;
  for (const r of Object.values(st.regions)) {
    if (everOf(r) <= 0) continue;
    r.fear = Math.min(100, Math.max(0, (r.fear ?? 0) + amount));
    touched += 1;
  }
  return touched;
}

export interface UniqueResult {
  ok: boolean;
  reason: string | null;
  /** The ticker line, when it fired. */
  headline: string;
}

/**
 * Fire the pathogen's power. The immediate effect is the thing the player bought; the passive rules
 * that follow (drift pressure, resistance, local blooms) are read by `stepDay` only while `active`.
 */
export function useUnique(st: GameState): UniqueResult {
  const action = uniqueFor(st.pathogen);
  const blocked = uniqueBlocked(st, action);
  if (blocked) return { ok: false, reason: blocked, headline: "" };
  const u = ensureUnique(st);
  st.dna -= action.cost;
  u.active = true;
  u.uses += 1;
  u.lastUse = st.day;

  if (action.id === "drift") {
    const hit = Math.min(st.cure, DRIFT.cureHit);
    st.cure = Math.max(0, st.cure - hit);
    u.level = Math.min(100, u.level + DRIFT.charge * 2);
    st.attention = Math.min(1, st.attention + 0.12);
    // The first drift is news even in a quiet world: the surface changed where people were already
    // sick, and the countries carrying cases start watching their own clinics harder.
    raiseFear(st, DRIFT.fireFear);
    return {
      ok: true,
      reason: null,
      headline: `Antigen drift: the programme loses ${hit.toFixed(0)} point${hit === 1 ? "" : "s"} and the world starts watching.`,
    };
  }

  if (action.id === "biofilm") {
    let shielded = 0;
    for (const r of Object.values(st.regions)) {
      const value = r.dormantReservoir ?? 0;
      if (value <= 0) continue;
      r.dormantReservoir = Math.min(100, value + BIOFILM.shield);
      shielded += 1;
    }
    u.level = Math.min(100, u.level + BIOFILM.shield / 2);
    return {
      ok: true,
      reason: null,
      headline: `Biofilm: ${shielded} dormant reservoir${shielded === 1 ? "" : "s"} thicken${shielded === 1 ? "s" : ""} its shield.`,
    };
  }

  // Spores: one to three countries that have no cases at all. Sealed borders and quiet islands go
  // first, because the whole point of the burst is the reach the fungus cannot get by ship. If every
  // country has cases, the least touched ones are the target. No RNG, so a replay lands on the same
  // map.
  const ids = Object.keys(st.regions).sort();
  const clean = ids.filter((id) => everOf(st.regions[id]) === 0);
  const sealed = clean.filter((id) => {
    const r = st.regions[id];
    return r.bordersClosed === true || (r.alert ?? 0) >= 55;
  });
  const pool = sealed.length > 0 ? sealed : clean.length > 0 ? clean : ids;
  const count = Math.min(pool.length, 1 + (hash(st.seed, st.day, u.uses) % 3));
  const start = hash(st.seed, st.day + 7, u.uses) % pool.length;
  for (let i = 0; i < count; i++) {
    st.regions[pool[(start + i) % pool.length]].infected += SPORES.seed;
  }
  const past = sealed.length > 0 ? " past the closures" : "";
  return {
    ok: true,
    reason: null,
    headline: `A spore cloud reaches ${count} new ${count === 1 ? "country" : "countries"}${past}.`,
  };
}

export interface UniqueCandidate {
  id: string;
  name: string;
}

/**
 * The trait tree lives in `sim.ts`/`evolution.ts`, so the tick hands the drift its eligible symptoms
 * only when a peak actually needs one. A callback rather than an array keeps a dormant run from
 * rebuilding the pool every day of a 2000-day sweep.
 */
export type UniqueCandidates = () => UniqueCandidate[];

export interface UniqueAdvance {
  /** True when the virus free-rolled a symptom, so `stepDay` has to rebuild the stat line. */
  mutated: boolean;
  /** The milestone to print, or null on a quiet day. */
  headline: string | null;
}

/**
 * One day of the unique system, once it is on. The virus builds drift pressure in proportion to the
 * countries it has reached and, at each peak, either takes points off the cure or free-rolls a
 * symptom; the bacteria build resistance with the treatment they meet, faster the longer it runs. The
 * fungus has no clock: its power is the burst, and its passive rule lives in `stepDay` (the bloom).
 */
export function advanceUnique(st: GameState, candidates: UniqueCandidates = () => []): UniqueAdvance {
  const u = ensureUnique(st);
  if (!u.active) return { mutated: false, headline: null };
  const action = uniqueFor(st.pathogen);
  if (action.id === "drift") {
    // Reach is the mutation rate. A strain in one country shifts slowly; one on every continent has
    // far more hosts to copy itself badly in, so the pressure peaks sooner and more often.
    const regions = Object.keys(st.regions).length || 1;
    const spread = uniqueReach(st) / regions;
    u.level = Math.min(100, u.level + DRIFT.charge * (1 + spread * DRIFT.spreadCharge));
    if (u.level >= 100) {
      u.level = Math.max(0, u.level - DRIFT.autoCost);
      st.attention = Math.min(1, st.attention + 0.04);
      const roll = hash(st.seed, st.day, u.uses);
      // Every peak is a surface change; some of them settle into a symptom the player never paid for.
      if (roll % DRIFT.mutateEvery === 0) {
        const pool = candidates();
        if (pool.length > 0) {
          const pick = pool[roll % pool.length];
          // The pool the tick hands in already excludes the traits a dish is growing, so a free
          // symptom can never land on top of a reservation the player paid for.
          st.purchased[pick.id] = true;
          raiseFear(st, DRIFT.peakFear);
          return {
            mutated: true,
            headline: `Antigen drift: ${pick.name} appeared without warning.`,
          };
        }
      }
      const hit = Math.min(st.cure, DRIFT.autoHit);
      st.cure = Math.max(0, st.cure - hit);
      raiseFear(st, DRIFT.peakFear);
      return {
        mutated: false,
        headline: hit > 0 ? `Antigen drift: the programme loses ${hit} more points.` : null,
      };
    }
  } else if (action.id === "biofilm") {
    // Resistance grows with the medicine in the field and how long the world has been dosing: a
    // country that stops treating stops selecting for it. Before detection there is nothing to resist.
    if (st.detectedDay !== null) {
      const treated = Math.min(1, Math.max(0, (st.day - st.detectedDay) / BIOFILM.rampDays));
      u.level = Math.min(
        100,
        u.level + BIOFILM.charge * (0.4 + 0.6 * treated) + (st.cure / 100) * BIOFILM.chargeCure,
      );
    }
  }
  return { mutated: false, headline: null };
}

/** How much of the cure's regional treatment the biofilm absorbs, 0–0.25. */
export function uniqueResistance(st: GameState): number {
  const u = st.unique;
  if (!u?.active || uniqueFor(st.pathogen).id !== "biofilm") return 0;
  return (Math.max(0, Math.min(100, u.level)) / 100) * BIOFILM.cureDamp;
}

/** Multiplier on how fast a reservoir burns out: biofilm makes it hold on. */
export function uniqueCareScale(st: GameState): number {
  const u = st.unique;
  if (!u?.active || uniqueFor(st.pathogen).id !== "biofilm") return 1;
  return 1 - (Math.max(0, Math.min(100, u.level)) / 100) * BIOFILM.careDamp;
}

/** Multiplier on the fungus's reach by air and sea: spores cross borders badly, and worse when shut. */
export function uniqueTravelScale(st: GameState, bordersClosed: boolean): number {
  const u = st.unique;
  if (!u?.active || uniqueFor(st.pathogen).id !== "spores") return 1;
  return bordersClosed ? SPORES.travelScale * SPORES.closedTravel : SPORES.travelScale;
}

/**
 * The fungus's local bloom: a country with a fat reservoir or a frightened, non-compliant population
 * grows faster. It is local on purpose — the fungus does not get faster ships, it gets a better hold
 * on the ground it already has.
 */
export function uniqueBloomFor(
  st: GameState,
  region: Pick<RegionState, "dormantReservoir" | "compliance">,
): number {
  const u = st.unique;
  if (!u?.active || uniqueFor(st.pathogen).id !== "spores") return 1;
  const reservoir = Math.max(0, Math.min(100, region.dormantReservoir ?? 0)) / 100;
  const unrest = Math.max(0, Math.min(100, 45 - (region.compliance ?? 80))) / 45;
  const boost = reservoir * SPORES.bloomReservoir + unrest * SPORES.bloomUnrest;
  return 1 + Math.min(SPORES.bloomCap, boost);
}

/**
 * Whether the bacteria rule thickens the reservoir a quiet country leaves behind, and by how much.
 * A country that has stopped obeying is exactly where a biofilm survives the round of antibiotics, so
 * the multiplier is highest at low compliance (2.0 at zero, 1.48 at the quiet default of 80).
 */
export function uniqueReservoirBoost(st: GameState, compliance = 80): number {
  const u = st.unique;
  if (!u?.active || uniqueFor(st.pathogen).id !== "biofilm") return 1;
  const low = 1 - Math.max(0, Math.min(100, compliance)) / 100;
  return BIOFILM.reservoirBase + BIOFILM.reservoirLow * low;
}

/**
 * The compliance the "nobody is watching" test reads while biofilm is active: a country that has
 * stopped obeying hides more, so its effective compliance is a few points lower. Only the reservoir
 * rule reads this; the social meters themselves are untouched.
 */
export function uniqueComplianceFor(st: GameState, compliance: number): number {
  const u = st.unique;
  if (!u?.active || uniqueFor(st.pathogen).id !== "biofilm") return compliance;
  return Math.max(0, compliance - BIOFILM.complianceBias);
}
