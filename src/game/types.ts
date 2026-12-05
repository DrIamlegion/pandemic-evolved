import type { SocialEvents, SocialMeters } from "./ecosystem";

export type Climate = "cold" | "temperate" | "hot";
export type Humidity = "arid" | "humid";
export type PathogenId = "bacteria" | "virus" | "fungus";
export type DifficultyId = "casual" | "normal" | "brutal";
export type Category = "transmission" | "symptom" | "ability" | "cloning" | "vaccine";
/**
 * What the genome-complexity surcharge counts: every trait bought (`global`, the shipped rule) or only
 * the trait's own section (`section`, the Plague Inc: Evolved geometry, measured as a sweep arm).
 */
export type TaxScope = "global" | "section";
/**
 * What drives the cure clock: `global` is the shipped research-capacity stock; `priority` weights the
 * same capacity by how much each region's own outbreak makes it fund research (a sweep arm).
 */
export type CureMode = "global" | "priority";
export type GeneId =
  | "atp"
  | "darwinist"
  | "creationist"
  | "teracyte"
  | "aerocyte"
  | "aquacyte"
  | "cryophile"
  | "thermophile";
export type ScenarioId = "standard" | "frozen" | "antivax" | "fakenews" | "sealed" | "heatwave";

/** The three parts a fake-news story is built from; see `manifesto.ts` for what each is worth. */
export type ManifestoTopic = "lab" | "hoax" | "cure";
export type ManifestoMotive = "profit" | "control" | "revenge";
export type ManifestoBlame = "government" | "scientists" | "foreign";

export interface Manifesto {
  topic: ManifestoTopic;
  motive: ManifestoMotive;
  blame: ManifestoBlame;
}

export interface GeneDef {
  id: GeneId;
  name: string;
  category: "dna" | "mutation" | "travel" | "climate";
  desc: string;
}

/** Resolved gene loadout: what the chosen genes do to a run. */
export interface GeneEffects {
  startDna: number;
  mutationMul: number;
  land: number;
  air: number;
  water: number;
  cold: number;
  heat: number;
}

export interface ScenarioDef {
  id: ScenarioId;
  name: string;
  blurb: string;
  fx: Partial<ScenarioFx>;
}

/** Multipliers (default 1) and additives (default 0) a scenario applies. */
export interface ScenarioFx {
  cureSpeed: number;
  detection: number;
  air: number;
  water: number;
  cold: number;
  heat: number;
}
export type Phase = "setup" | "playing" | "won" | "lost";

/**
 * How a finished run ended, where the phase alone cannot say it. A cure run is won by the cure
 * finishing *or* by the outbreak burning out, and the two read differently on the result card; the
 * screen branches on this field rather than on wording, as it does for every other event.
 */
export type RunEnding = "collapse" | "cure" | "eradication" | "burnout";

/**
 * Which side of the outbreak the player runs. The run is the same simulation and the same seed
 * either way; only who gives the orders changes.
 */
export type GameMode = "pathogen" | "cure";

export interface RegionDef {
  id: string;
  name: string;
  continent: string;
  /** ISO 3166-1 numeric codes of the countries drawn as this region */
  members: string[];
  pop: number;
  climate: Climate;
  humidity: Humidity;
  /** 0-1, healthcare quality: resists spread and drives cure research */
  wealth: number;
  /** 0-1, affects contact rate */
  density: number;
  /** 0-1 air hub connectivity */
  air: number;
  /** 0-1 sea port connectivity */
  sea: number;
}

export interface RegionState extends SocialMeters {
  infected: number;
  dead: number;
  immune: number;
  /** regional milestones already paid out as DNA can be 0-5 */
  dnaTiers: number;
  /** 0-100 regional vigilance: rises with the global crisis and local deaths, */
  /** slows seeding into this region and eventually seals its borders */
  alert: number;
  bordersClosed: boolean;
  /** A line is running around the closure: trade, and cases, still cross. */
  smugglingActive: boolean;
  /** The streets are out, so the region's own measures hold less well. */
  riotActive: boolean;
  /** Consecutive riot days, and the cooldown once it is over (capped by `riot.maxDays`). */
  riotDays: number;
  /** 0-100 hidden cases left behind where nobody is testing; can surface again. */
  dormantReservoir: number;
  /** The day the reservoir was left behind, or last surfaced. */
  reservoirDay: number;
  /**
   * 0-100 Titan border screening at this country: tests and tracing at the airport and the port, so
   * air and sea seeding into it are damped. It decays on its own; only the Director sets it.
   */
  screening: number;
}

