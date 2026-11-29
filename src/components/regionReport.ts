import { assetUrl } from "../assetUrl.ts";
import type { RegionState } from "../game/types";

/**
 * What the Region tab's field report reads, and what the map's news desk cuts to. All of it is
 * derived from the state the simulation owns: no wording lives in `sim.ts`, and nothing here can
 * change a number. The order of the checks is the priority — the loudest thing a country is doing is
 * the thing the panel shows: a riot, then a collapse, then the wards, then the research bench, then
 * the sealed border. A smuggling line is the picture only where the border is still open, because a
 * sealed country with a line was showing the same dock in half the world.
 */

export type RegionShot =
  | "riot"
  | "crisis"
  | "hospital"
  | "research"
  | "smuggling"
  | "unrest"
  | "closure"
  | "airport"
  | "reservoir"
  | "lockdown"
  | "triage"
  | "cure"
  | "recovery"
  | "standard";

export interface RegionClip {
  shot: RegionShot;
  /** Vite serves `public/` at the root, so no `/public` in here. */
  src: string;
  poster: string;
}

/**
 * The fifteen clips already in `public/news/`, grouped into the five languages the panel can speak:
 * the street (riot, unrest, crisis), the wards (hospital, triage), the border (closure, airport,
 * smuggling), the bench (research, reservoir) and the quiet profile (standard, cure, recovery).
 *
 * Every state keeps at least two pictures, because a single clip is a poster: the same frame in every
 * country with that state is what made the old panel read as one repeated smuggler's dock. The hash
 * below picks the variant from the country's own id, so the choice is stable tick to tick and
 * different country to country. A state with no pool (or one clip) draws the panel's telemetry
 * overlay instead of repeating it.
 */
const SHOT_CLIPS: Record<RegionShot, readonly string[]> = {
  // The street when it is out: the riot itself, and the protest it grows from.
  riot: ["riots_chaos", "protest_unrest"],
  // A society that has stopped functioning: the shut street, the empty terminal, the ambulance.
  crisis: ["lockdown_empty", "airport-empty", "street-ambulance-a"],
  // The wards at their limit, and the field hospital taking the overflow.
  hospital: ["hospital_surge", "field-triage", "street-ambulance-a"],
  // The programme's bench: the suits, and the lab the vaccine comes out of.
  research: ["lab-suits", "dormant_lab"],
  // A line at the docks, off the books. Only shown when the country actually runs one.
  smuggling: ["smuggling_port", "border_closure"],
  // Rising unrest before it is a riot: the protest is the warning.
  unrest: ["protest_unrest", "riots_chaos"],
  // A sealed border with the economy straining behind it: the closure, the locked street.
  closure: ["border_closure", "lockdown_empty", "airport-empty"],
  // Sealed, without the strain: the terminal with nobody in it, and the border itself.
  airport: ["airport-empty", "border_closure"],
  // A hidden cluster is a testing story, which is what the lab suits are.
  reservoir: ["dormant_lab", "lab-suits"],
  // Fear and obedience together: the empty street under lockdown, the terminal behind it.
  lockdown: ["lockdown_empty", "airport-empty"],
  // Earlier in the same wave: the field hospital and the ambulance that feeds it.
  triage: ["field-triage", "street-ambulance-b", "hospital_surge"],
  // A programme reaching the streets: the rollout, and the queue it makes.
  cure: ["cure_rollout", "vaccine-queue"],
  // Mostly through it: the queue outside the clinic is the picture of the end.
  recovery: ["vaccine-queue", "cure_rollout"],
  // Nothing is happening yet: the briefing room, the lab, the ambulance, a terminal or a berth.
  standard: [
    "who-briefing",
    "lab-suits",
    "street-ambulance-a",
    "street-ambulance-b",
    "airport-empty",
    "smuggling_port",
  ],
};

/**
 * A stable pick from a pool, keyed by the country's id: the same country keeps the same picture on
 * every tick, and two countries in the same state drift to different variants instead of sharing one.
 */
function pick(pool: readonly string[], seed: string): string {
  let sum = 0;
  for (let i = 0; i < seed.length; i++) sum = (sum + seed.charCodeAt(i) * (i + 7)) % 100000;
  return pool[sum % pool.length];
}

/**
 * What the selector reads off a region's definition. The extra fields are optional so a fixture that
 * only carries `pop` still resolves; real regions always have them.
 */
