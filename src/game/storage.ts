import { DIFFICULTIES, PATHOGENS } from "./evolution";
import { REGION_BY_ID } from "./regions";
import { BUBBLE } from "./sim";
import type { Culture, GameMode, GameState, PathogenId } from "./types";

/**
 * What the browser keeps between sessions: one run in progress, and the career record of finished
 * runs. Both live in `localStorage` behind a version number, both are written through `try/catch` —
 * private browsing and a full disk throw on `setItem` — and neither is read by the simulation.
 *
 * The save is the whole `GameState`, because a run is a plain data tree (no functions, no maps). That
 * keeps resume honest: the same state the tab was showing is the state the next visit gets.
 */

export const SAVE_VERSION = 1;
export const SAVE_KEY = "pandemic.run.v1";
export const CAREER_VERSION = 1;
export const CAREER_KEY = "pandemic.career.v1";

interface Store {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** `localStorage` itself throws in some privacy modes, not just its methods. */
function store(): Store | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ the run in progress */

export function serializeRun(st: GameState): string {
  return JSON.stringify({ v: SAVE_VERSION, state: st });
}

/**
 * Fields added after a save was written. An old save is resumed into the current build rather than
 * thrown away: the run's own numbers are untouched, the new systems simply start empty.
 */
const LIST_DEFAULTS = ["fieldSamples", "infiltrations", "labProtocols", "news", "moves", "bubbles", "history", "opEffects"] as const;
const MAP_DEFAULTS = ["ops", "opUses", "breachDays", "milestoneFlags", "incubated", "purchased"] as const;

function migrateState(state: GameState): GameState {
  const bag = state as GameState & Record<string, unknown>;
  for (const key of LIST_DEFAULTS) {
    if (!Array.isArray(bag[key])) bag[key] = [];
  }
  for (const key of MAP_DEFAULTS) {
    if (!bag[key] || typeof bag[key] !== "object" || Array.isArray(bag[key])) bag[key] = {};
  }
  // v1.4 widened the bench from one dish to a matrix: an old save's single culture becomes the
  // first dish of the wider one, so a resumed run loses neither its reservation nor its days left.
  if (!Array.isArray(bag.cultures)) {
    bag.cultures = bag.incubating ? [bag.incubating as Culture] : [];
  }
  delete bag.incubating;
  if (typeof bag.incubatorUpgrades !== "number" || !Number.isFinite(bag.incubatorUpgrades)) {
    bag.incubatorUpgrades = 0;
  }
  if (bag.cultureFocus === undefined) bag.cultureFocus = null;
  // The bubble clock is part of the run, not of the device it is opened on.
  if (typeof bag.bubbleLife !== "number" || !Number.isFinite(bag.bubbleLife)) {
    bag.bubbleLife = BUBBLE.lifeDays;
  }
  return state;
}

function isPlayable(value: unknown): value is GameState {
  if (!value || typeof value !== "object") return false;
  const st = value as Partial<GameState>;
  if (st.phase !== "playing") return false;
  if (typeof st.day !== "number" || !Number.isFinite(st.day) || st.day < 0) return false;
  if (typeof st.pathogen !== "string" || !(st.pathogen in PATHOGENS)) return false;
  if (st.mode !== "pathogen" && st.mode !== "cure") return false;
  if (!st.regions || typeof st.regions !== "object") return false;
  if (typeof st.origin !== "string" || !(st.origin in REGION_BY_ID)) return false;
  if (typeof st.rng !== "number" || !Number.isFinite(st.rng)) return false;
  return true;
}

/**
 * Accepts the current envelope (`{v, state}`), a bare state from before the envelope existed (v0), and
 * refuses a save from a newer build: its shape is not ours to guess.
 */
export function migrateSave(parsed: unknown): GameState | null {
  if (!parsed || typeof parsed !== "object") return null;
  const envelope = parsed as { v?: unknown; state?: unknown };
  const version = typeof envelope.v === "number" ? envelope.v : 0;
  if (version > SAVE_VERSION) return null;
  const state = envelope.state && typeof envelope.state === "object" ? envelope.state : parsed;
  if (!isPlayable(state)) return null;
  return migrateState(state);
}

export function deserializeRun(raw: string | null): GameState | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  return migrateSave(parsed);
}

export function saveRun(st: GameState): boolean {
  if (st.phase !== "playing") return false;
  const box = store();
  if (!box) return false;
  try {
    box.setItem(SAVE_KEY, serializeRun(st));
    return true;
  } catch {
    return false;
  }
}

export function loadRun(): GameState | null {
  const box = store();
  if (!box) return null;
  try {
    return deserializeRun(box.getItem(SAVE_KEY));
  } catch {
    return null;
  }
}

export function clearRun(): void {
  const box = store();
  if (!box) return;
  try {
    box.removeItem(SAVE_KEY);
  } catch {
    // Nothing to do: a save that cannot be removed is still only a save.
  }
}