/**
 * One run's unique pathogen system. `active` is the switch the laboratory's special tab sets; the
 * passive rules in `unique.ts` only read the state while it is on, which is what keeps a run that
 * never buys the power on the exact numbers the balance gate was calibrated against.
 */
export interface UniqueState {
  active: boolean;
  /** Mutation pressure or antibiotic resistance, 0–100. Spores have no clock and keep it at 0. */
  level: number;
  /** The day it was last fired, for the cooldown. */
  lastUse: number;
  /** How many times it has been fired. */
  uses: number;
}

/** What the Titan thinks the player is doing, from signals the simulation already writes. */
export type TitanPattern = "stealth" | "unrest" | "smuggling" | "lockdown";
/** The seat the Titan plays: the world in a pathogen run, the disease in a cure run. */
export type TitanSide = "director" | "apex";

/** One day's reading of the player's behaviour, kept in a rolling window. */
export interface TitanReading {
  day: number;
  stealth: number;
  unrest: number;
  smuggling: number;
  lockdown: number;
}

/**
 * One run's Titan: its memory of the player, the purse it has saved, and the trap it is waiting to
 * close. It lives in the state rather than in a module global so a fixture, a replay and a share link
 * rebuild the same opponent. The AI itself is in `titanAi.ts`; nothing here is read by the UI.
 */
export interface TitanState {
  side: TitanSide;
  difficulty: DifficultyId;
  seed: number;
  /** The last `memoryDays` daily readings, oldest first. */
  recent: TitanReading[];
  /** The dominant tactic over that window, or null when no signal is strong enough. */
  dominant: TitanPattern | null;
  confidence: number;
  /** The Director's purse, in millions. Apex does not spend it. */
  budget: number;
  /** Apex's banked mutation pulses, spent only at the cure thresholds. */
  pulses: number;
  /** Cure thresholds whose pulse has already been spent. */
  spent: number[];
  /** A corridor the Director left open, and the day the quarantine closes it. */
  trap: { region: string; closesOn: number } | null;
  lastMoveDay: number;
  lastMove: string;
  lastTrapDay: number;
  lastSpikeDay: number;
}

export interface DiseaseStats {
  infectivity: number;
  severity: number;
  lethality: number;
  air: number;
  water: number;
  land: number;
  cold: number;
  heat: number;
  drug: number;
  env: number;
  /**
   * Share of the vaccine's immunity the strain keeps from taking hold (`Cold-Chain Drift`): the
   * rollout still reaches the queue, it just converts fewer of the sick into protected people.
   */
  vaccine: number;
  /** Share of the world's research capacity the strain renders useless (`Antigenic Mimicry`). */
  research: number;
  /** extra mutation pressure, from pathogen abilities */
  mutation: number;
  /** Stealth: raises the severity the world must see before it reacts. */
  detect: number;
  /** Bonus DNA from every award, as a fraction (0.25 = +25%). */
  dna: number;
}

export interface EvolutionNode {
  id: string;
  name: string;
  category: Category;
  tier: number;
  cost: number;
  requires?: string[];
  /**
   * An alternative entry: at least one of these is enough, where `requires` needs all of them. The
   * vaccine branch reads "basic transmission *or* drug resistance", which the plain list cannot say;
   * the lattice draws each of these as a prerequisite line, because either one can light the cell.
   */
  requiresAny?: string[];
  desc: string;
  infectivity?: number;
  severity?: number;
  lethality?: number;
  air?: number;
  water?: number;
  land?: number;
  cold?: number;
  heat?: number;
  drug?: number;
  env?: number;
  /** Share of the vaccine's conversions this trait keeps from taking (`Cold-Chain Drift`). */
  vaccineSlow?: number;
  /** Share of the world's research capacity this trait renders useless (`Antigenic Mimicry`). */
  researchDrain?: number;
  mutation?: number;
  detect?: number;
  dna?: number;
  /** Absent means every pathogen can take it. */
  only?: PathogenId;
  /**
   * Difficulties where this trait cannot be taken at all, because there is no time left for it
   * to pay out. Kept on the trait so the rule sits next to the price it belongs to.
   */
  closedOn?: DifficultyId[];
  /** Why there is no time for it on those difficulties; shown where the trait is ruled out. */
  closedNote?: string;
  /** Active abilities get a button rather than a passive bonus. */
  active?: "spores";
  /**
   * One-time shock at the moment it is bought (see `contaminate` in `sim.ts`). The trait writes no
   * per-day rule of its own: what it does is a purchase, and the purchase is the event.
   */
  shock?: "contamination";
  /**
   * A player's move, not a step in the clock's plan: `autoEvolve` never buys it, so the cure sweep —
   * and with it `npm run balance` and `npm run balance:cure` — cannot be moved by this branch.
   */
  manual?: boolean;
  /**
   * Transmutation: traits that cannot coexist. Choosing one variant permanently
   * rules out the others, so a symptom line forks into mutually exclusive
   * mutations instead of a single ladder everyone climbs.
   */
  excludes?: string[];
  /** Marks a fork in an existing trait line, for the UI. */
  variant?: boolean;
}