interface ProfileDef {
  pop: number;
  /** The hash key. Missing means the old population seed, which keeps fixtures stable. */
  id?: string;
  /** Healthcare quality: the field `priorityFactor` weighs, so it decides who can staff a lab. */
  wealth?: number;
  /** 0-1 air hub connectivity, 0-1 sea port connectivity, 0-1 density. */
  air?: number;
  sea?: number;
  density?: number;
}

/**
 * The quiet country's picture comes from its own profile: a big airport is a terminal, a port country
 * is the docks, a dense one is the street. The id hash then picks between that pool's variants, so two
 * port countries do not show the same berth.
 */
function quietPool(def: ProfileDef): readonly string[] {
  const air = def.air ?? 0.5;
  const sea = def.sea ?? 0.5;
  const density = def.density ?? 0.5;
  if (air >= 0.62) return ["airport-empty", "who-briefing"];
  if (sea >= 0.62) return ["smuggling_port", "who-briefing"];
  if (density >= 0.55) return ["street-ambulance-a", "street-ambulance-b"];
  return ["who-briefing", "lab-suits", "street-ambulance-a"];
}

/** A reservoir only counts as visible once it is strong and the country reports no active cases. */
export function dormantVisible(rs: Pick<RegionState, "dormantReservoir" | "infected">): boolean {
  return (rs.dormantReservoir ?? 0) > 20 && (rs.infected ?? 0) < 1;
}

type ShotState = Pick<
  RegionState,
  | "riotActive"
  | "smugglingActive"
  | "dormantReservoir"
  | "infected"
  | "bordersClosed"
  | "fear"
  | "compliance"
  | "econStrain"
  | "unrest"
  | "immune"
  | "dead"
  | "alert"
>;

export function regionShotFor(
  rs: ShotState,
  def: ProfileDef,
  /** The global programme, 0–100: a rollout only reaches a country once it is under way. */
  cure = 0,
  /** The world's built research capacity, 0–100: no bench, no lab footage. */
  capacity = 0,
): RegionShot {
  const share = rs.infected / Math.max(1, def.pop);
  const deadShare = rs.dead / Math.max(1, def.pop);
  if (rs.riotActive) return "riot";
  // A country that has lost a quarter of its people is a collapse, not a hospital story.
  if (deadShare >= 0.28 || share >= 0.5) return "crisis";
  // The wards: a real share of the country ill, with the alert level that comes with it.
  if (share >= 0.06 && (rs.alert ?? 0) >= 55) return "hospital";
  // The programme's bench. A lab only appears when the world is actually funding research (the
  // global cure and its capacity), and in a country with the science base to staff it.
  if (cure >= 15 && capacity >= 45 && (def.wealth ?? 1) >= 0.55) return "research";
  // A sealed border is what the country is doing, and the closure is the picture of it — even where
  // a smuggling line runs behind it, which the border pills already report.
  if (rs.bordersClosed && rs.econStrain > 55) return "closure";
  if (rs.bordersClosed) return "airport";
  // Only an open border with a line on it shows the line; a sealed one has a stronger picture.
  if (rs.smugglingActive) return "smuggling";
  if (dormantVisible(rs)) return "reservoir";
  if (rs.fear > 60 && rs.compliance > 65) return "lockdown";
  if (share >= 0.02) return "triage";
  if (rs.unrest > 55) return "unrest";
  const living = Math.max(1, def.pop - rs.dead);
  if (share < 0.01 && rs.immune / living >= 0.35) return "recovery";
  if (cure >= 20) return "cure";
  return "standard";
}

/** The clips a shot can draw. Public so the tests can hold a shot to its own pool. */
export function clipsForShot(shot: RegionShot): readonly string[] {
  return SHOT_CLIPS[shot];
}

export function regionClipFor(
  rs: Parameters<typeof regionShotFor>[0],
  def: Parameters<typeof regionShotFor>[1],
  cure = 0,
  capacity = 0,
): RegionClip | null {
  const shot = regionShotFor(rs, def, cure, capacity);
  const pool = shot === "standard" ? quietPool(def) : SHOT_CLIPS[shot];
  // One picture is a poster, not a feed: below two variants the panel draws its own telemetry
  // instead of putting the same frame in every country with this state.
  if (pool.length < 2) return null;
  const name = pick(pool, def.id ?? String(def.pop));
  if (!name) return null;
  return { shot, src: assetUrl(`news/${name}.mp4`), poster: assetUrl(`news/${name}.webp`) };
}

