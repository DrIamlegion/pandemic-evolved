import {
  DIFFICULTIES,
  NODES,
  NODE_BY_ID,
  PATHOGENS,
  activeSynergies,
  blockedBy,
  deriveStats,
  isClosedOn,
  nodeCost,
} from "./evolution";
import { GENE_SLOTS, GENES, geneEffects, withGenes } from "./genes";
import { SCENARIOS, scenarioFx } from "./scenarios";
import { manifestoClaim } from "./manifesto";
import { OPERATIONS, opCost, operationBlocked } from "./ops";
import type { OperId } from "./ops";
import {
  INFILTRATION,
  INSTITUTION,
  INSTITUTIONS,
  INSTITUTION_ORDER,
  freshInstitutions,
  institutionStance,
  resolveInfiltration,
} from "./institutions";
import type { InfiltrationChallenge } from "./institutions";
import { BURNOUT, CURE, CURE_ACTIONS, CURE_WORLD, ERADICATION, cureBlocked } from "./cure";
import type { CureActionId } from "./cure";
import {
  EMPTY_EVENTS,
  SOCIAL_DEFAULTS,
  SOCIAL_MECHANICS,
  advanceMeters,
  leavesReservoir,
  reservoirCare,
  reservoirStep,
  riotStep,
  smugglingActive,
} from "./ecosystem";
import {
  EMPTY_UNIQUE,
  advanceUnique,
  ensureUnique,
  uniqueBloomFor,
  uniqueCareScale,
  uniqueComplianceFor,
  uniqueReservoirBoost,
  uniqueResistance,
  uniqueTravelScale,
  useUnique,
} from "./unique";
import {
  TITAN_SETUP,
  createTitan,
  forcedMutationShare,
  forcedMutationTargets,
  titanDay,
} from "./titanAi";
import type { TitanMove } from "./titanAi";

import { ARCHIVE } from "./history";
import type { ArchiveKey } from "./history";
import { ADJACENCY } from "./map";
import { REGIONS, REGION_BY_ID, TOTAL_POP } from "./regions";
import type {
  DifficultyId,
  GameMode,
  EvolutionNode,
  GameState,
  Culture,
  GeneId,
  NewsKind,
  NewsTopic,
  InstitutionId,
  PathogenId,
  RegionDef,
  RegionState,
  ScenarioId,
  Manifesto,
  CureMode,
  TaxScope,
} from "./types";

export interface StartConfig {
  diseaseName: string;
  pathogen: PathogenId;
  difficulty: DifficultyId;
  origin: string;
  /** Fixed RNG seed for a reproducible run; omit for a fresh random outbreak. */
  seed?: number;
  /** Pre-run gene loadout, at most GENE_SLOTS entries. */
  genes?: string[];
  scenario?: string;
  /** Which side the player runs; `pathogen` unless the world was chosen. */
  mode?: GameMode;
  /** The story a fake-news run is built from; ignored by every other scenario. */
  manifesto?: Manifesto;
  /** A rival's result from a challenge link. */
  challenge?: { deadPct: number; day: number };
  /**
   * Which purchases the complexity surcharge counts. Left out means the shipped `global` rule; only
   * `scripts/gap-sweep.mjs --tax=section` sets it, because a per-section taks is a measurement arm.
   */
  taxScope?: TaxScope;
  /**
   * What drives the cure clock. Shipped is `priority`: each region funds research in proportion to its
   * own outbreak, at `PRIORITY_CURE.floor` until the world notices. `global` — the flat capacity stock
   * — is the arm that reproduces every measurement taken before the re-calibration, e.g.
   * `scripts/gap-sweep.mjs --cure=global`.
   */
  cureMode?: CureMode;
  /**
   * Run the anticipatory Titan. Off unless the caller asks for it: the app turns it on for a player's
   * run, while the 288-run gate and `balance:cure` leave it out so they keep measuring the calibrated
   * baseline. A fixture can opt in with `?titan=1`.
   */
  titan?: boolean;
  /**
   * A run somebody is watching: only then does the map grow field samples, because they exist to be
   * clicked. The app and the fixture links set it; every sweep, the clock and the gate leave it out, so
   * `npm run balance` and `npm run balance:cure` keep measuring the same tables.
   */
  live?: boolean;
}

/** Government responses, chosen by regional alert level. */
export interface GovernmentResponse {
  stage: number;
  label: string;
  /** Multiplier on air and sea seeding into this region. */
  travel: number;
}

// The alert curve already suppresses contact and seeding; the stages name that
// response and add a single extra effect, on travel, where the alert term is
// weakest. They are deliberately not a second penalty on contagion, which would
// double-count the same vigilance and starve late, slow outbreaks.
const RESPONSE_STAGES: Array<[number, string, number]> = [
  [75, "Emergency powers", 0.85],
  [55, "Lockdowns", 0.92],
  [40, "Schools closed", 0.96],
  [20, "Public warnings", 1],
  [0, "No response", 1],
];

export function governmentResponse(alert: number): GovernmentResponse {
  for (let i = 0; i < RESPONSE_STAGES.length; i++) {
    const [min, label, travel] = RESPONSE_STAGES[i];
    if (alert >= min) return { stage: RESPONSE_STAGES.length - 1 - i, label, travel };
  }
  return { stage: 0, label: "No response", travel: 1 };
}

export interface Totals {
  infected: number;
  dead: number;
  immune: number;
  ever: number;
  pop: number;
}

/** Milliseconds per simulated day for each speed index. */
export const SPEED_MS = [0, 2000, 950, 450];

const DETECTION_MIN_INFECTIONS = 60_000;

/**
 * How many border closures get a ticker line. Sealing is keyed to a region's own alert, and by the
 * time the average alert reaches 55 every region is over the line, so a normal run seals all 34 of
 * them inside a few days. One line each is 34 lines in a 60-item ticker, which is most of what the
 * player reads; the first few name the wave and the map's sealed-border count carries the rest.
 */
const SEAL_REPORTS = 4;

/**
 * What counts as having won. This line is the whole scoring rule, so it decides which traits are
 * worth buying: a run that loses ends at 94.3-94.4% dead, which means 0.95 sits exactly on the
 * ceiling a strain reaches on reach alone, and the outcome becomes a pure race against the cure —
 * lethality buys almost nothing and a strain that buys its symptoms late (keeping the cure quiet)
 * wins more than one that buys them early. Raising the line puts the ceiling back in play: reaching
 * 96-97% dead takes actual killing power, so lethality earns its DNA and the timing edge shrinks.
 *
 * Measured, and it does not work: the line sits on the ceiling a strain can reach at all. Fungus
 * plateaus at 94.9% dead, so 0.955 makes it unwinnable (3% on normal, 0% by 0.96); at 0.96 normal
 * collapses to 21/40/0 and brutal to 69/84/67, and 0.97-0.98 is a wasteland. The gap does not improve
 * on the way down either (+7.5 normal bacteria at 0.95 becomes +20 brutal bacteria at 0.96): what is
 * left below the ceiling is a race against the cure, and that race is won by buying late. So 0.95
 * stays and the win line is not the lever for the profile gap.
 *
 * `npm run balance:walkover -- --fixes=win955,win96` reproduces the ladder.
 */
export const WIN = { deadShare: 0.95 };

/**
 * What the world's research programme reads: a base rate plus how much a visible symptom buys. Two
 * variants were measured in `npm run balance:walkover` and are not here. A dead-share term (funding
 * follows body bags) took brutal down 10-13 pt without touching the walkover it was aimed at. A
 * severity cap (research saturating at 50) turned normal into a 100% win and pushed brutal's
 * bacteria and virus to 100%, because a slower cure helps every pathogen. Both are one-way liability
 * removals for severity, and severity is a one-way liability already: it speeds the cure and, under
 * the 20M detection floor, buys no stealth at all.
 */
// Two shapes were built and measured against the profile gap, and neither ships.
//
// The hump: funding rises with severity but the strain gets harder to study as it gets worse, so the
// funding curve is a parabola peaking at the fully built tree's severity (0.85), calibrated so its
// value there equals the linear rule and its slope there is zero. Those two requirements determine it
// uniquely — funding 0.0164, peak 1.7 — and it is far too strong: with the value pinned at 0.85 the
// parabola sits 36% above the line at severity 0.5, where every pathogen spends most of its run, so
// the cure arrives early everywhere. 100 seeds of westafrica: fungus 0% on normal and 4% on brutal,
// bacteria 9% normal, virus 38%. The slope flip cannot be bought for less, which is the finding: the
// cure rate is the master dial for all three pathogens and it has no room left.
//
// The dead-share term and the severity cap were measured the same way and failed the same way (see
// the note above). What severity needs is not a different cure rate but a different price per trait —
// which is what the redesigned tree buys, by charging lethality against severity instead of leaving
// the exchange rate to one global coefficient.
//
// `severity` is 0: the clock is entirely the difficulty's job (`cure.speed` and `cureResist`). At
// 0.0082 a point of severity was worth so much research that it outbid the lethality it was packaged
// with in every node; even at 0.002 it was ~65% of the cure rate, which is what made buying the same
// tree late worth 4-12 points. Zeroed, every trait earns its keep by 19-54 points with Total Organ
// Failure neutral, and on the flat stock three of the six profile cells landed inside ±3 (normal bacteria
// +0.8, normal fungus +1.5, brutal virus +3.0, 400 runs a cell over both origins); under the priority
// cure all six are inside 2.0 (`MEASURED` in `scripts/lib/table.mjs`).
//
// It does not close the gap completely, and the reason is instructive: with the clock fixed, timing
// stops paying through the cure but starts paying through REACH, and the columns that need the most
// pressure are exactly the ones where a late buy now loses. The reach fix that follows is measured
// and shipped (`PATHOGENS.virus.transmissionCostMul` 1 → 0.9, see `evolution.ts`): cheaper reach
// takes normal virus from -11.0 to -5.8 with the level held on the table. What is left is 200 seeds
// per origin (400 runs a cell), precise / human-limited:
//
//   flat stock   normal   bacteria 60.3 / 61.0  virus 60.8 / 55.0  fungus 49.8 / 51.3  (+0.8 / -5.8 / +1.5)
//                brutal   bacteria 94.0 / 97.5  virus 89.8 / 92.8  fungus 96.8 / 90.0  (+3.5 / +3.0 / -6.8)
//
// Those rows are this round's record under the flat stock (`--cure=global`, `RESEARCH.base` 0.0006), and
// they are why the tree was rebuilt; the shipped pool is `MEASURED` in `scripts/lib/table.mjs`, which is
// where every gap is read now — all six cells inside 2.0 points of `TABLE`, because the brake was
// re-derived to land there. Do not restate that shipped table here: this comment kept two stale copies.
//
// Under the flat stock the worst cell was brutal fungus (-6.8), and that is where reach was measured and
// rejected as the lever (see `PATHOGENS.fungus`): fill is all fungus has to win with, so a late buyer is
// behind on the only axis it owns.
//
// Why severity stays at 0 rather than going back to 0.002, which held the worst cell at -5.5: that
// comparison only holds at a matched clock, and at a matched clock 0.002 kept ONE cell inside ±3
// (worst +7.5, according to its own six-column calibration). At 0, every shipped cell is within 2.0
// points of its table (`MEASURED`), which the flat-stock round could not reach on the same cure rate. The weighing also showed how much leverage the term carries: 0.001 at the
// shipped columns doubles the research rate and takes every cell to 0-3%, and 0.002 at halved speeds
// still leaves virus at 3% (both measured on 100 seeds of westafrica). A coefficient with that much
// grip cannot be a middle setting — it decides the six columns itself, which is what made it the
// tree's problem in the first place.
//
// The shipped base is 0.0015, not 0.0006, because the cure no longer reads the global capacity stock: it
// reads each region's own outbreak (`priorityFactor`), whose 0.4 floor is a clock 2.5× slower until the
// world notices. 0.0015 is that floor's exact compensation, and the ladder around it is in
// `PRIORITY_CURE`: ±20% is a 40-50 point error, so 0.0006 (the flat stock's rate) is the other rule's
// calibration rather than a slower version of this one.
export const RESEARCH = { base: 0.0015, severity: 0 };

/**
 * Who counts as a source of new infections. The dead used to leave the pool the moment they died, so
 * a strain that killed its hosts faster stopped spreading sooner: buying lethality won and lost the
 * same outbreak at once, and the last traits of the tree could not pay for their own severity (a
 * 40-lethality Total Organ Failure version won 49% where the 30 version won 62%). `deadSource` puts
 * every host the strain has ever touched back in the pool as reach, so killing is not self-defeating
 * and lethality is a clean benefit against severity's cost.
 *
 * It was built and measured, and it does exactly what it promises — and it overshoots. With the rule
 * on (and the six difficulty columns re-trimmed to the old table: normal bacteria 60/59/48% precise,
 * brutal 93/89/97%), the profile gap does not close, it flips: on normal the bot that buys late goes
 * from +15…+25 points ahead to 25-34 points BEHIND (200 seeds, both origins, p<0.001), and on brutal
 * it is still +4.5/+7.3. The economy has no neutral setting: with the shipped rule a marginal trait
 * costs more than it earns, with this one it earns more than it costs, and the difficulty constants
 * only move the level, not the sign. Every cell within 3 points of the old table is achievable; a gap
 * within 3 points is not — so the rule stays off (0) and the gap is a known property of the tree, not
 * a defect the constants can fix. Its numbers are in `npm run balance:walkover`.
 */
export const TRANSMISSION = { deadSource: 0 };

// Long-run consequence: air and sea seeding decay with the global death toll and
// never recover. A world with its population gone cannot keep its airports open.
const TRAVEL_DECAY = 1.5;
const TRAVEL_FLOOR = 0.18;


/** Share of normal air/sea seeding still available at a given global dead share. */
export function travelFactor(deadShare: number): number {
  if (!Number.isFinite(deadShare) || deadShare <= 0) return 1;
  return Math.max(TRAVEL_FLOOR, 1 - deadShare * TRAVEL_DECAY);
}