export interface PathogenDef {
  id: PathogenId;
  name: string;
  tagline: string;
  description: string;
  color: string;
  infectivity: number;
  spreadMul: number;
  dnaMul: number;
  /** days between spontaneous mutations, 0 = stable */
  mutationDays: number;
  transmissionCostMul: number;
  winTitle: string;
}

export interface DifficultyDef {
  id: DifficultyId;
  name: string;
  blurb: string;
  /**
   * The same row read from the world's chair. `blurb` describes the disease's clock; a cure run has
   * the opposite seat, and `CURE_WORLD.response` in `cure.ts` is the rule this line has to describe.
   */
  cureBlurb: string;
  /** The cure programme. speed scales research rate; ramp scales how quickly it
   *  reaches full intensity (1 = 220 days after detection). */
  cure: { speed: number; ramp: number };
  /** World awareness: multiplies the severity needed to spot the outbreak, so
   *  0.75 means detection 25% sooner. */
  detection: number;
  /** A failing world. rescue is the share of the cure's benefit that actually
   *  reaches the infected; capacity is the share of lab capacity each death
   *  destroys. Below 1, the cure saves fewer people and survives collapse. */
  collapse: { rescue: number; capacity: number };
  /** Hard daily ceiling on deaths as a share of world population; 0 = uncapped.
   *  0.01 bounds any 30-day window to 30% no matter how large the infected pool. */
  deathCap: number;
  /** Per-pathogen multiplier on cure research. Unlisted pathogens research at
   *  full speed; above 1 the world's countermeasures come together faster, which is
   *  the knob that holds a column down (brutal runs 1.74 against virus and 1.27
   *  against bacteria, normal 1.32 against bacteria). Below 1 slows research and is
   *  unused: it made a column a formality rather than a fight. */
  cureResist: Record<string, number>;
  /** Transmission. base scales within-country spread; late is the multiplier
   *  once the cure passes 60%, when the last precautions break. */
  spread: { base: number; late: number };
}

export interface Bubble {
  id: number;
  regionId: string;
  /** DNA waiting to be collected. */
  amount: number;
  /** Wall clock, for the pop animation only. */
  bornAt: number;
  /** Simulation day the bubble appeared; collection is decided by this. */
  bornDay: number;
}

/**
 * How an interactive operation went. `clean` came through the console's protocol without a trace;
 * `sloppy` was bypassed or wired wrong, so the standard effect still landed but the body noticed.
 */
export type InfiltrationVerdict = "clean" | "sloppy";

/** One entry in the dossier's covert-operations log; see `INFILTRATION` in `institutions.ts`. */
export interface InfiltrationRecord {
  day: number;
  /** The operation's id (`OperId`), kept as a string so the state does not depend on `ops.ts`. */
  op: string;
  /** The body that was infiltrated. */
  institution: InstitutionId;
  verdict: InfiltrationVerdict;
}

/**
 * One field team's sample waiting on the map: a live run leaves these in the countries where the wave
 * is still growing. `daysLeft` is the spoil clock — a sample nobody harvests is gone after five days.
 */
export interface FieldSample {
  /** Stable id (`<day>-<region>`), so a click, a replay and a test name the same sample. */
  id: string;
  /** Region id the sample sits in. */
  iso: string;
  /** DNA the harvest pays, 2–4. */
  dna: number;
  /** Simulated days before it spoils; a sample disappears when this reaches 0. */
  daysLeft: number;
  /** The day it appeared, for the marker's own age. */
  day: number;
}

export interface HistorySample {
  day: number;
  infected: number;
  dead: number;
  immune: number;
  cure: number;
}

