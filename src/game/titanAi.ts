import type {
  DifficultyId,
  GameMode,
  GameState,
  RegionDef,
  TitanPattern,
  TitanReading,
  TitanState,
} from "./types";

/**
 * The anticipatory opponent. One brain, two chairs: `TitanDirector` plays the world against a
 * pathogen run, `ApexStrain` plays the disease against a cure run. It reads only state the player can
 * see and writes only through the levers the game already has (screening, the social meters, borders,
 * research capacity, immunity, the unique pathogen powers, spore charges and seeded cases).
 *
 * **Why it is a run flag.** `startGame` creates a Titan only when the caller asks for one. The app
 * does; the 288-run balance gate and `balance:cure` do not, so those sweeps still measure the exact
 * run they were calibrated on. The Titan is not a second simulation: it is a policy over the one that
 * is already ticking, which is why it can be switched off without changing an outbreak.
 *
 * **What keeps it honest.** It never reads a hidden value that the player could not infer: its threat
 * radar is built from neighbour cases, open air/sea routes, economic strain and compliance — all on
 * screen — and its memory is a rolling window of those same signals. Every decision is deterministic:
 * no RNG, and ties break on the region id. The memory lives in `GameState.titan`, so a replay, a
 * fixture and a share link rebuild the same opponent rather than a fresh amnesiac.
 */

export type TitanDef = Pick<RegionDef, "id" | "pop" | "air" | "sea" | "wealth">;
export type TitanDefs = Record<string, TitanDef>;
export type TitanNeighbours = Record<string, string[]>;

export interface TitanSetup {
  /** Days of player behaviour the Titan remembers. */
  memoryDays: number;
  /** How many days ahead the threat radar looks. */
  forecastDays: number;
  /** Days between Director decisions; Apex has no cadence of its own. */
  cadence: number;
  /** Director income per day, in millions. */
  income: number;
  maxBudget: number;
  /** Regions a screening order covers. */
  screenRegions: number;
  /** Multiplier on the social effects of a media/econ move. */
  effect: number;
  traps: boolean;
  trapEvery: number;
  trapDays: number;
  /** Share of a trapped corridor's cases found by the test wave. */
  trapCut: number;
  /** Days one Apex mutation pulse takes to bank. */
  pulseDays: number;
  /** The cure thresholds Apex is willing to spend a pulse at, in order. */
  pulseThresholds: number[];
  maxPulses: number;
  spikeEvery: number;
  /** Share of a low-compliance region's population a spread spike seeds. */
  spikeShare: number;
  spikeRegions: number;
  /** Risk below which the Director saves its purse instead of acting. */
  riskFloor: number;
}

/**
 * Difficulty is the intelligence, not a cheat. Casual remembers the least and acts every fourth day;
 * brutal remembers the whole window, looks three days ahead and is the only chair that sets traps on a
 * short clock. The numbers are the policy's own levers, not the outbreak's: moving them changes how
 * hard the opponent plays, never what a case costs.
 */
export const TITAN_SETUP: Record<DifficultyId, TitanSetup> = {
  casual: {
    memoryDays: 15,
    forecastDays: 2,
    cadence: 4,
    income: 0.7,
    maxBudget: 12,
    screenRegions: 1,
    effect: 0.6,
    traps: false,
    trapEvery: 0,
    trapDays: 0,
    trapCut: 0,
    // The easy chair keeps its pulses in the bank: Apex still watches the world and can spread
    // through unrest, but it does not race the programme at a threshold. Normal and brutal do.
    pulseDays: 16,
    pulseThresholds: [],
    maxPulses: 0,
    spikeEvery: 9,
    spikeShare: 0.00004,
    spikeRegions: 2,
    riskFloor: 55,
  },
  normal: {
    memoryDays: 18,
    forecastDays: 2,
    cadence: 2,
    income: 1,
    maxBudget: 18,
    screenRegions: 2,
    effect: 0.85,
    traps: true,
    trapEvery: 24,
    trapDays: 2,
    trapCut: 0.15,
    pulseDays: 11,
    pulseThresholds: [50, 80],
    maxPulses: 2,
    spikeEvery: 6,
    spikeShare: 0.00008,
    spikeRegions: 2,
    riskFloor: 45,
  },
  brutal: {
    memoryDays: 20,
    forecastDays: 3,
    cadence: 1,
    income: 1.35,
    maxBudget: 24,
    screenRegions: 3,
    effect: 1,
    traps: true,
    trapEvery: 14,
    trapDays: 2,
    trapCut: 0.25,
    pulseDays: 8,
    pulseThresholds: [50, 80],
    maxPulses: 3,
    spikeEvery: 4,
    spikeShare: 0.00014,
    spikeRegions: 3,
    riskFloor: 40,
  },
};

