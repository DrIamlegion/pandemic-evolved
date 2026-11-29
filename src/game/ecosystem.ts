/**
 * The social ecosystem: four meters per country that describe how its people live through the
 * outbreak — how afraid they are, what the economy is doing, how close they are to the streets, and
 * whether they still follow the rules.
 *
 * **What reads the meters.** Only the three mechanics in this file do: a smuggling line (a closed
 * border over a strained economy), a riot (rage without the goodwill to follow rules) and a dormant
 * reservoir (cases left behind where nobody tests). Nothing else in the tick reads them — no
 * transmission, death, DNA or cure formula — which is why the balance gate (222/288) and
 * `npm run balance:cure` stay where they were. The mechanics themselves are calibrated to be part of
 * the story and not part of the win rate; moving a meter into a core formula is a separate step with
 * its own sweep (`balance:meters`).
 *
 * The module is pure and imports nothing, so the numbers can be tested without a browser, a seed or
 * a game state: `nextMeters` maps yesterday's four values plus today's readings to today's four, and
 * the three mechanics are pure functions of the state they are given.
 *
 * The constants below are *not* calibrated. They are chosen to be plausible and bounded (0–100,
 * clamped) while the layer is inert. When the layer starts feeding the simulation, every number here
 * is a lever with a sweep behind it.
 */

export interface SocialMeters {
  /** 0 calm, 100 panic. Rises with bodies and cases nearby, falls slowly once it is quiet. */
  fear: number;
  /** 0 the economy runs, 100 it is shut. Rises with sealed borders and a sick workforce. */
  econStrain: number;
  /** 0 quiet, 100 riots. Rises with economic pain and disinformation, damped by real fear. */
  unrest: number;
  /** 0 nobody cooperates, 100 everybody does. Rises with fear, falls with unrest and fatigue. */
  compliance: number;
}

/** What a country looks like before the outbreak reaches it, and what each meter drifts back to. */
export const SOCIAL_DEFAULTS: Readonly<SocialMeters> = {
  fear: 10,
  econStrain: 10,
  unrest: 10,
  compliance: 80,
};