/**
 * One wave of the same outbreak. `escape` is the share of an earlier wave's immunity this one
 * ignores; generation 0 is the strain the run started with.
 */
export interface Variant {
  gen: number;
  name: string;
  escape: number;
}

export interface MoveRecord {
  day: number;
  nodeId: string;
  sold?: boolean;
}

export type NewsKind = "info" | "warn" | "good" | "bad" | "archive";

/** What a report is about, as opposed to how it sounds. The desk picks its
 *  footage from this, so it is decided where the event is created. */
export type NewsTopic = "detection" | "cure" | "deaths" | "collapse" | "titan";

export interface NewsItem {
  id: number;
  day: number;
  text: string;
  kind: NewsKind;
  /** Worth interrupting a screen reader for. Decided where the event is created
   *  (`pushMilestone`), because only the simulation knows whether this is a
   *  milestone or atmosphere. */
  milestone: boolean;
  /** Set on the events that have a matching shot; a drift or a first case does not. */
  topic?: NewsTopic;
}

/**
 * The three bodies the outbreak is aimed at. They are the world's own institutions, not scenery:
 * each remembers being played for a fool, and the rail reads them the way it reads a region.
 */
export type InstitutionId = "lab" | "regulator" | "media";

/**
 * What an institution currently is. `compromised` is bought with a successful operation and lasts a
 * few days; `hardened` is earned by hitting the same body often enough that it changes its
 * procedures, which is what makes the next operation there dearer.
 */
export type InstitutionStance = "normal" | "hardened" | "compromised";

export interface InstitutionState {
  /** 0-100 distrust of the outbreak's hand, raised by operations and lowered by quiet days. */
  alert: number;
  /** The reading the rail prints; `institutionStance` in `institutions.ts` is what derives it. */
  stance: InstitutionStance;
  /** Day of the last successful operation against it; null before the first one. */
  hitDay: number | null;
  /** Set once the hardening bulletin has been pushed, so the one-time message never repeats. */
  warned: boolean;
}

/**
 * The one mutation the lab is growing. A culture is paid for up front and spends its days on the
 * clock, so a run that starts one can be doing something else while it ripens. The numbers are all
 * there for the dossier: what it cost, how long it takes, and how much is left.
 */
export interface Culture {
  nodeId: string;
  /** Days still to grow; `stepDay` walks it down and lands the trait on the day it reaches 0. */
  daysLeft: number;
  /** The duration it started with, for the progress bar. */
  totalDays: number;
  /** DNA paid at the start — the reservation a cancelled culture gives part of back. */
  paid: number;
  /** Genomic sequence alignment done: the culture is a day shorter. Once per dish. */
  stabilized: boolean;
  /** Culture-media titration done: the sample already paid its two DNA. Once per dish. */
  titrated: boolean;
}

/** One completed lab protocol, kept as evidence for the strain dossier. */
export interface LabProtocolRecord {
  day: number;
  nodeId: string;
  /** `align` is Genomic Sequence Alignment, `titrate` is Culture Media Titration. */
  protocol: "align" | "titrate";
}