/** What each Director order costs, in millions. */
export const TITAN_COST = {
  screen: 3,
  media: 2,
  econ: 2,
  quarantine: 4,
  trap: 5,
} as const;

/** The named playbook. The union is the contract between the brain and the tick. */
export type TitanMove =
  | { kind: "screen"; regions: string[] }
  | { kind: "media"; regions: string[] }
  | { kind: "econ"; regions: string[] }
  | { kind: "quarantine"; region: string }
  | { kind: "trap-open"; region: string }
  | { kind: "trap-close"; region: string }
  | { kind: "pulse"; threshold: number }
  | { kind: "spike"; regions: string[] };

export interface TitanRisk {
  id: string;
  /** 0–100, higher is more likely to become the next flashpoint. */
  risk: number;
}

const PATTERNS: TitanPattern[] = ["stealth", "unrest", "smuggling", "lockdown"];

const clamp01 = (value: number) => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));

/**
 * One Titan per run. The seed is carried for the replay contract even though the current playbook is
 * a deterministic ranking: a later tiebreak can use it without changing the shape of the state.
 */
export function createTitan(mode: GameMode, difficulty: DifficultyId, seed: number): TitanState {
  return {
    side: mode === "cure" ? "apex" : "director",
    difficulty,
    seed,
    recent: [],
    dominant: null,
    confidence: 0,
    budget: 0,
    pulses: 0,
    spent: [],
    trap: null,
    lastMoveDay: 0,
    lastMove: "",
    lastTrapDay: -999,
    lastSpikeDay: -999,
  };
}

/**
 * What the player seems to be doing today, from signals the run already writes. All four are 0–1:
 *
 * - `stealth`: a wide outbreak with almost no visible severity — the player is spreading quietly.
 * - `unrest`: the countries are angry and the media is loud — disinformation and pressure.
 * - `smuggling`: economic strain, lines around closures, the sea and the airports.
 * - `lockdown`: the world chair is sealing borders and buying laboratories fast.
 */
export function readPlayerTactics(st: GameState, defs: TitanDefs): TitanReading {
  const ids = Object.keys(defs).filter((id) => st.regions[id]);
  let pop = 0;
  let ever = 0;
  let unrest = 0;
  let smuggling = 0;
  let closed = 0;
  for (const id of ids) {
    const def = defs[id];
    const r = st.regions[id];
    pop += def.pop;
    ever += r.infected + r.dead + r.immune;
    unrest += clamp01(((r.unrest ?? 30) - 30) / 60);
    smuggling += r.smugglingActive ? 1 : clamp01(((r.econStrain ?? 10) - 50) / 50);
    if (r.bordersClosed) closed += 1;
  }
  const n = Math.max(1, ids.length);
  const reach = clamp01(ever / Math.max(1, pop) / 0.06);
  const severity = st.stats?.severity ?? 0;
  const stealth = reach * (severity < 12 ? 1 : severity < 25 ? 0.45 : 0.1);
  const media = clamp01((st.institutions?.media?.alert ?? 0) / 100);
  const lockdown =
    st.mode === "cure"
      ? clamp01((closed / n) * 1.4 + Math.min(0.4, (st.labs ?? 0) / 20) + Math.min(0.2, (st.responseSpent ?? 0) / 100))
      : 0;
  return {
    day: st.day,
    stealth,
    unrest: clamp01(unrest / n + media * 0.2),
    smuggling: clamp01(smuggling / n),
    lockdown,
  };
}