// Care: the cure reaches patients through a health system, and a country that has buried most of its
// people cannot run the same rollout. A region loses `CARE.decay` of its treatment strength at total
// collapse, and the loss grows with its own dead share, so it is felt only where the outbreak is
// already decided.
//
// This is the shipped answer to the balance problem the other two sweeps could not solve. Reach
// (`npm run balance:spread`) and innate lethality (`npm run balance:lethality`) both move "fill and
// kill sooner", the axis brutal already rewards, and both hand fungus a significant lead on brutal
// before normal reaches half. Treatment is the other side of that wire, and its late end is exactly
// where normal's losses sit: a lost normal run ends at 94.3–94.8% dead, so what keeps it short of the
// win line is a cure that is still saving people in a world with almost nobody left to save.
//
// Pooled over 200 seeds on westafrica and 200 on usa (400 runs per cell), both execution
// profiles, with the 2000-day window of scripts/lib/balance.mjs:
//
//   decay  profile        normal bacteria / virus / fungus    brutal bacteria / virus / fungus
//   0      precise        49.8% / 55.0% / 31.8%               90.5% / 85.5% / 94.5%
//   0.075  precise        58.8% / 59.8% / 47.5%               93.3% / 87.3% / 95.8%
//   0      human-limited  54.8% / 49.8% / 30.0%               95.5% / 90.3% / 86.3%
//   0.075  human-limited  60.0% / 53.8% / 48.3%               96.5% / 91.0% / 88.3%
//
// That is `npm run balance:care -- --seeds=200 --difficulty=normal,brutal --origin=westafrica`, run a
// second time for usa and pooled; the sweep's header carries the same rows.
//
// 0.075 is the value. Fungus gains 15.7 pt on normal under the precise profile and 18.3 under the
// human-limited one, and brutal's fungus moves without becoming the walkover the flat stock produced
// there: 95.8 against bacteria's 93.3 is inside two points of level, and 88.3 against 96.5 is eight
// behind. A 0.10 fade lifts normal further, 58.8 → 61.5 and 60.0 → 61.5, and takes brutal's fungus
// from 88.3 to 89.3 with it, so it is out. The fade is deliberately shallow: the realistic version, care scaled by the
// surviving population, was measured too and turns normal into a 100% win for every pathogen,
// because normal's whole margin is the last half point of dead share and that is decided at the wire
// for all three. Fungus gains the most because it reaches the wire latest with the most infected
// still alive in it.
//
// The human-limited row is the difficulty verdict: a person who looks at the panel once a day, buys
// once per sitting and misses one sitting in four still lifts fungus 30.0% → 48.3% on normal, with
// the same small brutal move (86.3% → 88.3%). It also showed what the precise row hides — normal
// was a walkover for bacteria under human play (96.8% on the flat stock), before as well as after this
// rule. That is fixed on the cure side, not here: `normal.cureResist = { bacteria: 1.32 }` in
// `evolution.ts` takes it to 60.0% human-limited (58.8% precise) gene-free over the two origins, 72.8%
// on `MEASURED`'s gene loadout, and touches nothing else. See `npm run balance:walkover` for every
// lever that was tried first and why each one traded bacteria for fungus.
//
// A time-based version of the same idea was measured and does nothing: a run stuck at 94.4% dead has
// no infected left to kill, only recovered people it cannot touch, so giving it more days buys no
// deaths. That is why the fade works earlier in the run, on how many recover at all, and why no
// fatigue rule ships.
//
// The harness that chose this number was itself truncated at day 700, which cut the day count of
// every slow run (normal fungus ran 520 "days" instead of 613) without changing its outcome. It now
// runs to 2000 days and reports any run that reaches it, and both origins were re-measured with the
// longer window: the rows above are unchanged and no run times out.
//
// One rule, every pathogen, every difficulty: `collapse.rescue` remains the only per-difficulty
// statement about what a failing world can do at all. Reproduce this table with
// `npm run balance:care -- --seeds=200 --difficulty=normal,brutal --origin=westafrica` (and usa).
export const CARE = { decay: 0.075 };

/**
 * What a visible, destructive pathogen pays in DNA: `1 + min(cap, severity / scale)` on every bubble.
 * It is the other side of the severity ledger — severity speeds the world's research and suppresses
 * contact, and this is what it buys back. Plague's own answer is much stronger than the shipped cap
 * (+50% at severity 120): there a severe strain yields 2-5 points per newly infected country against
 * 1 for a silent one.
 *
 * It was measured as the cheap fix for the profile gap (`npm run balance:walkover -- --fixes=dna84`,
 * the x2.4 arm; the x4 and x6 arms were dropped from the sweep once both crushed bacteria) and rejected. It pays every pathogen at once, and more DNA means more traits sooner,
 * which buys back the severity that speeds the cure: at ×2.4 (100 seeds, westafrica) virus on normal
 * goes 55% → 85% while bacteria goes 62% → 47%; at ×4 fungus hits 100% and bacteria 19%; at ×6
 * bacteria 1%. The gap barely moves (bacteria +23 → +9): it is not a funding problem.
 */
export const DNA_BONUS = { cap: 0.5, scale: 240 };

/** Share of a region's treatment strength still standing at a given local dead share. */
export function survivingCare(deadShare: number): number {
  if (!Number.isFinite(deadShare) || deadShare <= 0) return 1;
  return Math.max(0, 1 - deadShare * CARE.decay);
}

// Fear feedback: visible illness keeps people home and rich countries can afford
// to lock down hardest, so severity suppresses your own contact rate.
//
// Two shapes of this rule were measured in `npm run balance:walkover` and rejected, both aimed at the
// profile gap (the bot that buys a trait at a time beats the bot that buys the moment DNA lands, in
// all six cells). Scaling the reaction by how visible the outbreak is (full strength from 2% ever
// infected) only narrows that gap from +23 to +15 pt and lifts bacteria on normal from 63.5% to 76%.
// Saturating the severity it reads at 40 makes normal a 99% walkover. The tax is not the problem:
// removing it buys speed for everything, and the pathogen spread normal depends on goes with it.
const FEAR_MAX = 0.25;
const FEAR_BASE = 0.08;
const FEAR_WEALTH = 0.22;
/** The caution the world shows on its own, on the 0-100 scale `fearFactor` reads (see the call site). */
const FEAR_REFERENCE = 40;

function fearFactor(severity: number, wealth: number): number {
  return 1 - Math.min(FEAR_MAX, (severity / 100) * (FEAR_BASE + wealth * FEAR_WEALTH));
}

/** Contact suppression as a whole percentage, for the UI readouts. */
export function fearPenalty(severity: number, wealth: number): number {
  return Math.round((1 - fearFactor(severity, wealth)) * 100);
}

/** Population-weighted contact suppression across the whole world. */
export function globalFearPenalty(severity: number): number {
  let weighted = 0;
  for (const def of REGIONS) weighted += def.wealth * def.pop;
  return fearPenalty(severity, weighted / TOTAL_POP);
}

/** 0-1 progress toward detection; mirrors the trigger rather than approximating it. */
export function detectionRisk(ever: number, severity: number, detectionMul: number): number {
  const severityPath =
    Math.min(1, severity / (10 * detectionMul)) * Math.min(1, ever / DETECTION_MIN_INFECTIONS);
  const spreadPath = Math.min(1, ever / 20e6);
  return Math.max(severityPath, spreadPath);
}