export interface GameState {
  phase: Phase;
  diseaseName: string;
  pathogen: PathogenId;
  difficulty: DifficultyId;
  origin: string;
  /** The RNG seed this run was started with, so it can be shared or replayed. */
  seed: number;
  genes: GeneId[];
  geneFx: GeneEffects;
  scenario: ScenarioId;
  /** The side this run is played from; `pathogen` unless the world was chosen. */
  mode: GameMode;
  /** Cure side: unspent money. Income falls as the population the economy runs on dies. */
  budget: number;
  /**
   * Cure side: laboratories the budget has funded. The stock (`researchCapacity`) also drifts up on
   * its own, so the clock reads this count instead — it is the only thing the player paid for.
   */
  labs: number;
  /**
   * Cure side: millions the response has actually spent. A programme nobody funded is a stock rather
   * than a programme (`CURE_WORLD.passiveShare`), so the run has to remember whether any money moved.
   */
  responseSpent: number;
  /** Set when the run finishes; absent while it is still playing. */
  ending?: RunEnding;
  /** The story a fake-news run was started with; absent in every other scenario. */
  manifesto?: Manifesto;
  /** Second economy: earned by the outbreak, spent on operations against the cure programme. */
  credits: number;
  /** Day each operation last ran, so its cool-down survives a share and a replay. */
  ops: Record<string, number>;
  /** How many times each operation has run; the world charges more for what it has seen before. */
  opUses: Record<string, number>;
  /** How closely the world is watching the outbreak's hand: 0 quiet, 1 a standing investigation. */
  attention: number;
  /** Temporary effects on the cure programme, with the day each one ends. */
  opEffects: { id: string; until: number; power: number }[];
  /** The three institutions an operation is aimed at; their alert prices the next one. */
  institutions: Record<InstitutionId, InstitutionState>;
  /** Next global dead share at which a credit is paid. */
  nextCreditAt: number;
  /** Next share of humanity ever infected at which a credit is paid. */
  nextCreditEverAt: number;
  /** The wave currently spreading; it decides how much old immunity still counts. */
  variant: Variant;
  scenarioFx: ScenarioFx;
  /** One sample per simulated day, for the end-of-run graphs. */
  history: HistorySample[];
  /** Every purchase and sale in order; enough to replay the run. */
  moves: MoveRecord[];
  /** Fungal spore bursts left, and the day the next one is ready. */
  spores: number;
  sporeReadyDay: number;
  /** An opponent's result to beat, from a challenge URL. */
  challenge: { deadPct: number; day: number } | null;
  day: number;
  dna: number;
  dnaEarned: number;
  purchased: Record<string, true>;
  /** The surcharge geometry this run is priced under; `global` unless a sweep says otherwise. */
  taxScope: TaxScope;
  /** What drives the cure; `global` unless a sweep says otherwise. */
  cureMode: CureMode;
  stats: DiseaseStats;
  regions: Record<string, RegionState>;
  rng: number;
  nextDnaAt: number;
  detectedDay: number | null;
  cure: number;
  /** 0-100 stock of built cure-research capacity; grows with healthy wealthy
   * populations and is destroyed by deaths */
  researchCapacity: number;
  bubbles: Bubble[];
  /**
   * Days a bubble stays tappable before the run banks it. Set once when the run starts: a touch
   * screen gets the longer clock (a thumb needs the extra day), and the value is part of the save
   * so a resumed run keeps the one it was played on.
   */
  bubbleLife: number;
  /**
   * A player's run rather than a sweep, a fixture replayed by the gate or the clock. Field samples are
   * a map interaction, so `stepDay` only scatters them where somebody can click one; every calibrated
   * arm leaves this false and therefore sees an empty array.
   */
  live: boolean;
  /** Unharvested field samples on the map, at most `FIELD_SAMPLE.max` at once. */
  fieldSamples: FieldSample[];
  /** Day each region's last forced vector corridor ran, for the ten-day cooldown. */
  breachDays: Record<string, number>;
  /** Interactive operations, newest last: the dossier's covert-operations evidence. */
  infiltrations: InfiltrationRecord[];
  /** Lab protocols the player completed, newest last: the dossier's bench evidence. */
  labProtocols: LabProtocolRecord[];
  news: NewsItem[];
  seq: number;
  /** Border closures already announced in the ticker: the wave is reported for the
   *  first few, the rest only change the map. */
  sealReports: number;
  /** The three social mechanics' tallies for this game; the balance gate reads them. */
  social: SocialEvents;
  /** The selected pathogen's unique system: quiet until the laboratory's special power is fired. */
  unique: UniqueState;
  /** The anticipatory opponent, or null in a calibrated arm that starts without it. */
  titan: TitanState | null;
  mutationCounter: number;
  milestoneFlags: Record<string, true>;
  /**
   * The cultures the player's lab is growing, in the order they were started. Only the player's own
   * purchases are cultured: the clock (`autoEvolve`) and every balance sweep call `buyNode`
   * directly, so the calibrated tables still describe instant mutations.
   */
  cultures: Culture[];
  /** Slots bought beyond `INCUBATOR.base`; the matrix caps at `INCUBATOR.max`. */
  incubatorUpgrades: number;
  /** Which running culture the bench protocols (alignment, titration) are tuning. */
  cultureFocus: string | null;
  /** Traits that came out of a culture. Genetic synergies only pair what was actually grown. */
  incubated: Record<string, true>;
  /** The last culture that landed, for the lab's own completion line. */
  lastCulture: { nodeId: string; day: number } | null;
  /**
   * Evidence that has landed since the casefile was last opened, so the lab's tab can badge it
   * `NEW`. The drawer clears it (`markCaseRead`); a run counts cultures, not prose.
   */
  caseUnread: number;
}