/**
 * Fold today's reading into the rolling window and re-derive the dominant tactic. The 0.35 floor is a
 * floor, not a profile: below it the Director sees no pattern worth a counter-offensive, and one
 * noisy day cannot move the window's mean far. `confidence` is the window's mean, not a vote count.
 */
export function observeTitan(t: TitanState, st: GameState, defs: TitanDefs): TitanReading {
  const reading = readPlayerTactics(st, defs);
  t.recent.push(reading);
  const window = TITAN_SETUP[t.difficulty]?.memoryDays ?? 18;
  while (t.recent.length > window) t.recent.shift();
  let best: TitanPattern | null = null;
  let bestValue = 0;
  for (const pattern of PATTERNS) {
    const mean = t.recent.reduce((sum, row) => sum + row[pattern], 0) / t.recent.length;
    // Stable tiebreak on the pattern order, so a flat window does not flip day to day.
    if (mean > bestValue + 1e-9) {
      bestValue = mean;
      best = pattern;
    }
  }
  t.dominant = bestValue >= 0.35 ? best : null;
  t.confidence = Math.round(bestValue * 100) / 100;
  return reading;
}

/**
 * The threat radar: which countries are the next flashpoints. Neighbour cases are the strongest
 * signal; open air and sea routes turn a neighbour into a corridor; economic strain is where a
 * smuggling line starts, and low compliance is where a country stops testing. `days` lengthens the
 * neighbour term for the harder chairs, which is the "2–3 days ahead" part of the promise. Screening
 * is subtracted because it is exactly the thing the Director bought to make the forecast wrong.
 */
export function forecastRisk(
  st: GameState,
  defs: TitanDefs,
  neighbours: TitanNeighbours,
  days = 2,
): TitanRisk[] {
  const horizon = 1 + Math.max(0, days - 1) * 0.35;
  const rows: TitanRisk[] = [];
  for (const id of Object.keys(defs)) {
    const def = defs[id];
    const r = st.regions[id];
    if (!r) continue;
    let neighbour = 0;
    for (const nb of neighbours[id] ?? []) {
      const other = st.regions[nb];
      const otherDef = defs[nb];
      if (!other || !otherDef) continue;
      neighbour = Math.max(
        neighbour,
        (other.infected + other.dead + other.immune) / Math.max(1, otherDef.pop),
      );
    }
    const route = ((def.air + def.sea) / 2) * (r.bordersClosed ? 0.15 : 1);
    const own = (r.infected + r.dead + r.immune) / Math.max(1, def.pop);
    const econ = clamp01((r.econStrain ?? 10) / 100);
    const lowCompliance = clamp01((100 - (r.compliance ?? 80)) / 100);
    const screening = clamp01((r.screening ?? 0) / 100);
    // 0.5% of a neighbour's population is an established outbreak, not a rounding error. The old
    // 8× scale only saturated at 12.5%, so a real 0.7%-infected neighbour scored under 10 and the
    // radar never reached its floor; 200× turns the same country into a hot corridor.
    const pressure = Math.min(1, neighbour * 200);
    const raw =
      0.42 * pressure * horizon +
      0.18 * route * (0.35 + pressure) +
      0.16 * econ +
      0.12 * lowCompliance +
      0.12 * Math.min(1, own * 10);
    rows.push({ id, risk: Math.min(100, Math.round(1000 * raw * (1 - 0.6 * screening)) / 10) });
  }
  return rows.sort((a, b) => b.risk - a.risk || a.id.localeCompare(b.id));
}