export function rand(st: GameState): number {
  st.rng = (st.rng + 0x6d2b79f5) | 0;
  let t = st.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function everInfected(rs: RegionState): number {
  return rs.infected + rs.dead + rs.immune;
}

export function totals(st: GameState): Totals {
  let infected = 0;
  let dead = 0;
  let immune = 0;
  for (const def of REGIONS) {
    const r = st.regions[def.id];
    infected += r.infected;
    dead += r.dead;
    immune += r.immune;
  }
  return { infected, dead, immune, ever: infected + dead + immune, pop: TOTAL_POP };
}

function addNews(
  st: GameState,
  text: string,
  kind: NewsKind,
  milestone: boolean,
  topic?: NewsTopic,
) {
  st.news.unshift({ id: ++st.seq, day: st.day, text, kind, milestone, topic });
  if (st.news.length > 60) st.news.length = 60;
}

/** Ticker copy: atmosphere, region-by-region first cases, border closures. */
function pushNews(st: GameState, text: string, kind: NewsKind, topic?: NewsTopic) {
  addNews(st, text, kind, false, topic);
}

/**
 * Ticker plus the screen-reader announcement. The judgement lives here, where the
 * event is created and its meaning is known, so the UI never has to match English
 * prose to decide whether something matters.
 */
function pushMilestone(st: GameState, text: string, kind: NewsKind, topic?: NewsTopic) {
  addNews(st, text, kind, true, topic);
}

/**
 * The claim the world is arguing about. It is a milestone, not atmosphere: the desk cuts in with it,
 * and the archive line pushed just before it is the fact-check the ticker prints in this scenario, so
 * the run argues with itself on one screen. Fixed copy, no randomness — a fake-news run is still a
 * function of its seed and day count.
 */
/** Product of the active operations' power for `id`; 1 when none is running. */
function opPower(st: GameState, id: string): number {
  return st.opEffects.reduce((p, e) => (e.id === id && st.day < e.until ? p * e.power : p), 1);
}

/**
 * Run one operation, if it is affordable and off cool-down. Returns why it could not run, or null.
 * It writes only what the cure programme already reads, so the effect needs no new rule in `stepDay`.
 */
/**
 * When the clock stops buying reach and starts buying the ladder that kills: the share of humanity the
 * strain has ever touched. Below it the wave still has somewhere to go, so transmission and the active
 * reach a fungus or a virus owns are worth more than a symptom; above it the map is mostly exposed and
 * the only thing that ends a cure run before the programme does is how many it buries.
 */
const AUTO_REACH_SHARE = 0.15;

/**
 * The order the clock builds in. It is a plan, not a price list: cheapest-first bought every tier-one
 * symptom on the tree (all severity, no lethality) and then ran out of DNA at 0% dead, so an unfunded
 * world cured 100% of a fungus outbreak on day 1418 — the stalemate this sweep reported as a win.
 *
 * Reach comes first because a strain that cannot leave its origin never needs burying, and the entries
 * a pathogen cannot take (the fungus's spores, the virus's cultures) are skipped by `canBuy`. Once
 * `AUTO_REACH_SHARE` of the world is exposed the plan climbs the lethal ladder instead — coughing into
 * pneumonia, fever into inflammation, anaemia into haemophilia, then the shock and organ failure they
 * unlock — and buys the cheap filler symptoms only when the ladder is bought out.
 */
const AUTO_REACH = [
  "t_air1",
  "a_fungal_spores",
  "c_bank1",
  "t_water1",
  "t_rodent",
  "t_insect",
  "t_livestock",
  "t_air2",
  "t_water2",
  "a_cold1",
  "a_heat1",
  "t_air3",
  "t_water3",
  "t_bird",
  "t_soil",
  "t_bioaerosol",
  "c_bank2",
  "c_bank3",
  "a_drug1",
];

const AUTO_LETHAL = [
  "s_coughing",
  "s_pneumonia",
  "s_fever",
  "s_inflammation",
  "s_anaemia",
  "s_haemophilia",
  "s_shock",
  "s_fibrosis",
  "s_organfailure",
  "s_insomnia",
  "s_seizures",
  "s_insanity",
  "s_prion",
  "s_cytokine_storm",
  "s_systemic_necrosis",
  "s_nausea",
  "s_vomiting",
  "s_diarrhoea",
  "s_sweating",
  "s_lesions",
  "s_rash",
  "a_biofilm",
  "a_drug2",
  "a_drug3",
  "a_hard1",
  "a_hard2",
  "a_env",
];

/**
 * The pathogen in a cure run is played by the clock. It buys what it can afford in the order a real
 * wave needs it, instead of merely the cheapest trait on the tree, and it funds the fungus's spore
 * bursts itself — a charge the bot never pulled is a reach the disease paid for and never used. The
 * order is fixed (no randomness, no reading the player), which keeps a cure run a function of its seed.
 */
function autoEvolve(st: GameState) {
  // The fungus's reach is an active charge, and the clock fires it: without this the AI left the last
  // clean regions alone for two thousand days — the stalemate the cure sweep used to report.
  if (st.pathogen === "fungus" && st.spores > 0 && st.day >= st.sporeReadyDay) fireSpore(st);

  let ever = 0;
  for (const def of REGIONS) {
    const r = st.regions[def.id];
    ever += r.infected + r.dead + r.immune;
  }
  const plan = ever / TOTAL_POP >= AUTO_REACH_SHARE ? AUTO_LETHAL : AUTO_REACH;
  for (let buys = 0; buys < 3; buys++) {
    // The clock buys the next step of the plan and nothing else: when that step is out of reach it
    // saves DNA for it instead of spending what it has on a filler symptom. A run that bought the
    // cheap tier-one symptoms first reached the end of the tree's DNA at 0% lethality, which is a
    // harmless outbreak nobody has to answer.
    let best: EvolutionNode | null = null;
    let cost = 0;
    for (const id of plan) {
      const node = NODE_BY_ID[id];
      if (!node || st.purchased[id]) continue;
      if ((node.requires ?? []).some((p) => !st.purchased[p])) continue;
      // A fork this run has closed is not a step it is saving for; the next entry is.
      if (blockedBy(node, st.purchased).length) continue;
      best = node;
      cost = nodeCost(node, st.pathogen, st.purchased, st.taxScope);
      break;
    }
    if (!best) {
      // The plan is bought out: the cheapest trait left keeps the clock from idling for the rest.
      // A `manual` trait is the player's move (the vaccine branch), never the clock's: the cure
      // sweep — and the gate with it — must keep measuring the disease, not the sabotage of it.
      for (const node of NODES) {
        if (node.manual) continue;
        if (canBuy(st, node) && (!best || node.cost < best.cost)) best = node;
      }
      if (!best || !buyNode(st, best.id)) return;
      continue;
    }
    if (st.dna < cost) return;
    if (!buyNode(st, best.id)) return;
  }
}

/**
 * Spend the world's money on one of its three levers. Returns why it could not run, or null.
 * Parallel to `runOperation`: the same shape, the other chair.
 */
export function runCure(st: GameState, id: CureActionId, regionId?: string | null): string | null {
  if (st.phase !== "playing") return "The run is over";
  if (st.mode !== "cure") return "This run is not played from the world's chair";
  const blocked = cureBlocked(st, id, regionId);
  if (blocked) return blocked;
  const def = CURE_ACTIONS[id];
  st.budget -= def.cost;
  // The response remembers what it paid for: the passive clock (`CURE_WORLD.passiveShare`) reads this
  // rather than the lab count, because a dose or a closed border is also money the world committed.
  st.responseSpent += def.cost;
  def.run(st, regionId ?? null);
  pushMilestone(st, `Response: ${def.name.toLowerCase()}.`, "good", "cure");
  return null;
}

/**
 * One successful operation, booked against the body it was aimed at: the body is compromised for a
 * few days (that is derived from the date, not stored) and its alert goes up by a quarter. Enough of
 * them and it hardens — which is announced once, because the price it changes is the kind of thing a
 * player should hear from the desk rather than discover on a button.
 *
 * The message is copied from `INSTITUTIONS`, so the rail and the ticker cannot disagree about which
 * body just closed its doors.
 */
function hitInstitution(st: GameState, id: InstitutionId) {
  st.institutions[id].hitDay = st.day;
  raiseInstitutionAlert(st, id, INSTITUTION.alertStep);
}

/**
 * What any blow to an institution costs it in distrust, whether it was an operation or a shipment: the
 * alert goes up, the stance is re-derived, and the one-time hardening bulletin is pushed the first
 * time the dial crosses the line. Shared by the operations and by batch contamination so the two
 * cannot grow different rules about what makes a body close its doors.
 */
function raiseInstitutionAlert(st: GameState, id: InstitutionId, amount: number) {
  const inst = st.institutions[id];
  inst.alert = Math.min(100, inst.alert + amount);
  inst.stance = institutionStance(st, id);
  if (inst.stance === "hardened" && !inst.warned) {
    inst.warned = true;
    pushMilestone(st, INSTITUTIONS[id].hardened, "warn", INSTITUTIONS[id].topic);
  }
}

/**
 * A quiet day is a day an institution trusts the outbreak a little more: the alert comes down, never
 * on the day of the hit itself, and the cached stance is refreshed so the rail reads today's dial
 * rather than the one it was drawn at. Nothing else in `stepDay` depends on this.
 */
function settleInstitutions(st: GameState) {
  for (const id of INSTITUTION_ORDER) {
    const inst = st.institutions[id];
    if (inst.hitDay === null || st.day > inst.hitDay) {
      inst.alert = Math.max(0, inst.alert - INSTITUTION.decayPerDay);
    }
    inst.stance = institutionStance(st, id);
  }
}

export { INSTITUTION, INSTITUTIONS, INSTITUTION_ORDER, institutionStance };

export function runOperation(st: GameState, id: OperId, regionId?: string | null): string | null {
  if (st.phase !== "playing") return "The run is over";
  if (st.mode !== "pathogen") return "This run is played from the world's chair";
  const blocked = operationBlocked(st, id, regionId);
  if (blocked) return blocked;
  const def = OPERATIONS[id];
  st.credits -= opCost(st, id);
  st.ops[id] = st.day;
  st.opUses[id] = (st.opUses[id] ?? 0) + 1;
  // Every operation leaves a trace the inspectors eventually read: the world watches harder, which
  // is the only thing here that makes the cure move faster. Bots never buy one, so the calibrated
  // arms never see this.
  st.attention = Math.min(1, st.attention + 0.15);
  def.run(st, regionId ?? null);
  if (def.target) hitInstitution(st, def.target);
  if (id === "variant") {
    // The new wave is the headline, not the purchase: the desk reports the variant, not the button.
    pushMilestone(
      st,
      `A variant emerges: ${st.variant.name} ignores part of the immunity the world has built.`,
      "bad",
    );
    pushArchive(st, "variant");
  } else {
    pushMilestone(st, `Operation: ${def.name.toLowerCase()}.`, "good");
  }
  return null;
}

/**
 * The +25% a clean console buys, applied as the extra slice of the effect the operation just dealt. It
 * is read back off the operation's own numbers rather than a second table, so a repriced operation
 * cannot leave its clean bonus behind. Only the three orders aimed at a body open the console; the
 * wave and the rollout stay direct.
 */
function reinforceOperation(st: GameState, id: OperId) {
  if (id === "hack") {
    st.cure = Math.max(0, st.cure - 10 * INFILTRATION.bonus);
  } else if (id === "bribe") {
    st.researchCapacity = Math.max(0, st.researchCapacity - 18 * INFILTRATION.bonus);
  } else if (id === "trial") {
    // 0.55 becomes 0.4375: the programme keeps a quarter less of what it would have kept.
    st.opEffects = st.opEffects.map((effect) =>
      effect.id === "trial"
        ? { ...effect, power: Math.max(0, 1 - (1 - effect.power) * (1 + INFILTRATION.bonus)) }
        : effect,
    );
  }
}

/**
 * An operation run through the COVERT OPS console. Everything the direct order does still happens
 * (`runOperation`), so a bypassed console is exactly the old operation plus its trace; a clean one adds
 * the bonus and gives the body back part of the alert the blow already cost it.
 *
 * Both outcomes are evidence: the dossier reads `st.infiltrations`, so the run keeps a record of what
 * was clean and what was caught. A console that cannot run the order (blocked, wrong chair, over) says
 * `ran: false` and writes nothing.
 */
export function runInfiltration(
  st: GameState,
  id: OperId,
  regionId: string | null,
  challenge: InfiltrationChallenge,
  answer: readonly string[],
): { ran: boolean; clean: boolean } {
  const target = OPERATIONS[id].target ?? null;
  if (!target) return { ran: false, clean: false };
  if (st.phase !== "playing" || st.mode !== "pathogen") return { ran: false, clean: false };
  if (operationBlocked(st, id, regionId)) return { ran: false, clean: false };
  const clean = resolveInfiltration(challenge, answer);
  if (runOperation(st, id, regionId) !== null) return { ran: false, clean: false };
  if (clean) {
    reinforceOperation(st, id);
    const inst = st.institutions[target];
    inst.alert = Math.max(0, inst.alert - INFILTRATION.suppressAlert);
    inst.stance = institutionStance(st, target);
    pushNews(st, "UNDETECTED BREACH // ALERT SUPPRESSED", "good");
  } else {
    raiseInstitutionAlert(st, target, INFILTRATION.traceAlert);
    pushNews(st, `TRACE DETECTED // ESCALATION +${INFILTRATION.traceAlert}`, "warn");
  }
  st.infiltrations.push({
    day: st.day,
    op: id,
    institution: target,
    verdict: clean ? "clean" : "sloppy",
  });
  return { ran: true, clean };
}

function pushRumour(st: GameState, text: string) {
  if (st.scenario !== "fakenews") return;
  pushMilestone(st, text, "warn");
}

/** Real outbreak history, surfaced once per milestone. */
function pushArchive(st: GameState, key: ArchiveKey) {
  if (!flag(st, `archive_${key}`)) return;
  pushNews(st, ARCHIVE[key], "archive");
}

/**
 * Field samples: the map's optional harvest. They are DNA that is already on the ground, so they never
 * touch spread, deaths or the cure — only a player who clicks gains from them, and only in a live run.
 */
export const FIELD_SAMPLE = {
  /** Simulated days a sample survives before it spoils. */
  life: 5,
  /** How many can be on the map at once. */
  max: 2,
  minDna: 2,
  maxDna: 4,
  /** Per-day chance, per growing region, that a sample appears while there is room. */
  chance: 0.34,
  /** A country has to be this badly hit before a field team would land in it. */
  minInfected: 250,
};

/** A forced vector corridor: what it costs, how long the same border resists another, and its reach. */
export const BREACH = {
  cost: 4,
  /** Days before the same region can be breached again. */
  cooldown: 10,
  /** Cases per head of the target's population the corridor seeds. */
  pulse: 0.00002,
};

/** The routes a breach needs: one of them is enough to fly or swim the corridor. */
export const VECTOR_TRAITS = ["t_air1", "t_water1", "t_bird"];

/**
 * A stable pseudo-random draw from the run itself, so samples and breaches are a function of seed and
 * day and nothing here reads `Math.random` or the clock.
 */
function sampleRoll(st: GameState, iso: string, salt: number): number {
  let h = (st.seed ^ Math.imul(st.day + 1, 0x9e3779b1) ^ salt) >>> 0;
  for (let i = 0; i < iso.length; i++) {
    h = Math.imul(h ^ iso.charCodeAt(i), 16777619) >>> 0;
    h ^= h >>> 13;
  }
  // `>>> 0` after the final mix: the XOR above can leave the sign bit set, which would make a negative
  // fraction that floors DNA below its floor and lets every gate through.
  return (h >>> 0) / 4294967296;
}

/**
 * Yesterday's samples age, then one may be dropped where the wave grew today. Only a live pathogen run
 * reaches the rest of this function: a sweep never grows a sample, which is why its DNA total — and the
 * 222/288 gate — is exactly what it was.
 */
function advanceFieldSamples(st: GameState, growth: Record<string, number>) {
  if (!st.live || st.mode !== "pathogen") return;
  for (const sample of st.fieldSamples) sample.daysLeft -= 1;
  st.fieldSamples = st.fieldSamples.filter((sample) => sample.daysLeft > 0);
  if (st.fieldSamples.length >= FIELD_SAMPLE.max) return;
  const taken = new Set(st.fieldSamples.map((sample) => sample.iso));
  const candidates = REGIONS.filter(
    (def) =>
      (growth[def.id] ?? 0) > 0 &&
      st.regions[def.id].infected >= FIELD_SAMPLE.minInfected &&
      !taken.has(def.id),
  )
    .map((def) => ({ def, gate: sampleRoll(st, def.id, 0), rank: sampleRoll(st, def.id, 1) }))
    .filter((entry) => entry.gate < FIELD_SAMPLE.chance)
    .sort((a, b) => b.rank - a.rank);
  if (!candidates.length) return;
  const region = candidates[0].def;
  const span = FIELD_SAMPLE.maxDna - FIELD_SAMPLE.minDna + 1;
  const dna = FIELD_SAMPLE.minDna + Math.min(span - 1, Math.floor(sampleRoll(st, region.id, 2) * span));
  st.fieldSamples.push({
    id: `${st.day}-${region.id}`,
    iso: region.id,
    dna,
    daysLeft: FIELD_SAMPLE.life,
    day: st.day,
  });
}

/** Harvesting a sample banks its DNA at once and says so on the run's own news wire. */
export function collectFieldSample(st: GameState, id: string): number {
  if (st.phase !== "playing") return 0;
  const sample = st.fieldSamples.find((entry) => entry.id === id);
  if (!sample) return 0;
  st.fieldSamples = st.fieldSamples.filter((entry) => entry.id !== id);
  grant(st, sample.dna);
  const name = REGION_BY_ID[sample.iso]?.name ?? sample.iso;
  pushNews(st, `SAMPLE HARVESTED // +${sample.dna} DNA FROM ${name.toUpperCase()}`, "good");
  return sample.dna;
}

/**
 * The neighbour a corridor would reach: the least prepared one first, then the larger population, so a
 * breach is aimed rather than lucky. Pure, and shared with the dossier so the button names its target.
 */
export function breachTarget(st: GameState, iso: string | null): string | null {
  if (!iso) return null;
  const neighbours = ADJACENCY[iso] ?? [];
  let best: string | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const id of neighbours) {
    const def = REGION_BY_ID[id];
    const r = st.regions[id];
    if (!def || !r) continue;
    const room = def.pop - (r.infected + r.dead + r.immune);
    if (room < 1) continue;
    const score = r.alert * 1e6 - room;
    if (score < bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}

/** Why a region cannot be breached right now, or null when it can. The dossier prints this verbatim. */
export function breachBlocked(st: GameState, iso: string | null): string | null {
  if (st.phase !== "playing") return "RUN IS OVER";
  if (st.mode !== "pathogen") return "WORLD CHAIR ONLY WATCHES";
  if (!iso) return "PICK A COUNTRY FIRST";
  const region = st.regions[iso];
  if (!region) return "PICK A COUNTRY FIRST";
  if (!region.bordersClosed) return "BORDERS STILL OPEN";
  if (!VECTOR_TRAITS.some((id) => st.purchased[id])) return "REQUIRES AIR 1, WATER 1 OR BIRD 1";
  if (!breachTarget(st, iso)) return "NO CORRIDOR OPEN";
  const left = BREACH.cooldown - (st.day - (st.breachDays[iso] ?? -BREACH.cooldown));
  if (left > 0) return `COOLING DOWN // ${left}D`;
  if (st.dna < BREACH.cost) return `NEED ${BREACH.cost - st.dna} MORE DNA`;
  return null;
}

/**
 * Force a vector corridor through a sealed border: four DNA buys a controlled seeding of the neighbour
 * least ready for it, and the same border refuses another for `BREACH.cooldown` days. Returns the reason
 * it could not run, or null. A player's move only — no clock and no sweep calls it.
 */
export function breachContainment(st: GameState, iso: string | null): string | null {
  const blocked = breachBlocked(st, iso);
  if (blocked || !iso) return blocked ?? "PICK A COUNTRY FIRST";
  const target = breachTarget(st, iso);
  const source = REGION_BY_ID[iso];
  const def = target ? REGION_BY_ID[target] : null;
  if (!target || !def || !source) return "NO CORRIDOR OPEN";
  const r = st.regions[target];
  const pulse = Math.max(1, Math.floor(def.pop * BREACH.pulse * (1 + st.stats.air * 0.06)));
  const room = Math.max(0, def.pop - (r.infected + r.dead + r.immune));
  r.infected += Math.min(pulse, room);
  st.dna -= BREACH.cost;
  st.breachDays[iso] = st.day;
  pushMilestone(
    st,
    `VECTOR BREACH // ${source.name.toUpperCase()} CORRIDOR INTO ${def.name.toUpperCase()}`,
    "warn",
  );
  return null;
}

/**
 * How long an award stays on the map, in simulation days.
 *
 * One day was the whole of v1.3: at speed 3 (450 ms a day) a bubble was gone before a thumb could
 * cross the plate, and a phone player lost the timing on nearly every award. Two days at the desk
 * and three on a touch screen (+50%) is the generous end that still lets a run be a function of its
 * seed and day count — the timers are day counts, never the wall clock, so a paused game holds them
 * exactly as it holds everything else.
 */
export const BUBBLE = {
  lifeDays: 2,
  touchLifeDays: 3,
  /** Beyond this the plate is a spreadsheet, not a map. */
  max: 18,
} as const;

function pushBubble(st: GameState, regionId: string, amount: number) {
  st.bubbles.push({ id: ++st.seq, regionId, amount, bornAt: performance.now(), bornDay: st.day });
  if (st.bubbles.length <= BUBBLE.max) return;
  const evicted = st.bubbles.shift();
  // The plate's width is a display limit, not a reason to lose an award: a player's overflow is
  // banked the day the map runs out of room, the same as one that was left to expire. A sweep keeps
  // the plain drop — its arms were calibrated on that purse, and it has no player to hide an award
  // from. (Measured: four 150-day player runs overflowed 19 times, so this is the common case on a
  // wide outbreak rather than a corner.)
  if (evicted && st.live) grant(st, evicted.amount);
}

function grant(st: GameState, amount: number) {
  st.dna += amount;
  st.dnaEarned += amount;
}

/**
 * Infection awards become bubbles, not instant DNA: the player collects them by
 * clicking, and anything ignored is collected when its days run out, so a
 * player who never clicks and a bot that never clicks end up in the same place.
 */
function award(st: GameState, amount: number, regionId: string) {
  const stats = st.stats;
  // Severity pays, as it does in Plague: a visible, destructive pathogen is
  // studied harder and yields more DNA. Capped so it never dwarfs the base rate.
  const severityBonus = 1 + Math.min(DNA_BONUS.cap, stats.severity / DNA_BONUS.scale);
  const gain = Math.max(
    1,
    Math.round(amount * PATHOGENS[st.pathogen].dnaMul * severityBonus * (1 + stats.dna)),
  );
  pushBubble(st, regionId, gain);
}

/** Clicking a bubble banks it immediately. */
export function popBubble(st: GameState, id: number): number {
  if (st.phase !== "playing") return 0;
  const bubble = st.bubbles.find((b) => b.id === id);
  if (!bubble) return 0;
  st.bubbles = st.bubbles.filter((b) => b.id !== id);
  grant(st, bubble.amount);
  return bubble.amount;
}

/**
 * How long this run holds an award. The player's clock is the generous one; a sweep's is the one the
 * gate was measured at, because a day of later DNA is a day of later purchases and the calibrated
 * arms buy on the purse they have. Same split as field samples — a map interaction only a live run
 * gets — so widening the window for a thumb cannot move 222/288.
 */
function bubbleLife(st: GameState): number {
  return st.live ? Math.max(1, st.bubbleLife ?? BUBBLE.lifeDays) : 1;
}

/** Bubbles left alone are banked when their days run out: a run that never clicks
 *  loses nothing but the timing, and one that clicks gains only that. */
function collectDueBubbles(st: GameState) {
  const life = bubbleLife(st);
  const due = st.bubbles.filter((b) => st.day - b.bornDay >= life);
  if (!due.length) return false;
  st.bubbles = st.bubbles.filter((b) => st.day - b.bornDay < life);
  for (const b of due) grant(st, b.amount);
  return true;
}

function climateFactor(def: RegionDef, st: GameState): number {
  const stats = st.stats;
  const fx = st.scenarioFx;
  if (def.climate === "cold") {
    return Math.max(0.15, 0.7 + (stats.cold + fx.cold) * 0.2 + stats.env * 0.05);
  }
  if (def.climate === "hot") {
    return Math.max(0.15, 0.68 + (stats.heat + fx.heat) * 0.21 + stats.env * 0.05);
  }
  return 1 + stats.env * 0.05;
}

function recalcStats(st: GameState) {
  st.stats = withGenes(deriveStats(st.purchased, st.pathogen), st.geneFx);
  // Genetic synergies: a pair only counts when both halves were grown in the lab's own culture, so
  // a genome bought outright — the clock's, and every sweep's — keeps the calibrated numbers.
  for (const pair of activeSynergies(st.purchased, st.incubated, st.mode)) {
    st.stats.infectivity += pair.infectivity ?? 0;
    st.stats.severity += pair.severity ?? 0;
    st.stats.lethality += pair.lethality ?? 0;
    st.stats.air += pair.air ?? 0;
    st.stats.water += pair.water ?? 0;
    st.stats.vaccine += pair.vaccine ?? 0;
    st.stats.research += pair.research ?? 0;
  }
}

/**
 * Traits the genome already owns plus the dishes currently growing on the bench: a one-way fork
 * committed in an incubator must block its sibling immediately, or a multi-dish bench or a drift
 * can land both halves of an exclusive fork.
 */
function committedNodes(st: GameState): Record<string, true> {
  const cells = st.cultures ?? [];
  if (!cells.length) return st.purchased;
  const committed: Record<string, true> = { ...st.purchased };
  for (const culture of cells) committed[culture.nodeId] = true;
  return committed;
}

/**
 * The symptoms a spontaneous mutation may hand over, whether it comes from the virus's own clock or
 * from the drift's peak: unpurchased, reachable and on the right side of every fork. One definition so
 * the two mutation paths cannot drift apart.
 */
function mutationPool(st: GameState): EvolutionNode[] {
  // A trait the bench is already growing is not a free mutation's to take: the player paid for that
  // dish, and handing it over as drift would leave the reservation growing a second copy.
  const growing = new Set((st.cultures ?? []).map((culture) => culture.nodeId));
  const committed = committedNodes(st);
  return NODES.filter(
    (n) =>
      n.category === "symptom" &&
      !st.purchased[n.id] &&
      !growing.has(n.id) &&
      blockedBy(n, committed).length === 0 &&
      (n.requires ?? []).every((id) => st.purchased[id]),
  );
}

export function startGame(cfg: StartConfig): GameState {
  const regions: Record<string, RegionState> = {};
  for (const def of REGIONS) {
    regions[def.id] = {
      // The social meters start at their calm values. They are a shadow layer (see `ecosystem.ts`):
      // nothing in this tick reads them yet, so a run plays exactly as it did before they existed.
      ...SOCIAL_DEFAULTS,
      infected: 0,
      dead: 0,
      immune: 0,
      dnaTiers: 0,
      alert: 0,
      bordersClosed: false,
      // The three mechanics start quiet: no line around the closure, no riot, no hidden cases.
      smugglingActive: false,
      riotActive: false,
      riotDays: 0,
      dormantReservoir: 0,
      reservoirDay: 0,
      screening: 0,
    };
  }

  // A region the game does not have is a broken link, not a different game. This used to fall back
  // to REGIONS[0] (usa), which is why every `--origin=eastasia` row in this project's notes was
  // really `usa`. One throw here covers the app, the fixture links and every sweep.
  const origin = REGION_BY_ID[cfg.origin];
  if (!origin) throw new Error(`Unknown origin "${cfg.origin}"`);
  regions[origin.id].infected = 25;

  const difficulty = DIFFICULTIES[cfg.difficulty] ?? DIFFICULTIES.normal;
  const genes = (cfg.genes ?? [])
    .filter((id): id is GeneId => Boolean(GENES[id as GeneId]))
    .slice(0, GENE_SLOTS) as GeneId[];
  const geneFx = geneEffects(genes);
  const scenario = (cfg.scenario && SCENARIOS[cfg.scenario as ScenarioId]
    ? cfg.scenario
    : "standard") as ScenarioId;
  const manifesto = scenario === "fakenews" ? cfg.manifesto : undefined;
  const scenarioRule = scenarioFx(scenario, manifesto);
  const startingDna = 10 + geneFx.startDna;
  const mode = (cfg.mode as GameMode) ?? "pathogen";
  // Only zero is a degenerate start for the generator; forcing odd would make
  // seed 42 and seed 43 the same outbreak.
  const seed = (cfg.seed ?? Math.floor(Math.random() * 2 ** 31)) || 1;

  const st: GameState = {
    phase: "playing",
    mode,
    // Enough to act twice on day one: the world starts with an emergency fund, not a budget.
    budget: 8,
    labs: 0,
    responseSpent: 0,
    diseaseName: cfg.diseaseName.trim() || "Novel Pathogen",
    pathogen: cfg.pathogen,
    difficulty: difficulty.id,
    origin: origin.id,
    seed,
    genes,
    geneFx,
    scenario,
    manifesto,
    scenarioFx: scenarioRule,
    day: 0,
    dna: startingDna,
    dnaEarned: startingDna,
    purchased: {},
    taxScope: cfg.taxScope ?? "global",
    cureMode: cfg.cureMode ?? "priority",
    stats: withGenes(deriveStats({}, cfg.pathogen), geneFx),
    regions,
    rng: seed,
    nextDnaAt: 60,
    detectedDay: null,
    cure: 0,
    credits: 0,
    ops: {},
    opUses: {},
    attention: 0,
    opEffects: [],
    institutions: freshInstitutions(),
    nextCreditAt: 0.02,
    nextCreditEverAt: 0.05,
    variant: { gen: 0, name: "the original strain", escape: 0 },
    researchCapacity: 45,
    bubbles: [],
    live: cfg.live === true,
    fieldSamples: [],
    breachDays: {},
    infiltrations: [],
    labProtocols: [],
    news: [],
    seq: 0,
    sealReports: 0,
    social: { ...EMPTY_EVENTS },
    unique: { ...EMPTY_UNIQUE },
    titan: cfg.titan ? createTitan(mode, difficulty.id, seed) : null,
    mutationCounter: 0,
    milestoneFlags: {},
    cultures: [],
    incubatorUpgrades: 0,
    cultureFocus: null,
    bubbleLife: BUBBLE.lifeDays,
    incubated: {},
    lastCulture: null,
    caseUnread: 0,
    history: [],
    moves: [],
    spores: 0,
    sporeReadyDay: 0,
    challenge: cfg.challenge ?? null,
  };

  pushNews(
    st,
    `Patient zero identified in ${origin.name}. Local clinics suspect a routine infection.`,
    "info",
  );
  pushNews(st, "You are the pathogen. Evolve, spread, and outrun the cure.", "info");
  return st;
}

function canBuy(st: GameState, node: EvolutionNode): boolean {
  if (st.phase !== "playing") return false;
  // A trait the bench is growing is already paid for; buying it outright would charge twice and
  // leave a dish growing something the genome owns.
  if ((st.cultures ?? []).some((culture) => culture.nodeId === node.id)) return false;
  if (node.only && node.only !== st.pathogen) return false;
  // A trait the difficulty leaves no time for cannot be bought at all. The rule is data on the
  // trait (`closedOn`), so a trait that closes elsewhere does not need a special case here.
  if (isClosedOn(node, st.difficulty)) return false;
  if (st.purchased[node.id]) return false;
  // A transmutation fork is one-way: once a sibling has been evolved or queued in a dish, this one
  // is gone for the rest of the run (unless that dish is cancelled first).
  if (blockedBy(node, committedNodes(st)).length > 0) return false;
  if (st.dna < nodeCost(node, st.pathogen, st.purchased, st.taxScope)) return false;
  return (node.requires ?? []).every((id) => st.purchased[id]) && entersByAny(node, st);
}

/**
 * The alternative entry: a trait whose prerequisites are a list of ways in needs one of them, not all
 * of them. `Cold-Chain Drift` is reachable from basic transmission *or* drug resistance, which is
 * what the vaccine branch's first sentence promises; a trait with no such list has no entry to check.
 */
function entersByAny(node: EvolutionNode, st: GameState): boolean {
  const any = node.requiresAny ?? [];
  return any.length === 0 || any.some((id) => st.purchased[id]);
}

export function isLocked(st: GameState, node: EvolutionNode): boolean {
  if (node.only && node.only !== st.pathogen) return true;
  if (blockedBy(node, committedNodes(st)).length > 0) return true;
  return !((node.requires ?? []).every((id) => st.purchased[id]) && entersByAny(node, st));
}

/**
 * Batch contamination, the vaccine branch's last step. The one effect in the run that is a purchase
 * rather than a per-day rule: a contaminated lot hands a share of the world's immunity back to the
 * outbreak on the day it leaves the plant, and the two institutions that signed its release start
 * asking questions.
 *
 * Deterministic by construction — the regions are walked in their fixed order and each one gives up a
 * share of its own immunity — so the run stays a function of its seed and day count.
 */
export const CONTAMINATION = { immunity: 0.15, alert: 25 } as const;

function contaminate(st: GameState) {
  for (const def of REGIONS) {
    const r = st.regions[def.id];
    const back = r.immune * CONTAMINATION.immunity;
    if (back <= 0) continue;
    r.immune -= back;
    r.infected += back;
  }
  raiseInstitutionAlert(st, "lab", CONTAMINATION.alert);
  raiseInstitutionAlert(st, "regulator", CONTAMINATION.alert);
  pushMilestone(
    st,
    "A contaminated lot reaches the queues: 15% of the world's immunity falls ill again, and the lab and the regulator start asking who signed the release.",
    "good",
    "cure",
  );
}

export function buyNode(st: GameState, nodeId: string): boolean {
  const node = NODE_BY_ID[nodeId];
  if (!node || !canBuy(st, node)) return false;
  st.dna -= nodeCost(node, st.pathogen, st.purchased, st.taxScope);
  st.purchased[nodeId] = true;
  if (node.active === "spores") st.spores += SPORE.charges;
  if (node.shock === "contamination") contaminate(st);
  recalcStats(st);
  st.moves.push({ day: st.day, nodeId });
  if (nodeId === "s_shock") pushArchive(st, "shock");
  return true;
}

/** How cleanly each pathogen gives a trait back. */
const REFUND: Record<PathogenId, number> = { bacteria: 0.6, virus: 0.4, fungus: 0.5 };

export function refundFor(
  nodeId: string,
  pathogen: PathogenId,
  purchased: Record<string, true> = {},
  scope: TaxScope = "global",
): number {
  const node = NODE_BY_ID[nodeId];
  if (!node) return 0;
  // Refund against the complexity the trait was bought under, so a trait never
  // gives back the surcharge its own existence added.
  const others: Record<string, true> = { ...purchased };
  delete others[nodeId];
  return Math.floor(nodeCost(node, pathogen, others, scope) * REFUND[pathogen]);
}

/** Whether `node` depends on `nodeId` as its sole remaining entry prerequisite. */
function soleAnyPrereq(node: EvolutionNode, st: GameState, nodeId: string): boolean {
  const any = node.requiresAny ?? [];
  return any.includes(nodeId) && !any.some((id) => id !== nodeId && st.purchased[id]);
}

/**
 * Whether a trait currently cannot be devolved because something it unlocks still needs it: a
 * purchased child, or one still growing on the bench. Both hard `requires` and the last satisfied
 * `requiresAny` entry hold: refunding the only way into `Cold-Chain Drift` would leave it orphaned.
 */
export function devolveBlocked(st: GameState, nodeId: string): boolean {
  if (
    NODES.some(
      (n) =>
        st.purchased[n.id] &&
        ((n.requires ?? []).includes(nodeId) || soleAnyPrereq(n, st, nodeId)),
    )
  ) {
    return true;
  }
  return (st.cultures ?? []).some((culture) => {
    const node = NODE_BY_ID[culture.nodeId];
    if (!node) return false;
    return (node.requires ?? []).includes(nodeId) || soleAnyPrereq(node, st, nodeId);
  });
}

/**
 * Devolve a trait for a partial refund. Refused while anything still depends on
 * it, so the tree cannot be torn apart underneath itself.
 */
export function sellNode(st: GameState, nodeId: string): boolean {
  if (st.phase !== "playing" || !st.purchased[nodeId]) return false;
  if (devolveBlocked(st, nodeId)) return false;
  const node = NODE_BY_ID[nodeId];
  if (!node) return false;
  const refund = refundFor(nodeId, st.pathogen, st.purchased, st.taxScope);
  delete st.purchased[nodeId];
  if (node.active === "spores") st.spores = 0;
  st.dna += refund;
  recalcStats(st);
  st.moves.push({ day: st.day, nodeId, sold: true });
  return true;
}

/**
 * Mutation incubation — the lab's own realism, not a rule the calibrated tables see.
 *
 * A trait the player picks is paid for at once and then grown: one dish per free slot, 3 to 7 days
 * each. The clock in a cure run (`autoEvolve`) and every balance sweep call `buyNode` directly, so the
 * 222/288 gate and the cure sweep still measure instant mutations; only the player's chair waits.
 *
 * The duration is data, not a dice roll: 4 days for a tier-one trait, one more per tier, a day
 * quicker for a virus and a day slower for a fungus, clamped to the promised 3–7. Deterministic by
 * construction, so `scripts/replay.test.mjs` stays a function of seed and day count.
 */
const CULTURE_SHIFT: Record<PathogenId, number> = { virus: -1, bacteria: 0, fungus: 1 };

export function incubationDays(node: EvolutionNode, pathogen: PathogenId): number {
  return Math.max(3, Math.min(7, 4 + (node.tier - 1) + CULTURE_SHIFT[pathogen]));
}

/** A cancelled culture gives back half of what it was paid: the rest is the work already done. */
export const CULTURE_REFUND = 0.5;

/**
 * The incubation matrix: how many dishes the lab can grow at once, and what the next one costs.
 *
 * The matrix starts where v1.3 left it — one dish — and widens twice. The prices climb faster than
 * the genome's own tier ladder because a second dish is not a trait: it buys days of wall time, which
 * is the scarcest thing in a run where the cure clock never stops. The cap stays at three so the lab
 * is still a set of choices rather than a queue.
 */
export const INCUBATOR = {
  base: 1,
  max: 3,
  /** DNA for the second dish, then the third. */
  costs: [16, 34],
} as const;

/** How many dishes this run can grow at once. */
export function slotCapacity(st: GameState): number {
  return Math.min(INCUBATOR.max, INCUBATOR.base + Math.max(0, st.incubatorUpgrades ?? 0));
}

/** What the next dish costs, or null when the matrix is at full width. */
export function slotCost(st: GameState): number | null {
  const next = slotCapacity(st);
  if (next >= INCUBATOR.max) return null;
  return INCUBATOR.costs[next - INCUBATOR.base] ?? null;
}

/** Buy the next dish. The DNA leaves the purse; the matrix widens for the rest of the run. */
export function expandIncubator(st: GameState): boolean {
  if (st.phase !== "playing") return false;
  const cost = slotCost(st);
  if (cost === null || st.dna < cost) return false;
  st.dna -= cost;
  st.incubatorUpgrades = Math.max(0, st.incubatorUpgrades ?? 0) + 1;
  return true;
}

/**
 * The dish on the bench: the culture the player last picked, or the oldest one running.
 *
 * The two bench protocols tune one dish at a time — a sequence is read by one lens — so a matrix
 * that grows three cultures still has one of them under the scope, and the bay says which.
 */
export function benchCulture(st: GameState): Culture | null {
  const list = st.cultures ?? [];
  return list.find((culture) => culture.nodeId === st.cultureFocus) ?? list[0] ?? null;
}

/** Put one running culture under the bench lens. */
export function focusCulture(st: GameState, nodeId: string): boolean {
  if (!(st.cultures ?? []).some((culture) => culture.nodeId === nodeId)) return false;
  st.cultureFocus = nodeId;
  return true;
}

/**
 * The two bench protocols on a running culture — a player's own hands, not a rule.
 *
 * Both are optional by construction: nothing in `advanceIncubation`, the sweeps or the replay path
 * reads them, and a player who never touches the bay grows the trait on exactly the old clock. The
 * numbers live together so the UI, the simulation and the tests cannot drift apart.
 */
export const LAB_PROTOCOL = {
  /** Days a completed sequence alignment takes off the culture. */
  alignDays: 1,
  /** DNA the titration yields out of the sample. */
  titrationDna: 2,
  bases: ["A", "C", "G", "T"] as const,
  /** Resonance the calibration has to reach; 92 is exactly the window edge. */
  resonance: 92,
  /** pH: 6.20–7.80 in 0.05 steps; a 0.90 miss reads as zero resonance. */
  ph: { min: 6.2, max: 7.8, step: 0.05, from: 6.6, levels: 12, span: 1.875 },
  /** Temperature: 32.0–42.0 °C in 0.1 steps; a 5.0 °C miss reads as zero resonance. */
  temp: { min: 32, max: 42, step: 0.1, from: 35.5, levels: 30, span: 5 },
} as const;

export type DnaBase = (typeof LAB_PROTOCOL.bases)[number];

/** The alignment board for the running dish: three target bases and a start that is never the
 *  answer, hashed from the run's seed and the node — no clock, no `st.rng`, so reopening the bay on
 *  the same day shows the same board. */
function labRoll(st: GameState, salt: number): number {
  const key = benchCulture(st)?.nodeId ?? "";
  let h = (st.seed ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0;
  for (let i = 0; i < key.length; i++) {
    h = Math.imul(h ^ key.charCodeAt(i), 16777619) >>> 0;
    h ^= h >>> 13;
  }
  return (h >>> 0) / 4294967296;
}

export interface SequencePuzzle {
  target: DnaBase[];
  start: DnaBase[];
}

export function alignmentPuzzle(st: GameState): SequencePuzzle | null {
  if (!benchCulture(st)) return null;
  const bases = LAB_PROTOCOL.bases;
  const target = [0, 1, 2].map(
    (_unused, i) => bases[Math.floor(labRoll(st, 11 + i * 7) * bases.length) % bases.length],
  );
  const start = target.map(
    (base, i) => bases[(bases.indexOf(base) + 1 + (i % 2)) % bases.length],
  );
  return { target, start };
}

/**
 * Protocol A. A matching three-base answer stabilizes the sequence: the dish lands a day earlier,
 * but never below one day, so it still comes through `stepDay` like every other culture.
 */
export function alignSequence(st: GameState, answer: readonly string[]): boolean {
  if (st.phase !== "playing") return false;
  const culture = benchCulture(st);
  const puzzle = alignmentPuzzle(st);
  if (!culture || culture.stabilized || !puzzle) return false;
  if (answer.length !== puzzle.target.length) return false;
  if (answer.some((base, i) => base !== puzzle.target[i])) return false;
  culture.stabilized = true;
  culture.daysLeft = Math.max(1, culture.daysLeft - LAB_PROTOCOL.alignDays);
  st.labProtocols.push({ day: st.day, nodeId: culture.nodeId, protocol: "align" });
  return true;
}

/** Where the culture wants its media: pH and temperature, seeded from seed and node. */
export function titrationTarget(st: GameState): { ph: number; temp: number } | null {
  if (!benchCulture(st)) return null;
  const { ph, temp } = LAB_PROTOCOL;
  const phValue = Math.round((ph.from + Math.round(labRoll(st, 31) * ph.levels) * ph.step) * 100) / 100;
  const tempValue =
    Math.round((temp.from + Math.round(labRoll(st, 37) * temp.levels) * temp.step) * 10) / 10;
  return { ph: phValue, temp: tempValue };
}

/** How close the two dials are to the dish's window, 0–100; the window edge reads 92. */
export function titrationReading(st: GameState, phValue: number, tempValue: number): number {
  const target = titrationTarget(st);
  if (!target) return 0;
  const { ph, temp } = LAB_PROTOCOL;
  const phHit = Math.max(0, 1 - Math.abs(phValue - target.ph) / ph.span);
  const tempHit = Math.max(0, 1 - Math.abs(tempValue - target.temp) / temp.span);
  return Math.round(100 * Math.min(phHit, tempHit));
}

/** Protocol B. In the window, the sample gives up two DNA of extra yield; outside it, nothing. */
export function titrateCulture(st: GameState, phValue: number, tempValue: number): boolean {
  if (st.phase !== "playing") return false;
  const culture = benchCulture(st);
  if (!culture || culture.titrated) return false;
  if (titrationReading(st, phValue, tempValue) < LAB_PROTOCOL.resonance) return false;
  culture.titrated = true;
  grant(st, LAB_PROTOCOL.titrationDna);
  st.labProtocols.push({ day: st.day, nodeId: culture.nodeId, protocol: "titrate" });
  return true;
}

/**
 * Start growing a trait. The DNA leaves the purse now — a reservation, not a purchase — and the
 * trait lands when `advanceIncubation` reaches its last day. One dish per free slot.
 */
export function startIncubation(st: GameState, nodeId: string): boolean {
  const node = NODE_BY_ID[nodeId];
  if (!node || !canBuy(st, node)) return false;
  const cells = st.cultures ?? [];
  if (cells.length >= slotCapacity(st)) return false;
  // The price is already spent, so the same trait must not be grown twice in parallel.
  if (cells.some((culture) => culture.nodeId === nodeId)) return false;
  const paid = nodeCost(node, st.pathogen, st.purchased, st.taxScope);
  st.dna -= paid;
  const totalDays = incubationDays(node, st.pathogen);
  st.cultures = [...cells, { nodeId, daysLeft: totalDays, totalDays, paid, stabilized: false, titrated: false }];
  return true;
}

/**
 * The drawer was opened: the evidence in it is no longer new. Returns whether anything changed, so
 * a caller can skip a render. Clearing a badge is not a simulation rule — it only reads and writes
 * the counter the landing bumped.
 */
export function markCaseRead(st: GameState): boolean {
  if (st.caseUnread === 0) return false;
  st.caseUnread = 0;
  return true;
}

/** Abandon a culture for half its price back. Its dish frees up the same day. */
export function cancelIncubation(st: GameState, nodeId?: string): number {
  if (st.phase !== "playing") return 0;
  const cells = st.cultures ?? [];
  const culture = nodeId ? cells.find((entry) => entry.nodeId === nodeId) : benchCulture(st);
  if (!culture) return 0;
  const back = Math.floor(culture.paid * CULTURE_REFUND);
  st.dna += back;
  st.cultures = cells.filter((entry) => entry !== culture);
  if (st.cultureFocus === culture.nodeId) st.cultureFocus = st.cultures[0]?.nodeId ?? null;
  return back;
}

/**
 * The cultures' day. Every dish counts down on the same clock, and the ones that reach zero land on
 * the day they finish — so a wide matrix is a wider bench, never a shortcut past the cure clock.
 */
function advanceIncubation(st: GameState) {
  if (!st.cultures?.length) return;
  const landed: Culture[] = [];
  for (const culture of st.cultures) {
    culture.daysLeft -= 1;
    if (culture.daysLeft <= 0) landed.push(culture);
  }
  if (!landed.length) return;
  st.cultures = st.cultures.filter((culture) => !landed.includes(culture));
  if (st.cultureFocus && landed.some((culture) => culture.nodeId === st.cultureFocus)) {
    st.cultureFocus = st.cultures[0]?.nodeId ?? null;
  }
  for (const culture of landed) landCulture(st, culture);
}

/**
 * Landing a culture is the same purchase `buyNode` makes, minus the price (already paid): the trait
 * is marked as grown, so a synergy can pair it, and the lab gets its line.
 */
function landCulture(st: GameState, culture: Culture) {
  const node = NODE_BY_ID[culture.nodeId];
  if (!node || blockedBy(node, st.purchased).length > 0) return;
  st.purchased[node.id] = true;
  st.incubated[node.id] = true;
  st.lastCulture = { nodeId: node.id, day: st.day };
  // The desk reports the mutation, not the purchase. It is a milestone because that is the world
  // screen's one channel: the news desk cuts in with it, the open layout's intel line prints it, and
  // the casefile badges the new exhibit until the drawer is opened.
  st.caseUnread += 1;
  pushMilestone(st, `MUTATION STABILIZED // ${node.name.toUpperCase()} EXPRESSED`, "good");
  if (node.active === "spores") st.spores += SPORE.charges;
  if (node.shock === "contamination") contaminate(st);
  recalcStats(st);
  st.moves.push({ day: st.day, nodeId: node.id });
  if (node.id === "s_shock") pushArchive(st, "shock");
}

/**
 * Spore burst: one charge seeds one random uninfected region, and the cooldown is the gap between
 * bursts. It is the only reach a fungus can buy with charges instead of DNA — a late buyer is behind
 * on fill, which is the axis spores exist to move — so the balance sweep has to be able to vary it:
 * `npm run balance:walkover -- --fixes=sporeB,sporeB10`. Held in one object so the game and the
 * sweep read the same numbers.
 *
 * Measured as a reach lever for the fungus profile gap, and it is not one: with the trait bought and
 * fired, normal fungus drops from 40/48 to 0/3 (the price delays the fill the spores were meant to
 * buy) and brutal from 97/93 to 85/81 with the gap unchanged. Ten charges instead of six give the
 * same rows to the seed, so the cooldown and the clean regions left bind, not the count. The object
 * stays because it is the honest place for those numbers; nothing ships from it.
 */
export const SPORE = { charges: 6, cooldownDays: 5 };
/** The shipped charge count, for the harness and tests that read it directly. */
export const SPORE_CHARGES = SPORE.charges;

/** Fungal spore burst: seeds one random uninfected region, on charges not DNA. */
export function fireSpore(st: GameState): boolean {
  if (st.phase !== "playing" || !st.purchased.a_fungal_spores) return false;
  if (st.spores <= 0 || st.day < st.sporeReadyDay) return false;
  const open = REGIONS.filter((def) => everInfected(st.regions[def.id]) === 0);
  if (!open.length) return false;
  const def = open[Math.floor(rand(st) * open.length) % open.length];
  st.regions[def.id].infected += Math.max(5, Math.floor(def.pop * 0.000002));
  st.spores -= 1;
  st.sporeReadyDay = st.day + SPORE.cooldownDays;
  pushNews(st, `Spores drift into ${def.name}.`, "warn");
  return true;
}

function flag(st: GameState, key: string): boolean {
  if (st.milestoneFlags[key]) return false;
  st.milestoneFlags[key] = true;
  return true;
}

/**
 * How much each region's own outbreak makes it fund research, as one multiplier on the capacity stock.
 * The score per region is Plague Inc: Evolved's priority shape read off the decompiled
 * `LocalDiseaseUpdate` (see `docs/plague-inc-reference.md`): quadratic in that region's infected share,
 * saturating in its dead share, scaled by how much the region matters. The world figure is that score
 * weighted by wealth times healthy population — the same weight the capacity stock already uses — so a
 * world where every region scores 50 researches exactly as the flat stock it replaced did
 * (0.4 + 1.2·0.5 = 1).
 *
 * This is the shipped rule (`startGame` defaults `cureMode` to `priority`, and `RESEARCH.base` is 0.0015
 * to pay for the floor). Measured against the flat stock (`npm run balance:gap -- --cure=global`, 200
 * seeds, two origins, both difficulties), the *shape* is nearly a no-op: with the floor at 1 it moves a
 * cell by −1.5 to +0.8 points, because the score is squared in a region's infected share and our cure is decided
 * while shares are still moderate. The shipped 0.4 floor is a different animal — a clock 2.5× slower that
 * puts five of six cells at 100% — so the floor is the decision, not the priority. Paid for with
 * `RESEARCH.base` at 2.5× (0.0015), the brake lands back on `TABLE` within 2.5 points in every cell and
 * the cadence payoff survives (+2.3 / −2.3 / +7.8 normal, +2.8 / +3.3 / +1.0 brutal). That calibration is
 * a knife edge: 0.0018 collapses the same cells to 33.8 / 25.0 / 0.0. The edge is the clock's, not the
 * reference genes': without genes the same 200-seed ladder runs 90.8 / 81.8 / 91.0 at 0.0012 to
 * 58.8 / 59.8 / 47.5 at 0.0015 and 23.3 / 28.0 / 26.0 at 0.0018 on normal, so ±20% is a 50-point error
 * there rather than a narrower one. See `docs/plague-inc-reference.md`.
 */
/**
 * The floor of the priority rule's effort multiplier. 0.4 is the faithful reading: a world that has not
 * noticed the outbreak yet funds research at 40% of the capacity stock, which is what makes early cure
 * slow. A sweep can lift it to 1 so the rule only ever *adds* effort once a region is badly hit, which
 * separates "the clock waits for the outbreak" from "the clock is simply slower".
 */
export const PRIORITY_CURE = { floor: 0.4 };

export function priorityFactor(st: GameState): number {
  const severity = Math.min(100, st.stats.severity);
  const severityTerm = severity / (severity + 30);
  let num = 0;
  let den = 0;
  for (const def of REGIONS) {
    const r = st.regions[def.id];
    const alive = Math.max(0, def.pop - r.infected - r.dead - r.immune);
    // A region nibbled down to rounding dust is empty, not countable. Eight billion people cannot be
    // researched by the 3e-9 of them this subtraction leaves behind when the four counts were built in
    // different orders, and that dust used to decide *when* the whole world fell back to the floor:
    // Chromium kept 3.3e-9 alive in Oceania on day 213 where Node had 0, so the same link researched
    // 6% slower in one engine than the other for the rest of the run. Below one person there is no one
    // to staff a lab either way.
    if (alive < 1) continue;
    const weight = def.wealth * alive;
    const infectedShare = Math.min(1, r.infected / def.pop);
    const deadShare = Math.min(1, r.dead / def.pop);
    const priority = Math.min(
      100,
      (0.5 + def.wealth) *
        (infectedShare * infectedShare * 1.5 * severityTerm * severityTerm +
          (deadShare * 3) / (deadShare + 0.3)),
    );
    num += weight * (PRIORITY_CURE.floor + (priority / 100) * 1.2);
    den += weight;
  }
  // A world with no healthy wealthy population left has no research programme at all; the cure is then
  // held by the capacity stock's own collapse, which is already modelled, so the floor is the low end.
  return den > 0 ? num / den : PRIORITY_CURE.floor;
}

/**
 * A save, fixture or share link from before the social mechanics carries none of their fields. Fill
 * them with their quiet values rather than reading `undefined`: an old run opens exactly as it did
 * and gains the mechanics instead of a crash or a NaN.
 */
function ensureSocial(st: GameState) {
  if (!st.social) st.social = { ...EMPTY_EVENTS };
  for (const def of REGIONS) {
    const r = st.regions[def.id];
    if (typeof r.smugglingActive !== "boolean") r.smugglingActive = false;
    if (typeof r.riotActive !== "boolean") r.riotActive = false;
    if (typeof r.riotDays !== "number") r.riotDays = 0;
    if (typeof r.dormantReservoir !== "number") r.dormantReservoir = 0;
    if (typeof r.reservoirDay !== "number") r.reservoirDay = 0;
    if (typeof r.screening !== "number") r.screening = 0;
  }
}

/** A short, readable region list for a Titan bulletin. */
function titanNames(ids: string[]): string {
  const names = ids.map((id) => REGION_BY_ID[id]?.name ?? id);
  if (names.length <= 2) return names.join(" and ");
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

/** Seed a share of a country's population, never past the people who are still susceptible. */
function seedTitanCases(st: GameState, ids: string[], share: number): string[] {
  const seeded: string[] = [];
  for (const id of ids) {
    const def = REGION_BY_ID[id];
    const r = st.regions[id];
    if (!def || !r) continue;
    const room = Math.max(0, def.pop - (r.infected + r.dead + r.immune));
    if (room <= 0) continue;
    r.infected += Math.min(room, Math.max(1, Math.floor(def.pop * share)));
    seeded.push(id);
  }
  return seeded;
}

/**
 * Apply one Titan order through the levers the game already owns. Nothing here invents a second
 * outbreak: screening is a travel multiplier, a media/econ order moves the same unrest and strain the
 * social layer reads, and a quarantine is a border, an alert and a test window. The two disease-side
 * orders are the same: a pulse fires the pathogen's own unique power (or a targeted spore bloom), and
 * a spike seeds cases in the countries the world's own measures left poor and angry.
 */
function applyTitanMove(st: GameState, move: TitanMove) {
  const t = st.titan;
  if (!t) return;
  const setup = TITAN_SETUP[t.difficulty] ?? TITAN_SETUP.normal;
  const effect = setup.effect;

  switch (move.kind) {
    case "screen": {
      for (const id of move.regions) {
        const r = st.regions[id];
        if (!r) continue;
        r.screening = 100;
        r.alert = Math.min(100, r.alert + 10 * effect);
      }
      pushMilestone(
        st,
        `Titan surveillance: border screening rises at ${titanNames(move.regions)}.`,
        "warn",
        "titan",
      );
      break;
    }
    case "media": {
      for (const id of move.regions) {
        const r = st.regions[id];
        if (!r) continue;
        r.unrest = Math.max(0, r.unrest - 16 * effect);
        r.compliance = Math.min(100, r.compliance + 8 * effect);
      }
      st.institutions.media.alert = Math.max(0, st.institutions.media.alert - 4 * effect);
      pushMilestone(
        st,
        `Titan counter-offensive: the media and local leaders answer the anger in ${titanNames(move.regions)}.`,
        "good",
        "titan",
      );
      break;
    }
    case "econ": {
      for (const id of move.regions) {
        const r = st.regions[id];
        if (!r) continue;
        r.econStrain = Math.max(0, r.econStrain - 18 * effect);
        r.compliance = Math.min(100, r.compliance + 5 * effect);
      }
      pushMilestone(
        st,
        `Titan economic support: the shutdown eases in ${titanNames(move.regions)}.`,
        "good",
        "titan",
      );
      break;
    }
    case "quarantine": {
      const r = st.regions[move.region];
      if (!r) break;
      r.bordersClosed = true;
      r.alert = 100;
      r.screening = 100;
      pushMilestone(
        st,
        `Titan quarantine: ${titanNames([move.region])} is sealed and tested.`,
        "warn",
        "titan",
      );
      break;
    }
    case "trap-open": {
      const r = st.regions[move.region];
      if (!r) break;
      // The trap has to look like a mistake: the corridor opens and the vigilance that would have
      // closed it drops, so the player's line has two days to use it.
      r.bordersClosed = false;
      r.alert = Math.min(r.alert, 35);
      r.screening = 0;
      pushMilestone(
        st,
        `Titan surveillance leaves the ${titanNames([move.region])} corridor open to watch it.`,
        "warn",
        "titan",
      );
      break;
    }
    case "trap-close": {
      const r = st.regions[move.region];
      if (!r) break;
      const before = r.infected;
      r.bordersClosed = true;
      r.alert = 100;
      r.screening = 100;
      r.infected = Math.max(0, r.infected * (1 - setup.trapCut));
      const found = before > 0 ? Math.round(((before - r.infected) / before) * 100) : 0;
      pushMilestone(
        st,
        `Titan trap closes: a hard quarantine and test wave find ${found}% of the cases in ${titanNames([move.region])}.`,
        "warn",
        "titan",
      );
      break;
    }
    case "pulse": {
      let line: string;
      if (st.pathogen === "fungus") {
        // The fungus's pulse is a targeted bloom, not its lab power: firing the unique system would
        // also switch on its slow-travel rule, a self-nerf the AI should not buy. The spores go where
        // compliance is lowest, which is where the world's own measures have stopped being obeyed.
        const seeded = seedTitanCases(
          st,
          forcedMutationTargets(st, REGION_BY_ID, setup.spikeRegions),
          setup.spikeShare * 2,
        );
        line = seeded.length
          ? `ApexStrain spends a mutation pulse at ${move.threshold}%: spores bloom in ${titanNames(seeded)}.`
          : `ApexStrain spends a mutation pulse at ${move.threshold}%, but there is nowhere left to bloom.`;
      } else {
        const result = useUnique(st);
        if (result.ok) {
          line = `ApexStrain spends a mutation pulse at ${move.threshold}%: ${result.headline}`;
        } else {
          const seeded = seedTitanCases(
            st,
            forcedMutationTargets(st, REGION_BY_ID, 1),
            forcedMutationShare(t.difficulty),
          );
          line = seeded.length
            ? `ApexStrain forces a mutation at ${move.threshold}% in ${titanNames(seeded)}.`
            : `ApexStrain spends a mutation pulse at ${move.threshold}%, but there is nowhere left to shift.`;
        }
      }
      pushMilestone(st, line, "bad", "titan");
      break;
    }
    case "spike": {
      const seeded = seedTitanCases(st, move.regions, setup.spikeShare);
      if (seeded.length) {
        pushMilestone(
          st,
          `ApexStrain spreads through the unrest in ${titanNames(seeded)}.`,
          "bad",
          "titan",
        );
      }
      break;
    }
  }
}

/**
 * One Titan day: age the previous screening order, take one decision, apply it. The AI reads the
 * state and writes only the Titan's memory; every effect on the world goes through `applyTitanMove`.
 */
function advanceTitan(st: GameState) {
  if (!st.titan) return;
  for (const r of Object.values(st.regions)) {
    if (r.screening > 0) r.screening = Math.max(0, r.screening - 12);
  }
  const move = titanDay(st, REGION_BY_ID, ADJACENCY);
  if (move) applyTitanMove(st, move);
}

export function stepDay(st: GameState) {
  if (st.phase !== "playing") return;
  st.day += 1;
  // DRY-RUN DEFECT — injected on purpose on test/agent-dryrun for the repair pipeline; it is not
  // part of the game and belongs to nobody. Any seed reproduces it: the purse starts negative.
  if (st.day === 1) st.dna -= 1000;
  // The culture grows one day per tick and lands before the day reads the genome.
  advanceIncubation(st);
  ensureSocial(st);
  // The unique system is a lab decision: until the special power is fired, every accessor below
  // returns its neutral value and the run is the one the gate was calibrated on.
  ensureUnique(st);
  // A drift that free-rolls a symptom has to rebuild the stat line before the day reads it, and the
  // milestone goes where the event is created, as every other event does.
  const uniqueStep = advanceUnique(st, () =>
    mutationPool(st).map((node) => ({ id: node.id, name: node.name })),
  );
  if (uniqueStep.mutated) recalcStats(st);
  if (uniqueStep.headline) pushMilestone(st, uniqueStep.headline, "warn");
  // In a cure run the outbreak is played by the clock, so the world is never the only side acting.
  if (st.mode === "cure") autoEvolve(st);
  collectDueBubbles(st);
  // The Titan acts once, after the player's purchases and the day's banked DNA, and before the map
  // pass: a screening order has to meet today's travel, and a seeded spike has to be able to spread.
  if (st.titan) advanceTitan(st);

  const stats = st.stats;
  const pathogen = PATHOGENS[st.pathogen];
  const diff = DIFFICULTIES[st.difficulty];
  // `Cold-Chain Drift` keeps part of the rollout from converting the sick into the protected. The
  // reduction is on the immunity the dose buys, not on the care it delivers: the infected still get
  // treated, they just do not get to stop being susceptible.
  const vaccineMul = 1 - Math.min(0.8, stats.vaccine);
  // The cure chair reads the world's own row. The difficulty labels the disease, so the two rows are
  // not the same number: casual's world reacts on normal's schedule, and brutal's funds nothing until
  // the player does (`CURE_WORLD` in `cure.ts`). Outside that chair nothing here changes.
  const response = st.mode === "cure" ? DIFFICULTIES[CURE_WORLD.response[st.difficulty]] : diff;
  const detection = st.mode === "cure" ? Math.min(diff.detection, response.detection) : diff.detection;
  // Funded labs lift the passive clock toward this difficulty's own programme. Where the response is
  // already faster (casual, normal) there is nothing to restore and the count is inert.
  const cureSpeed =
    st.mode === "cure"
      ? response.cure.speed +
        Math.max(0, diff.cure.speed - response.cure.speed) * Math.min(1, st.labs / CURE_WORLD.labsToOwn)
      : diff.cure.speed;

  const prevSource: Record<string, number> = {};
  // Today's own deaths, for the social layer below: the difference between this snapshot and the end
  // of the region pass is the only per-region death delta the tick produces.
  const deadAtStart: Record<string, number> = {};
  let everBefore = 0;
  let deadBefore = 0;
  for (const def of REGIONS) {
    const r = st.regions[def.id];
    prevSource[def.id] = r.infected + r.dead * TRANSMISSION.deadSource;
    deadAtStart[def.id] = r.dead;
    everBefore += r.infected + r.dead + r.immune;
    deadBefore += r.dead;
  }
  const globalDeadShare = deadBefore / TOTAL_POP;
  const globalEverShare = everBefore / TOTAL_POP;
  const travel = travelFactor(globalDeadShare);

  const newByRegion: Record<string, number> = {};
  let wealthDeaths = 0;

  // Brutal's daily death ceiling: the kill cannot outrun the world's capacity to
  // bury its dead, which bounds the spike instead of just reshaping it.
  let deathBudget = diff.deathCap > 0 ? TOTAL_POP * diff.deathCap : Number.POSITIVE_INFINITY;

  for (const def of REGIONS) {
    const r = st.regions[def.id];
    // The three mechanics read this country as it stood yesterday: the meters are written at the end
    // of the tick, so a flag can never chase the value it just helped produce. None of them draws from
    // the RNG — the seed's stream is exactly what it was before they existed.
    const wasSmuggling = r.smugglingActive === true;
    r.smugglingActive = smugglingActive(wasSmuggling, r);
    const riot = riotStep(r.riotActive === true, r.riotDays ?? 0, r);
    if (riot.active && !r.riotActive) {
      st.social.riots += 1;
      // The first few are news; after that the map already says it.
      if (st.social.riots <= 3) {
        pushNews(st, `Riots in ${def.name}: the streets no longer follow the rules.`, "warn");
      }
    }
    r.riotActive = riot.active;
    r.riotDays = riot.days;
    const ever = r.infected + r.dead + r.immune;
    // Saturated regions still process deaths and recoveries below; only new
    // infections are capped by the remaining susceptible population.
    const susceptible = def.pop - ever;

    let newInf = 0;

    // Within-country contagion. The source is every host the strain has touched, not only the ones
    // currently ill, so a fast kill does not cut its own reach (see `TRANSMISSION`).
    const source = r.infected + r.dead * TRANSMISSION.deadSource;
    if (source > 0) {
      const humidity = def.humidity === "arid" ? 1 + stats.air * 0.045 : 1 + stats.water * 0.045;
      const share = Math.min(1, (r.infected + r.dead * TRANSMISSION.deadSource) / def.pop);
      // Stagger: poorly connected regions ramp up later, so the wave rolls
      // across the map instead of every region peaking on the same week. The
      // penalty fades as a region approaches 30% infected, so saturation still
      // completes once the wave arrives.
      const rate =
        (0.006 + (stats.infectivity / 100) * 0.46) *
        climateFactor(def, st) *
        humidity *
        (0.55 + def.density * 1.15) *
        (1 - def.wealth * 0.3) *
        pathogen.spreadMul *
        // A riot is the one thing that makes a country's own vigilance count for less: the police
        // are the crowd. `riot.brake` replaces the usual 0.15 while the streets are out.
        (1 - (r.alert / 100) * (r.riotActive ? SOCIAL_MECHANICS.riot.brake : 0.15)) *
        // Fear feedback: people stay home and rich countries lock down hardest. It reads a fixed,
        // world-wide level of caution rather than the strain's symptom list. Every severity term that
        // touched spread turned out to be a timing tax — buying the same tree EARLY raises it sooner
        // and suppresses the growth phase, so a bot that bought late won 14-23 points more on normal
        // bacteria with every trait already earning its keep. Severity still costs research (the world
        // studies a worse disease harder); it no longer decides how scared the world is.
        fearFactor(FEAR_REFERENCE, def.wealth) *
        // The fungus's own rule: a country with a hidden reservoir, or a population that has stopped
        // obeying, gives the spore cloud a better hold. 1 for every other pathogen and until the
        // unique power is on.
        uniqueBloomFor(st, r);
      // Brutal's spread bonus: a broken world cannot enforce distancing, and the
      // last precautions break once the cure is close.
      const spread = diff.spread.base * (st.cure >= 60 ? diff.spread.late : 1);
      newInf += source * rate * spread * Math.max(0.02, 1 - Math.pow(share, 0.4));
    }

    // Overland spread from neighbours, dead or ill: the same rule.
    for (const nb of ADJACENCY[def.id] ?? []) {
      const src = prevSource[nb];
      if (!src) continue;
      newInf += src * 0.00016 * (0.5 + stats.infectivity / 55) * (1 + stats.land * 0.06);
    }

    // A smuggling line crosses a closed border: the neighbour's traffic is stopped by our alert, not
    // by the price. It is a trickle next to the legal overland flow (`SOCIAL_MECHANICS.smuggling`),
    // but it is the reason a sealed country with a broken economy still shares its outbreak.
    //
    // The pathogen's chair only. The world's chair ends by eradication, and its threshold is a sharp
    // edge: one extra case moves a seed from "no active cases" to another year of outbreak for the
    // same seed, which is too much authority for a side mechanic (measured: every non-zero trickle
    // turned brutal virus/vaccinate from 24/24 into a loss or a timeout). The riot penalty on care and
    // the reservoirs still run in both chairs, so the cure chair is not outside the social layer.
    if (st.mode === "pathogen") {
      for (const nb of ADJACENCY[def.id] ?? []) {
        const line = st.regions[nb];
        if (!line?.smugglingActive) continue;
        const src = prevSource[nb];
        if (!src) continue;
        newInf += src * SOCIAL_MECHANICS.smuggling.transfer;
      }
    }

    // Air and sea travel into a country with no cases yet. Both decay as the
    // world dies off, so the last clean countries are the hardest to reach.
    if (ever === 0 && everBefore > 0) {
      const globalShare = everBefore / TOTAL_POP;
      const spread = Math.pow(Math.max(globalShare, 1e-7), 0.7);
      const vigilance = (1 - (r.alert / 100) * 0.7) * governmentResponse(r.alert).travel;
      // Border screening is the Director's answer to quiet spread: the route is still open, the
      // airport and the port are simply watched. It decays on its own, so it buys a window, not a wall.
      const screening = 1 - Math.min(0.75, ((r.screening ?? 0) / 100) * 0.75);
      const airChance =
        def.air *
        (0.02 + 0.6 * spread) *
        (0.55 + stats.air * 0.4) *
        (r.bordersClosed ? 0.3 : 1) *
        travel *
        vigilance *
        // Fungal spores cross an ocean badly, and a sealed border stops them almost completely.
        uniqueTravelScale(st, r.bordersClosed) *
        screening *
        st.scenarioFx.air;
      const seaChance =
        def.sea *
        (0.008 + 0.3 * spread) *
        (0.55 + stats.water * 0.45) *
        travel *
        vigilance *
        uniqueTravelScale(st, r.bordersClosed) *
        screening *
        st.scenarioFx.water;
      if (rand(st) < airChance + seaChance) {
        newInf += Math.max(1, Math.floor(def.pop * 0.000005));
      }
    }

    if (newInf > 0 && newInf < 1) newInf = rand(st) < newInf ? 1 : 0;
    newInf = Math.min(newInf, susceptible);
    if (newInf > 0) {
      r.infected += newInf;
      newByRegion[def.id] = newInf;
      if (ever === 0) {
        pushNews(st, `First cases of ${st.diseaseName} reported in ${def.name}.`, "warn");
      }
    }

    // Deaths.
    if (r.infected > 0) {
      let deaths = r.infected * (stats.lethality / 100) * 0.12 * (1 - def.wealth * 0.15);
      if (deaths > 0 && deaths < 1) deaths = rand(st) < deaths ? 1 : 0;
      deaths = Math.min(deaths, r.infected, deathBudget);
      deathBudget -= deaths;
      r.infected -= deaths;
      r.dead += deaths;
      wealthDeaths += deaths * def.wealth;
    }

    // Treatment saves a slice of the infected as the cure advances, but rollout
    // follows infrastructure: rich regions protect their people far faster, and a
    // region whose people are mostly in mass graves has no clinics left to run it.
    if (r.infected > 0 && st.cure > 0) {
      const rollout =
        (0.35 + def.wealth * 0.95) * diff.collapse.rescue * survivingCare(r.dead / def.pop);
      // A riot sends the vaccinators home: the region's own care delivers less while the streets
      // are out. This is the cost of letting a country get that far, and it is the world's chair's
      // problem rather than the pathogen's.
      const street = r.riotActive && st.mode === "cure" ? SOCIAL_MECHANICS.riot.care : 1;
      // Biofilm eats into what the programme reaches in a country: the same doses, less effect.
      const recovered = Math.min(
        r.infected,
        r.infected * (st.cure / 100) * 0.0075 * rollout * vaccineMul * street * (1 - uniqueResistance(st)),
      );
      r.infected -= recovered;
      // A later wave only respects part of the immunity an earlier one earned, so recovery buys
      // less protection than it did in the first wave.
      r.immune += recovered * (1 - st.variant.escape);
    }

    // Dormant reservoir: a country that falls quiet while nobody is testing keeps a few cases in the
    // ground. Tough pathogens (bacteria, fungus) leave more behind than a virus. Active care burns it
    // out; a country that stops watching for three weeks finds it again, as a cluster nobody can trace.
    const toughness = SOCIAL_MECHANICS.reservoir.strength[st.pathogen] ?? 0;
    let reservoir = Math.max(0, r.dormantReservoir ?? 0);
    if (reservoir > 0) {
      const after = reservoirStep({
        value: reservoir,
        age: st.day - (r.reservoirDay ?? 0),
        compliance: r.compliance,
        care: reservoirCare(st.cure, r.alert, st.mode === "cure") * uniqueCareScale(st),
      });
      reservoir = after.value;
      if (after.ignite) {
        const seeded = Math.max(1, def.pop * SOCIAL_MECHANICS.reservoir.igniteShare);
        const room = Math.max(0, def.pop - (r.infected + r.dead + r.immune));
        r.infected += Math.min(seeded, room);
        r.reservoirDay = st.day;
        st.social.reservoirs += 1;
        if (st.social.reservoirs <= 4) {
          pushNews(
            st,
            `${def.name} reports ${st.diseaseName} cases nobody can trace back to a known outbreak.`,
            "warn",
          );
        }
      }
    }
    if (
      reservoir === 0 &&
      st.social.reservoirs < SOCIAL_MECHANICS.reservoir.perRun &&
      leavesReservoir({
        infected: r.infected,
        pop: def.pop,
        newInfections: newInf,
        fear: r.fear,
        compliance: uniqueComplianceFor(st, r.compliance),
        toughness: toughness * uniqueReservoirBoost(st, r.compliance),
        day: st.day,
      })
    ) {
      reservoir = toughness * uniqueReservoirBoost(st, r.compliance);
      r.reservoirDay = st.day;
      st.social.reservoirs += 1;
    }
    r.dormantReservoir = Math.min(100, reservoir);

    // Regional vigilance rises with the global crisis and local casualties and
    // fades slowly. It is what makes countries shut their doors — too late, and
    // everywhere at once, which is the point: the closures of 2020 came after the
    // virus had already gone worldwide.
    const everNow = r.infected + r.dead + r.immune;
    const localShare = Math.min(1, everNow / def.pop);
    // Alertness reads the outbreak it can see — cases, bodies, the cure — and not the strain's symptom
    // list. A severity term here was the profile gap's last home: it punished buying symptoms EARLY
    // (high severity from the first tier raised alertness, which shut borders and suppressed contact
    // for the whole growth phase), so a bot that bought the same tree late and kept the early game
    // quiet won 18 points more on normal bacteria with every trait already earning its keep.
    // `npm run balance:traits` is the measurement that shows the traits themselves are fine.
    const alertTarget = Math.min(
      100,
      85 * (st.cure / 100) +
        50 * Math.pow(localShare, 0.7) +
        30 * (r.dead / def.pop) +
        60 * globalDeadShare +
        55 * globalEverShare,
    );
    r.alert += (alertTarget - r.alert) * 0.05;
    // Keyed to the region's own alert, not to it never having been touched: a clean
    // region has no local signal, so its alert only rises once the world is already
    // dying, and by then it is no longer clean. Measured on 18 runs, the "never
    // infected" form of this condition fired 0 times (1 with the threshold at 45,
    // 3 with the alert ramp doubled); this form fires in every run and moves the
    // spread sweep by nothing at all, because sealing only happens once seeding
    // has stopped mattering.
    if (!r.bordersClosed && r.alert >= 55) {
      r.bordersClosed = true;
      // Announced for the first few, silent after that: the closure still lands on the map (the
      // sealed-border count, the amber edges, the alert legend), only the ticker stops repeating it.
      if (st.sealReports < SEAL_REPORTS) {
        st.sealReports += 1;
        pushNews(st, `${def.name} suspends all international travel.`, "warn");
      }
    }
  }

  // The field teams go where the wave grew today: yesterday's samples age out, and a live run may
  // drop one more. A sweep never reaches inside the guard, so nothing calibrated can move.
  advanceFieldSamples(st, newByRegion);

  // One smuggling *episode* is not one region: the closures arrive as a wave, so a country-by-country
  // count would report thirty lines as thirty outbreaks. The latch counts the wave once, and again
  // when the lines have gone quiet and come back.
  const anySmuggling = REGIONS.some((def) => st.regions[def.id].smugglingActive);
  if (anySmuggling && !st.social.smugglingOn) st.social.smuggling += 1;
  st.social.smugglingOn = anySmuggling;

  // The closures of March 2020 arrived as one wave, not a country at a time, so the
  // card sits where the map already says clean countries are sealing their borders:
  // the average vigilance it prints. Keyed to a single region's border it never
  // fired, because no region is still clean by the time its own alert reaches 55.
  const avgAlert =
    REGIONS.reduce((sum, def) => sum + st.regions[def.id].alert, 0) / REGIONS.length;
  if (avgAlert >= 55 && flag(st, "borders")) pushArchive(st, "borders");

  const now = totals(st);

  // Research capacity is a stock, not a snapshot: healthy wealthy populations
  // build it up, and deaths destroy it permanently. A rich world that dies early
  // leaves a far weaker cure programme for the rest of the outbreak.
  let weightedHealthy = 0;
  for (const def of REGIONS) {
    const r = st.regions[def.id];
    // In the world's chair the immune are alive and still staff the labs, so capacity reads the
    // surviving population. The pathogen's chair keeps counting the still-susceptible only — there a
    // recovered world has stopped paying for research, which is a calibration the gate holds.
    const alive =
      st.mode === "cure"
        ? Math.max(0, def.pop - r.dead)
        : Math.max(0, def.pop - r.infected - r.dead - r.immune);
    weightedHealthy += def.wealth * alive;
  }
  const capacityCeiling = Math.min(100, (weightedHealthy / TOTAL_POP) * 180);
  st.researchCapacity += (capacityCeiling - st.researchCapacity) * 0.015;
  // Wealthy dead take their labs, hospitals and trial sites with them, so a
  // death in the rich world costs far more capacity than one in a poor region.
  st.researchCapacity -= ((wealthDeaths / TOTAL_POP) * 180) * diff.collapse.capacity;
  st.researchCapacity = Math.max(0, Math.min(100, st.researchCapacity));

  // Detection starts the global cure clock. The 20M floor is what actually decides it for any
  // severe build — severity is there long before — so the `detection` constant only has an effect
  // under that floor. `npm run balance:treatment -- --axis=detection` measures it as a no-op.
  if (st.detectedDay === null) {
    // Stealth buys time: every point of detection resistance raises the severity
    // the world must find before it believes the reports.
    const severityLimit =
      (10 * detection * st.scenarioFx.detection) / (1 + stats.detect * 0.15);
    if ((stats.severity >= severityLimit && now.ever >= DETECTION_MIN_INFECTIONS) || now.ever >= 20e6) {
      st.detectedDay = st.day;
      st.cure = 1.5;
      pushMilestone(
        st,
        `WHO identifies ${st.diseaseName}. Global cure research begins.`,
        "bad",
        "detection",
      );
      pushArchive(st, "detected");
      pushRumour(
        st,
        st.manifesto
          ? `Rumour: "${manifestoClaim(st.manifesto)}."`
          : `Rumour: "${st.diseaseName} is a bad flu season; the case counts are inflated."`,
      );
    }
  }

  // Cure research.
  if (st.detectedDay !== null && st.cure < 100) {
    // The stock shown in the HUD drives the cure, so losses are felt weeks later.
    const effort = st.cureMode === "priority" ? priorityFactor(st) : 1;
    // A funded programme cannot be starved by its own success: once the budget has built a lab, the
    // world keeps researching at the stock's rate even when the outbreak it read has burned out. It is
    // the purchase that buys the floor, so a world that funded nothing keeps reading the outbreak —
    // otherwise `idle` finished the cure on the disease's own tempo (brutal fungus won that way).
    const cureEffort = st.mode === "cure" && st.labs > 0 ? Math.max(1, effort) : effort;
    // The stock the HUD prints is what the world built; `Antigenic Mimicry` decides how much of it
    // still tells the programme anything. Only the capacity term is drained — the base research a
    // detected world does (the 0.24) is never taken away — so the branch buys time, not a cure-proof
    // world.
    const labStock = (st.researchCapacity / 100) * (1 - Math.min(0.6, stats.research));
    const capacity =
      (0.24 + labStock * 0.9) *
      cureEffort *
      opPower(st, "trial") *
      (1 + st.attention * 0.2);
    const ramp = 0.35 + Math.min(1.1, ((st.day - st.detectedDay) / 220) * diff.cure.ramp);
    // The last mile (`CURE.latePush`): only the world's chair. The pathogen's clock is calibrated by the
    // gate, and a rule written for the other seat cannot move it.
    const latePush =
      st.mode === "cure" && st.cure >= CURE.latePush.afterCure
        ? 1 +
          Math.max(0, 1 - now.infected / TOTAL_POP / CURE.latePush.share) *
            (CURE.latePush.boost - 1)
        : 1;
    // A programme nobody funded is a stock, not a programme: the clock runs at `passiveShare` until the
    // budget builds a laboratory. Only the world's chair reads it, and only before its first lab.
    const passive = st.mode === "cure" && st.responseSpent === 0 ? CURE_WORLD.passiveShare : 1;
    const drugFactor = 1 - Math.min(0.42, stats.drug * 0.09);
    // Severity is a 0-100 scale; stacked symptoms cannot accelerate research beyond that.
    const severity = Math.min(100, stats.severity);
    const rate =
      (RESEARCH.base + (severity / 100) * RESEARCH.severity) *
      ramp *
      capacity *
      drugFactor *
      passive *
      latePush *
      cureSpeed *
      (diff.cureResist[st.pathogen] ?? 1) *
      st.scenarioFx.cureSpeed;
    st.cure = Math.min(100, st.cure + rate * 100);

    for (const milestone of [25, 50, 75]) {
      if (st.cure >= milestone && flag(st, `cure${milestone}`)) {
        pushMilestone(
          st,
          `Cure research passes ${milestone}%. ${milestone < 75 ? "Trials are expanding." : "Distribution is being planned."}`,
          milestone >= 50 ? "bad" : "warn",
          "cure",
        );
        pushArchive(st, milestone === 25 ? "cure25" : milestone === 50 ? "cure50" : "cure75");
        pushRumour(
          st,
          milestone === 25
            ? 'Rumour: "the cure is a microchip, not a vaccine."'
            : milestone === 50
              ? 'Rumour: "the trials were rushed; nobody has been followed for a year."'
              : 'Rumour: "distribution is a land grab by the rich world."',
        );
      }
    }
  }

  // DNA from global infection growth.
  let guard = 0;
  while (now.ever >= st.nextDnaAt && guard++ < 80) {
    st.nextDnaAt = Math.max(st.nextDnaAt * 1.22, st.nextDnaAt + 25);
    let bestRegion = st.origin;
    let best = 0;
    for (const id of Object.keys(newByRegion)) {
      if (newByRegion[id] > best) {
        best = newByRegion[id];
        bestRegion = id;
      }
    }
    award(st, 1, bestRegion);
  }

  // DNA from regional milestones: first case, 2% and 50% infected, 2% and 25% dead.
  // The death tiers keep DNA flowing through the kill phase, when new infections
  // have dried up but the expensive lethal traits are exactly what is needed next.
  for (const def of REGIONS) {
    const r = st.regions[def.id];
    const ever = everInfected(r);
    if (ever <= 0) continue;
    if (r.dnaTiers < 1) {
      r.dnaTiers = 1;
      award(st, 2, def.id);
    }
    const share = ever / def.pop;
    if (r.dnaTiers < 2 && share >= 0.02) {
      r.dnaTiers = 2;
      award(st, 1, def.id);
    }
    if (r.dnaTiers < 3 && share >= 0.5) {
      r.dnaTiers = 3;
      award(st, 1, def.id);
    }
    const deadShare = r.dead / def.pop;
    if (r.dnaTiers < 4 && deadShare >= 0.02) {
      r.dnaTiers = 4;
      award(st, 1, def.id);
    }
    if (r.dnaTiers < 5 && deadShare >= 0.25) {
      r.dnaTiers = 5;
      award(st, 1, def.id);
    }
  }

  // Unstable pathogens mutate on their own; genes and traits move the rate.
  const mutationInterval =
    pathogen.mutationDays > 0 && st.geneFx.mutationMul > 0
      ? pathogen.mutationDays / (st.geneFx.mutationMul * (1 + stats.mutation * 0.5))
      : Number.POSITIVE_INFINITY;
  if (Number.isFinite(mutationInterval)) {
    st.mutationCounter += 1;
    if (st.mutationCounter >= mutationInterval) {
      st.mutationCounter = 0;
      // A spontaneous mutation respects the same forks and prerequisites as a bought one.
      const pool = mutationPool(st);
      if (pool.length) {
        const pick = pool[Math.floor(rand(st) * pool.length) % pool.length];
        // The pool already excludes the bench: the lab's reservation is not a free mutation's to take.
        st.purchased[pick.id] = true;
        recalcStats(st);
        pushMilestone(st, `Genetic drift: ${pick.name} appeared without warning.`, "warn");
        pushArchive(st, "variant");
      }
    }
  }

  // Milestone intel.
  const final = totals(st);
  st.history.push({
    day: st.day,
    infected: Math.round(final.infected),
    dead: Math.round(final.dead),
    immune: Math.round(final.immune),
    cure: Math.round(st.cure * 10) / 10,
  });
  if (st.history.length > 400) st.history.shift();

  // The world's own economy: the money it can spend on the cure comes from the people still alive to
  // pay for it, so every million dead is a million fewer reasons the labs get funded.
  // A run of 200 days affords about twenty moves, so the budget is a queue of choices rather than a
  // tap. `CURE.income` and the prices in `cure.ts` were measured together: `scripts/cure-sweep.mjs`.
  if (st.mode === "cure") st.budget += CURE.income * (1 - final.dead / TOTAL_POP);

  // Credits: one for every 5% of humanity the strain has ever reached, and one for every 2% dead.
  // Both are crossed in order and paid once, so a stealth build earns by spreading and a lethal one
  // by burying — and a pathogen that does neither earns nothing to spend on the world's institutions.
  // Credits are the pathogen's chair; the world spends money instead, so it earns none.
  if (st.mode === "pathogen") {
    const everShare = (final.infected + final.dead + final.immune) / TOTAL_POP;
    while (everShare >= st.nextCreditEverAt) {
      st.credits += 1;
      st.nextCreditEverAt += 0.05;
    }
    const deadShare = final.dead / TOTAL_POP;
    while (deadShare >= st.nextCreditAt) {
      st.credits += 1;
      st.nextCreditAt += 0.02;
    }
  }
  // A world that noticed something stops watching quite so hard once nothing else happens.
  if (st.attention > 0) st.attention = Math.max(0, st.attention - 0.004);
  settleInstitutions(st);

  // An operation that has run out of days leaves the list the cure rate reads.
  if (st.opEffects.some((e) => st.day >= e.until)) {
    st.opEffects = st.opEffects.filter((e) => st.day < e.until);
  }

  // The social ecosystem. It reads the day this tick just settled — cases, bodies, the borders, the
  // world's attention, the media — and writes its own four meters. The only formulas that read the
  // meters are the three mechanics in `ecosystem.ts`: a smuggling line, a riot and a dormant
  // reservoir. Transmission, deaths, DNA and the cure rate were not changed to make room for them, so
  // `npm run balance` stays on the same cells and `npm run balance:cure` on the same rows; the gate's
  // health checks are what say those mechanics still happen.
  const mediaPressure = Math.min(
    1,
    Math.max(
      0,
      0.5 * st.attention +
        0.4 * (st.institutions.media.alert / 100) +
        (st.scenario === "fakenews" ? 0.3 : 0) +
        (st.opEffects.some((effect) => effect.id === "trial") ? 0.2 : 0),
    ),
  );
  const meterReadings = REGIONS.map((def) => {
    const r = st.regions[def.id];
    return {
      id: def.id,
      pop: def.pop,
      infected: r.infected,
      dead: r.dead,
      newInfections: newByRegion[def.id] ?? 0,
      newDeaths: Math.max(0, r.dead - (deadAtStart[def.id] ?? r.dead)),
      alert: r.alert,
      bordersClosed: r.bordersClosed,
      smuggling: r.smugglingActive,
      riot: r.riotActive,
      measures:
        r.bordersClosed ||
        st.scenario === "sealed" ||
        st.scenario === "antivax" ||
        r.alert >= 55,
      mediaPressure,
      neighbours: ADJACENCY[def.id] ?? [],
    };
  });
  const metersAfterToday = advanceMeters(st.regions, meterReadings);
  for (const def of REGIONS) Object.assign(st.regions[def.id], metersAfterToday[def.id]);
  const deathMilestones: Array<[number, string]> = [
    [1e6, "One million dead. The world is in mourning."],
    [1e7, "Ten million dead. Economies are collapsing."],
    [1e8, "One hundred million dead. Governments have failed."],
    [1e9, "One billion dead. Nothing is left running."],
  ];
  for (const [threshold, text] of deathMilestones) {
    if (final.dead >= threshold && flag(st, `dead${threshold}`)) {
      pushMilestone(st, text, "bad", "deaths");
      if (threshold === 1e6) pushArchive(st, "millionDead");
    }
  }
  if (final.ever / TOTAL_POP >= 0.999 && flag(st, "allInfected")) {
    pushMilestone(st, "Every human on Earth is infected. Only the dying remain.", "bad", "deaths");
    pushArchive(st, "everyone");
  }

  if (final.dead / TOTAL_POP >= WIN.deadShare) {
    st.phase = "won";
    st.ending = "collapse";
    pushMilestone(st, "Civilisation has collapsed. The pathogen has won.", "good", "collapse");
    return;
  }
  // A world that never answered has already lost, even if the wave goes quiet on its own: waiting out a
  // quarter of humanity is not the cure, and without this the unfunded rows sat unresolved at 43% dead
  // with 0.002% ill on day 2000 (`BURNOUT`). Every lever costs money, so only `idle` reads this.
  if (
    st.mode === "cure" &&
    st.responseSpent === 0 &&
    final.dead / TOTAL_POP >= BURNOUT.deadShare
  ) {
    st.phase = "won";
    st.ending = "burnout";
    pushMilestone(
      st,
      `The world never funded an answer: ${Math.round(
        (final.dead / TOTAL_POP) * 100,
      )}% of humanity is dead.`,
      "good",
      "collapse",
    );
    return;
  }
  // The world's second ending, for the runs that would otherwise never resolve: a contained outbreak
  // that never reaches 100% because there is nothing left to research it for. The ill share is of
  // everyone, the immune share of the survivors, so the dead are not asked to be immune. It also has
  // to be the world's own ending: an outbreak that burned out because nobody answered is not an
  // eradication, and `responseSpent` is what tells the two apart (`idle` never spends a million).
  const living = Math.max(1, TOTAL_POP - final.dead);
  const eradicated =
    st.mode === "cure" &&
    st.detectedDay !== null &&
    st.responseSpent > 0 &&
    final.infected / TOTAL_POP <= ERADICATION.infectedShare &&
    final.immune / living >= ERADICATION.immuneShare;
  if (st.cure >= 100) {
    st.phase = "lost";
    st.ending = "cure";
    pushMilestone(st, `${st.diseaseName} has been cured. Humanity survives.`, "bad", "cure");
  } else if (eradicated) {
    st.phase = "lost";
    st.ending = "eradication";
    pushMilestone(
      st,
      `The outbreak is over: no active cases remain and ${Math.round(
        (final.immune / living) * 100,
      )}% of the living are immune.`,
      "good",
      "cure",
    );
  }
}