/* ------------------------------------------------------------------ the career record */

export interface CareerTally {
  runs: number;
  wins: number;
  losses: number;
}

export interface Career {
  v: number;
  runs: number;
  wins: number;
  losses: number;
  /** Fastest winning day — the completion the record keeps; null until the first win. */
  bestDay: number | null;
  pathogens: Record<PathogenId, CareerTally>;
  seats: Record<GameMode, CareerTally>;
}

const tally = (): CareerTally => ({ runs: 0, wins: 0, losses: 0 });

export function emptyCareer(): Career {
  return {
    v: CAREER_VERSION,
    runs: 0,
    wins: 0,
    losses: 0,
    bestDay: null,
    pathogens: { bacteria: tally(), virus: tally(), fungus: tally() },
    seats: { pathogen: tally(), cure: tally() },
  };
}

function readTally(value: unknown): CareerTally {
  const t = (value ?? {}) as Partial<CareerTally>;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
  return { runs: n(t.runs), wins: n(t.wins), losses: n(t.losses) };
}

export function loadCareer(): Career {
  const box = store();
  if (!box) return emptyCareer();
  try {
    const raw = box.getItem(CAREER_KEY);
    if (!raw) return emptyCareer();
    const parsed = JSON.parse(raw) as Partial<Career>;
    const base = emptyCareer();
    const pathogens = { ...base.pathogens };
    for (const id of Object.keys(pathogens) as PathogenId[]) {
      pathogens[id] = readTally(parsed.pathogens?.[id]);
    }
    return {
      ...base,
      runs: readTally(parsed).runs,
      wins: readTally(parsed).wins,
      losses: readTally(parsed).losses,
      bestDay:
        typeof parsed.bestDay === "number" && Number.isFinite(parsed.bestDay) && parsed.bestDay >= 0
          ? Math.floor(parsed.bestDay)
          : null,
      pathogens,
      seats: {
        pathogen: readTally(parsed.seats?.pathogen),
        cure: readTally(parsed.seats?.cure),
      },
    };
  } catch {
    return emptyCareer();
  }
}

export function saveCareer(career: Career): void {
  const box = store();
  if (!box) return;
  try {
    box.setItem(CAREER_KEY, JSON.stringify(career));
  } catch {
    // A record that cannot be written must not cost the player the run they just finished.
  }
}

export interface RunOutcome {
  pathogen: PathogenId;
  mode: GameMode;
  won: boolean;
  day: number;
}

/**
 * The result card's own reading of the ending: for the pathogen a win is `won`, for the world's chair
 * the cure finishing is `lost` — the same inversion `EndScreen` prints.
 */
export function outcomeOf(st: GameState): RunOutcome {
  return {
    pathogen: st.pathogen,
    mode: st.mode,
    won: st.mode === "cure" ? st.phase === "lost" : st.phase === "won",
    day: st.day,
  };
}

/** Pure: the next record, so the tests can read it without a browser. */
export function tallyRun(career: Career, run: RunOutcome): Career {
  const add = (t: CareerTally): CareerTally => ({
    runs: t.runs + 1,
    wins: t.wins + (run.won ? 1 : 0),
    losses: t.losses + (run.won ? 0 : 1),
  });
  const bestDay = run.won
    ? career.bestDay === null
      ? run.day
      : Math.min(career.bestDay, run.day)
    : career.bestDay;
  return {
    ...career,
    runs: career.runs + 1,
    wins: career.wins + (run.won ? 1 : 0),
    losses: career.losses + (run.won ? 0 : 1),
    bestDay,
    pathogens: {
      ...career.pathogens,
      [run.pathogen]: add(career.pathogens[run.pathogen] ?? tally()),
    },
    seats: {
      ...career.seats,
      [run.mode]: add(career.seats[run.mode] ?? tally()),
    },
  };
}

export function recordFinishedRun(st: GameState): Career {
  const next = tallyRun(loadCareer(), outcomeOf(st));
  saveCareer(next);
  return next;
}

/* ------------------------------------------------------------------ seeds and sharing */

/**
 * A custom seed is a whole positive number the link can carry. Everything else — empty, letters,
 * decimals, zero — is not a seed, and the setup screen says so instead of silently rolling one.
 */
export function parseSeed(raw: string): number | null {
  const text = raw.trim().replace(/^#/, "").trim();
  if (!/^\d+$/.test(text)) return null;
  const value = Number(text);
  if (!Number.isSafeInteger(value) || value < 1 || value > 999_999_999) return null;
  return value;
}

/** `Seed #12345 · Virus · Brutal · Day 184` — the line the result card copies. */
export function runSummaryLine(st: GameState): string {
  return `Seed #${st.seed} · ${PATHOGENS[st.pathogen].name} · ${DIFFICULTIES[st.difficulty].name} · Day ${st.day}`;
}