export function clampMeter(value: number): number {
  // A broken number is a quiet country, not a panicking one; an infinite one is simply the end of
  // the scale, which the clamp already knows how to hold.
  if (Number.isNaN(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

/**
 * Reads the four fields off anything that might carry them. A fixture, a share link or a state built
 * before this layer existed has no such fields; each one falls back to its safe starting value, so an
 * old run opens exactly as it did and gains the meters instead of a `NaN`.
 */
export function ensureMeters(carrier: Partial<SocialMeters> | null | undefined): SocialMeters {
  return {
    fear: clampMeter(carrier?.fear ?? SOCIAL_DEFAULTS.fear),
    econStrain: clampMeter(carrier?.econStrain ?? SOCIAL_DEFAULTS.econStrain),
    unrest: clampMeter(carrier?.unrest ?? SOCIAL_DEFAULTS.unrest),
    compliance: clampMeter(carrier?.compliance ?? SOCIAL_DEFAULTS.compliance),
  };
}

/** Today's readings for one country. Everything here is taken from numbers the simulation owns. */
export interface MeterReading {
  id: string;
  /** The country's population, so cases and deaths become shares rather than raw counts. */
  pop: number;
  infected: number;
  dead: number;
  /** New cases reported today (the day's own delta, not the cumulative figure). */
  newInfections: number;
  /** New deaths today. */
  newDeaths: number;
  /** Regional vigilance, 0–100: what the government is willing to do. */
  alert: number;
  bordersClosed: boolean;
  /** A measure is in force: sealed borders, a lockdown, a vaccination programme or high vigilance. */
  measures: boolean;
  /** Disinformation and media pressure, 0–1: attention, the media institution, a fake-news run. */
  mediaPressure: number;
  /** A smuggling line is running: illegal trade eases the shortage a little. */
  smuggling?: boolean;
  /** The streets are out: rage feeds on itself and spends the goodwill the measures bought. */
  riot?: boolean;
  /** Adjacent countries, by id. Fear and outbreaks travel along these edges. */
  neighbours: string[];
}

/** The same reading, with the neighbours already folded in, so the arithmetic stays local. */
export interface MeterSignal extends Omit<MeterReading, "neighbours"> {
  /** Mean fear of the adjacent countries, 0–100. */
  neighbourFear: number;
  /** Mean share of the neighbours' populations that was infected or died today. */
  neighbourOutbreak: number;
}

/**
 * Damping: move a fraction of the way to the target each day. The two rates are the whole point of
 * the system — fear and economic strain rise faster than they fade, compliance falls faster than it
 * returns, and unrest settles slowly. A single rate would make every meter a spring with the same
 * stiffness and the country would feel the same in every crisis.
 */
const DAMPING = {
  fear: { rise: 0.22, fall: 0.06 },
  econStrain: { rise: 0.18, fall: 0.05 },
  unrest: { rise: 0.2, fall: 0.08 },
  compliance: { rise: 0.1, fall: 0.16 },
} as const;

function approach(value: number, target: number, rate: { rise: number; fall: number }): number {
  const k = target > value ? rate.rise : rate.fall;
  return clampMeter(value + (target - value) * k);
}

/** A 0–1 curve with no cliff: 0 at nothing, 1 at large inputs, half-way at 1. */
function smooth(x: number): number {
  const v = Math.max(0, x);
  return v / (1 + v);
}

/**
 * The four targets for today, in one place so they can be read as a story rather than four formulas:
 * bodies and cases make people afraid, sealed borders and a sick workforce cost money, economic pain
 * plus disinformation fills the streets (unless fear keeps people indoors), and fear buys compliance
 * until unrest and long measures spend it again.
 *
 * The street and the rules read the country as it was *yesterday* (`before`), not the targets being
 * computed here: unrest reacts to the economy people actually live in, and compliance to the fear and
 * the unrest that were already there. Each target is written against its rest value, so a quiet
 * country settles at exactly 10/10/10/80 instead of at whatever its penalties add up to.
 */
function targets(signal: MeterSignal, before: SocialMeters): SocialMeters {
  const pop = Math.max(1, signal.pop);
  const infectedShare = signal.infected / pop;
  const deadShare = signal.dead / pop;
  const newInfShare = Math.max(0, signal.newInfections) / pop;
  const newDeadShare = Math.max(0, signal.newDeaths) / pop;

  const fear =
    SOCIAL_DEFAULTS.fear +
    34 * smooth(newDeadShare * 20000) +
    18 * smooth(newInfShare * 250) +
    12 * smooth(infectedShare * 10) +
    10 * smooth(deadShare * 25) +
    8 * (clampMeter(signal.alert) / 100) +
    0.18 * clampMeter(signal.neighbourFear) +
    10 * smooth(signal.neighbourOutbreak * 2000);

  const econStrain =
    SOCIAL_DEFAULTS.econStrain +
    (signal.bordersClosed ? 38 : 0) +
    (signal.measures ? 20 : 0) +
    24 * smooth(infectedShare * 8) -
    // A line that still moves goods keeps a little of the economy alive: the shortage is real, but
    // not as total as the official closure says.
    (signal.smuggling ? SOCIAL_MECHANICS.smuggling.relief : 0);

  // Fear keeps people indoors, so it damps unrest; the pain of a closed economy and the noise of
  // disinformation do the opposite. When fear falls while the economy still hurts, the street fills.
  const media = Math.min(1, Math.max(0, signal.mediaPressure));
  const unrest =
    SOCIAL_DEFAULTS.unrest +
    0.5 * (before.econStrain - SOCIAL_DEFAULTS.econStrain) +
    30 * media * smooth(before.econStrain / 55) -
    0.35 * Math.max(0, before.fear - 30) +
    // A riot is its own fuel: once the street is out, it recruits from the same anger it creates.
    (signal.riot ? 6 : 0);

  // Measures buy compliance through fear, but a long closure and a restless country spend it. The
  // fatigue term is what makes "just lock everything down" a decision instead of a free win.
  const fatigue = signal.measures ? 12 + 8 * (clampMeter(signal.alert) / 100) : 0;
  const compliance =
    80 +
    0.35 * (before.fear - SOCIAL_DEFAULTS.fear) -
    0.55 * (before.unrest - SOCIAL_DEFAULTS.unrest) -
    fatigue -
    // Rules are the first thing a riot spends.
    (signal.riot ? 4 : 0);

  return {
    fear: clampMeter(fear),
    econStrain: clampMeter(econStrain),
    unrest: clampMeter(unrest),
    compliance: clampMeter(compliance),
  };
}

/**
 * One country, one day. `current` is yesterday's reading (missing fields fall back to the safe
 * defaults), `signal` is today's observation. Returns new values; nothing is mutated.
 */
export function nextMeters(
  current: Partial<SocialMeters> | null | undefined,
  signal: MeterSignal,
): SocialMeters {
  const before = ensureMeters(current);
  const aim = targets(signal, before);
  return {
    fear: approach(before.fear, aim.fear, DAMPING.fear),
    econStrain: approach(before.econStrain, aim.econStrain, DAMPING.econStrain),
    unrest: approach(before.unrest, aim.unrest, DAMPING.unrest),
    compliance: approach(before.compliance, aim.compliance, DAMPING.compliance),
  };
}

/**
 * The whole world for one day: every country is measured against the same snapshot, so the order of
 * the regions cannot change the result and a neighbour's fear is yesterday's, not a value this pass
 * just wrote.
 */
export function advanceMeters(
  current: Record<string, Partial<SocialMeters> | undefined>,
  readings: MeterReading[],
): Record<string, SocialMeters> {
  const before = new Map<string, SocialMeters>();
  const byId = new Map<string, MeterReading>();
  for (const reading of readings) {
    before.set(reading.id, ensureMeters(current[reading.id]));
    byId.set(reading.id, reading);
  }

  const next: Record<string, SocialMeters> = {};
  for (const reading of readings) {
    const neighbours = reading.neighbours.filter((id) => before.has(id) && byId.has(id));
    const count = Math.max(1, neighbours.length);
    let fearSum = 0;
    let outbreakSum = 0;
    for (const id of neighbours) {
      const meters = before.get(id);
      const other = byId.get(id);
      if (!meters || !other) continue;
      fearSum += meters.fear;
      outbreakSum +=
        (Math.max(0, other.newInfections) + Math.max(0, other.newDeaths)) / Math.max(1, other.pop);
    }
    next[reading.id] = nextMeters(before.get(reading.id), {
      ...reading,
      neighbourFear: neighbours.length === 0 ? 0 : fearSum / count,
      neighbourOutbreak: neighbours.length === 0 ? 0 : outbreakSum / count,
    });
  }
  return next;
}

/**
 * One game's tally of the three mechanics, kept for the balance gate's health checks. The counters are
 * bookkeeping only: nothing in the simulation reads them.
 */
export interface SocialEvents {
  /** Smuggling *episodes* (a wave of lines opening after none), not regions. */
  smuggling: number;
  /** Reservoirs left behind plus reservoirs that surfaced again. */
  reservoirs: number;
  /** Riots that started. */
  riots: number;
  /** Whether a line is running anywhere, so the next day knows whether it is counting a new wave. */
  smugglingOn: boolean;
}

export const EMPTY_EVENTS: SocialEvents = {
  smuggling: 0,
  reservoirs: 0,
  riots: 0,
  smugglingOn: false,
};

/**
 * The levers behind the three mechanics, in one place. These are deliberately small: the mechanics are
 * there to make the meters *do* something a player can see in the numbers, not to reprice the game.
 * `transfer` is a fraction of the neighbour's infectious source per day (the legal overland flow is
 * 0.00016 of it), so a line is a trickle next to the traffic it replaces.
 */
export const SOCIAL_MECHANICS = {
  smuggling: {
    /** A closed border over this much economic strain (or this much rage) opens a line. */
    econOn: 65,
    unrestOn: 70,
    /** Hysteresis: a running line survives until the pressure really falls, so it does not flicker. */
    econOff: 55,
    unrestOff: 60,
    /** Share of the neighbour's source that crosses per day while a line is running. */
    transfer: 0.000002,
    /** Points of economic strain a line takes off the target: trade continues, off the books. */
    relief: 5,
  },
  riot: {
    unrestOn: 75,
    complianceOn: 35,
    unrestOff: 60,
    /** Consecutive days a riot can hold a region; past this the street burns out whatever happens. */
    maxDays: 35,
    /** The vigilance brake on spread (`0.15`) is replaced by this while the streets are out. */
    brake: 0.09,
    /** Share of the region's own care that still reaches people during a riot (cure chair). */
    care: 0.6,
  },
  reservoir: {
    /** Strength a quiet region leaves behind, by how tough the pathogen is on surfaces. */
    strength: { bacteria: 45, fungus: 60, virus: 22 },
    /** Daily decay from time alone, plus what active care burns off. */
    decay: 0.5,
    cureCare: 2.2,
    alertCare: 0.8,
    cureChairCare: 0.4,
    /** Below this share of the population (and with no new cases) a region counts as quiet. */
    quietShare: 1e-6,
    /** A reservoir has to lie quiet this long before it can surface again. */
    igniteAfter: 21,
    /** Falls apart once the streets are back out: compliance below this and it surfaces. */
    igniteBelow: 60,
    /** Strength spent per surfacing. */
    igniteCost: 15,
    /** Cases a surfacing leaves: a cluster nobody can trace, not a second wave. */
    igniteShare: 1e-7,
    /** Reservoirs counted per game (left behind and surfaced together), so no run is all reservoirs. */
    perRun: 4,
  },
} as const;

/** A country's view for the smuggling rule: yesterday's meters, which is what the tick reads. */
export interface SmugglingView {
  bordersClosed: boolean;
  econStrain: number;
  unrest: number;
}

/**
 * Whether a line is running. A closed border is the door; the pressure is what makes someone open it.
 * Once a line exists it keeps running until the economy (or the rage) has genuinely come down, so a
 * single quiet day cannot close it and reopen it the next.
 */
export function smugglingActive(was: boolean, r: SmugglingView): boolean {
  if (!r.bordersClosed) return false;
  const m = SOCIAL_MECHANICS.smuggling;
  return was
    ? r.econStrain > m.econOff || r.unrest > m.unrestOff
    : r.econStrain > m.econOn || r.unrest > m.unrestOn;
}

/**
 * One day of a riot. `days` is both the streak and, once it is over, the cooldown: a region that has
 * just burned through `maxDays` needs those days again before it can start a new one, which is what
 * keeps "consecutive" bounded instead of a region living in permanent riot.
 */
export function riotStep(
  active: boolean,
  days: number,
  r: { unrest: number; compliance: number },
): { active: boolean; days: number } {
  const m = SOCIAL_MECHANICS.riot;
  const streak = Math.max(0, Math.floor(days));
  if (active) {
    const nextStreak = streak + 1;
    return {
      active: r.unrest > m.unrestOff && nextStreak <= m.maxDays,
      days: Math.min(m.maxDays, nextStreak),
    };
  }
  if (streak > 0) return { active: false, days: streak - 1 };
  if (r.unrest > m.unrestOn && r.compliance < m.complianceOn) return { active: true, days: 1 };
  return { active: false, days: 0 };
}

/** What active care burns off a reservoir per day: the cure first, then the region's own vigilance. */
export function reservoirCare(cure: number, alert: number, cureChair: boolean): number {
  const m = SOCIAL_MECHANICS.reservoir;
  return (
    (clampMeter(cure) / 100) * m.cureCare +
    (clampMeter(alert) / 100) * m.alertCare +
    (cureChair ? m.cureChairCare : 0)
  );
}

/** One day of a reservoir: it fades with care, and surfaces when the country has stopped watching. */
export function reservoirStep(input: {
  value: number;
  age: number;
  compliance: number;
  care: number;
}): { value: number; ignite: boolean } {
  const m = SOCIAL_MECHANICS.reservoir;
  let value = Math.max(0, input.value - (m.decay + Math.max(0, input.care)));
  const ignite =
    value >= m.igniteCost && input.age >= m.igniteAfter && input.compliance < m.igniteBelow;
  if (ignite) value = Math.max(0, value - m.igniteCost);
  return { value, ignite };
}

/**
 * Whether a country that has fallen quiet leaves cases behind. It needs a tough pathogen, a country
 * that is effectively at zero cases with nothing new reported, and a population nobody is testing:
 * low fear or low compliance both mean the surveillance has gone, and the reservoir is what that
 * blindness leaves in the ground.
 */
export function leavesReservoir(input: {
  infected: number;
  pop: number;
  newInfections: number;
  fear: number;
  compliance: number;
  toughness: number;
  day: number;
}): boolean {
  const m = SOCIAL_MECHANICS.reservoir;
  if (input.toughness <= 0) return false;
  if (input.day < 10) return false;
  if (input.newInfections > 0) return false;
  if (input.infected >= Math.max(1, input.pop * m.quietShare)) return false;
  return input.fear < 35 || input.compliance < 55;
}