/** The top `n` ids for a ranking function, with a stable id tiebreak. */
function topBy(ids: string[], score: (id: string) => number, n: number): string[] {
  return [...ids]
    .sort((a, b) => score(b) - score(a) || a.localeCompare(b))
    .slice(0, Math.max(0, n));
}

/** A busy corridor the Director could leave open and then close with a test wave. */
function trapCandidate(st: GameState, defs: TitanDefs, risk: TitanRisk[]): string | null {
  for (const row of risk) {
    const r = st.regions[row.id];
    const def = defs[row.id];
    if (!r || !def) continue;
    const corridor = (def.air + def.sea) / 2;
    const traffic = r.smugglingActive || (r.econStrain ?? 0) >= 50;
    if (corridor < 0.45 || !traffic) continue;
    if (row.risk < 25) continue;
    return row.id;
  }
  return null;
}

/** One day for the world's chair: bank the purse, then buy the counter-play the player earned. */
function directorDay(
  st: GameState,
  defs: TitanDefs,
  neighbours: TitanNeighbours,
  t: TitanState,
  setup: TitanSetup,
): TitanMove | null {
  t.budget = Math.min(setup.maxBudget, t.budget + setup.income);
  const risk = forecastRisk(st, defs, neighbours, setup.forecastDays);
  const ids = Object.keys(defs).filter((id) => st.regions[id]);

  // A trap is a promise: once the corridor is open, the Director waits for the testing window instead
  // of spending the same purse somewhere else. A purse that cannot pay for the close waits, which is
  // the one turn the player can see it coming.
  if (t.trap) {
    if (st.day < t.trap.closesOn) return null;
    if (t.budget < TITAN_COST.trap) return null;
    t.budget -= TITAN_COST.trap;
    const region = t.trap.region;
    t.trap = null;
    t.lastMoveDay = st.day;
    t.lastMove = "trap-close";
    return { kind: "trap-close", region };
  }

  if (st.day - t.lastMoveDay < setup.cadence) return null;

  if (
    setup.traps &&
    st.day - t.lastTrapDay >= setup.trapEvery &&
    t.budget >= TITAN_COST.trap
  ) {
    const region = trapCandidate(st, defs, risk);
    if (region) {
      t.budget -= TITAN_COST.trap;
      t.lastTrapDay = st.day;
      t.lastMoveDay = st.day;
      t.lastMove = "trap-open";
      t.trap = { region, closesOn: st.day + setup.trapDays };
      return { kind: "trap-open", region };
    }
  }

  if (t.dominant === "unrest" && t.budget >= TITAN_COST.media) {
    // Media and economic support alternate: one buys down the anger, the other removes its cause.
    const media = t.lastMove !== "media";
    const regions = topBy(
      ids,
      (id) => (media ? st.regions[id].unrest ?? 0 : st.regions[id].econStrain ?? 0),
      setup.screenRegions,
    );
    if (regions.length) {
      const cost = media ? TITAN_COST.media : TITAN_COST.econ;
      t.budget -= cost;
      t.lastMoveDay = st.day;
      t.lastMove = media ? "media" : "econ";
      return media ? { kind: "media", regions } : { kind: "econ", regions };
    }
  }

  if (t.dominant === "stealth" || t.dominant === "smuggling") {
    // Quiet spread is answered at the border: watch the routes into the countries the radar says are
    // next. The cure programme is the world's own clock; the Director does not buy it, because a
    // second research budget is a cheat rather than a counter-play.
    if (t.budget >= TITAN_COST.screen) {
      const regions = risk
        .filter((row) => row.risk >= 20)
        .slice(0, setup.screenRegions)
        .map((row) => row.id);
      if (regions.length) {
        t.budget -= TITAN_COST.screen;
        t.lastMoveDay = st.day;
        t.lastMove = "screen";
        return { kind: "screen", regions };
      }
    }
    return null;
  }

  const hot = risk.filter((row) => row.risk >= setup.riskFloor);
  if (hot.length && t.budget >= TITAN_COST.quarantine) {
    t.budget -= TITAN_COST.quarantine;
    t.lastMoveDay = st.day;
    t.lastMove = "quarantine";
    return { kind: "quarantine", region: hot[0].id };
  }
  if (hot.length && t.budget >= TITAN_COST.screen) {
    t.budget -= TITAN_COST.screen;
    t.lastMoveDay = st.day;
    t.lastMove = "screen";
    return { kind: "screen", regions: hot.slice(0, setup.screenRegions).map((row) => row.id) };
  }
  return null;
}