/** Every clip this module can ask for, for the asset test. */
export function regionClipNames(): string[] {
  const names = new Set<string>();
  for (const pool of Object.values(SHOT_CLIPS)) for (const name of pool) names.add(name);
  return [...names];
}

/**
 * One line, at most. It is an eyewitness headline, not a report: the panel already prints the numbers
 * in bars and pills, so this is the sentence a person would say standing in that country. The order
 * mirrors `regionShotFor`, so the sentence and the window never tell different stories.
 */
export function regionFieldFor(
  rs: ShotState,
  def: ProfileDef,
  cure = 0,
  capacity = 0,
): string {
  const share = rs.infected / Math.max(1, def.pop);
  const deadShare = rs.dead / Math.max(1, def.pop);
  if (rs.riotActive) return "Riots in the street: the emergency services are pulling back.";
  if (deadShare >= 0.28 || share >= 0.5) {
    return "Society has collapsed; no help is getting through.";
  }
  if (share >= 0.06 && (rs.alert ?? 0) >= 55) {
    return "Intensive care is full; patients are lying in the corridors.";
  }
  if (cure >= 15 && capacity >= 45 && (def.wealth ?? 1) >= 0.55) {
    return "The lab is working on the vaccine day and night.";
  }
  if (rs.bordersClosed && rs.econStrain > 55) {
    return "The border is shut and the economy is buckling under it.";
  }
  if (rs.bordersClosed) return "Airports are sealed; only freight still moves.";
  if (rs.smugglingActive) return "The border is shut, but the docks are still working.";
  if (dormantVisible(rs)) return "A cluster with no known source stays off the count.";
  if (rs.fear > 60 && rs.compliance > 65) return "Empty streets: nobody goes outside any more.";
  if (share >= 0.02) return "Field hospitals are absorbing the stream of the sick.";
  if (rs.unrest > 55) return "The mood is turning; the streets are growing restless.";
  if (rs.compliance < 45) return "Fewer and fewer people follow the rules.";
  if (rs.econStrain >= 65) return "The economy has stopped and the shelves are thinning.";
  const living = Math.max(1, def.pop - rs.dead);
  if (share < 0.01 && rs.immune / living >= 0.35) {
    return "Calm has returned; the hospitals can breathe again.";
  }
  if (cure >= 20) return "The rollout is reaching more streets every day.";
  return "The country is quiet; the first cases stay contained.";
}

export interface BorderStatus {
  /** `true` is open. Air and sea close with the border; land closes with it too. */
  air: boolean;
  sea: boolean;
  land: boolean;
}

/**
 * The three ways into a country. A sealed border shuts the airports and the ports. The land border is
 * closed as well, unless a smuggling line is running: then the road is still there, just not legally,
 * and the pill says so rather than pretending the closure holds.
 */
export function borderStatusFor(
  rs: Pick<RegionState, "bordersClosed" | "smugglingActive">,
): BorderStatus {
  return {
    air: !rs.bordersClosed,
    sea: !rs.bordersClosed,
    land: !rs.bordersClosed || rs.smugglingActive,
  };
}

type SocialState = Pick<
  RegionState,
  | "riotActive"
  | "smugglingActive"
  | "dormantReservoir"
  | "infected"
  | "bordersClosed"
  | "econStrain"
  | "fear"
  | "compliance"
>;

/**
 * What the world desk cuts to. The bulletin's own topic decides the footage, except when something
 * is happening in the streets: then the desk shows that, because a live desk cuts to the riot, not to
 * the press conference it was already showing. Only the social emergencies are in here — a cure
 * milestone keeps its lab, and a death toll keeps its wards.
 */
export function newsEventClip(world: { regions: Record<string, SocialState> }): RegionClip | null {
  const regions = Object.values(world.regions ?? {});
  const shot: RegionShot | null = regions.some((r) => r.riotActive)
    ? "riot"
    : regions.some((r) => r.smugglingActive)
      ? "smuggling"
      : regions.some((r) => dormantVisible(r))
        ? "reservoir"
        : regions.some((r) => r.bordersClosed && r.econStrain > 55)
          ? "closure"
          : regions.some((r) => r.fear > 60 && r.compliance > 65)
            ? "lockdown"
            : null;
  if (!shot) return null;
  const name = pick(SHOT_CLIPS[shot], String(regions.length));
  return { shot, src: assetUrl(`news/${name}.mp4`), poster: assetUrl(`news/${name}.webp`) };
}