/** The low-compliance countries a spike or a forced mutation is aimed at. */
function lowCompliance(st: GameState, defs: TitanDefs, n: number): string[] {
  const ids = Object.keys(defs).filter((id) => st.regions[id]);
  return topBy(ids, (id) => 100 - (st.regions[id].compliance ?? 80), n);
}

/** Regions where the world's own measures have made people poor and angry at once. */
function angryRegions(st: GameState, defs: TitanDefs, n: number): string[] {
  const ids = Object.keys(defs).filter((id) => {
    const r = st.regions[id];
    return r && (r.econStrain ?? 0) > 65 && (r.unrest ?? 0) > 60;
  });
  return topBy(ids, (id) => (st.regions[id].econStrain ?? 0) + (st.regions[id].unrest ?? 0), n);
}

/**
 * One day for the disease's chair. It banks mutation pulses and refuses to spend them before the
 * programme reaches 50% and 80%, because a mutation at 20% is a footnote and one at 79% is the race.
 * Between those beats it seeds the countries where the world's own lockdown has left people poor and
 * angry: that is the spread the measures created, not a second outbreak invented by the AI.
 */
function apexDay(
  st: GameState,
  defs: TitanDefs,
  t: TitanState,
  setup: TitanSetup,
): TitanMove | null {
  t.pulses = Math.min(setup.maxPulses, t.pulses + 1 / setup.pulseDays);

  for (const threshold of setup.pulseThresholds) {
    if (st.cure < threshold || t.spent.includes(threshold) || t.pulses < 1) continue;
    t.pulses -= 1;
    t.spent.push(threshold);
    t.lastMoveDay = st.day;
    t.lastMove = "pulse";
    return { kind: "pulse", threshold };
  }

  const angry = angryRegions(st, defs, setup.spikeRegions);
  if (angry.length && st.day - t.lastSpikeDay >= setup.spikeEvery) {
    // After both thresholds are spent, spare pulses go into the same unrest instead of idling.
    const spare = t.spent.includes(80) && t.pulses >= 1;
    if (spare) t.pulses -= 1;
    t.lastSpikeDay = st.day;
    t.lastMoveDay = st.day;
    t.lastMove = "spike";
    return { kind: "spike", regions: angry };
  }

  return null;
}

/**
 * The whole day's decision, or null when the Titan saves its purse/turn. This function mutates only
 * the Titan's own memory (window, budget, pulses, trap, last-move stamps); it never touches cases,
 * borders, meters or the cure. `stepDay` applies the returned order through the existing levers, which
 * is what makes a clone of the state safe to reason about.
 */
export function titanDay(
  st: GameState,
  defs: TitanDefs,
  neighbours: TitanNeighbours,
): TitanMove | null {
  const t = st.titan;
  if (!t || st.phase !== "playing") return null;
  const setup = TITAN_SETUP[t.difficulty] ?? TITAN_SETUP.normal;
  observeTitan(t, st, defs);
  return t.side === "director"
    ? directorDay(st, defs, neighbours, t, setup)
    : apexDay(st, defs, t, setup);
}

/** What a forced mutation seeds when the genome cannot pay for its own power. */
export function forcedMutationShare(difficulty: DifficultyId): number {
  return TITAN_SETUP[difficulty]?.spikeShare ?? 0.00008;
}

/** The low-compliance targets a forced mutation fallback uses. */
export function forcedMutationTargets(st: GameState, defs: TitanDefs, n = 1): string[] {
  return lowCompliance(st, defs, n);
}
