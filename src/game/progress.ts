import { TOTAL_POP } from "./regions";
import { totals } from "./sim";
import type { DifficultyId, GameMode, GameState, PathogenId, ScenarioId } from "./types";

const KEY = "pandemic.progress.v1";

/** Stable key for a mastery medal cell: chair × pathogen × difficulty. */
export function medalKey(mode: GameMode, pathogen: PathogenId, difficulty: DifficultyId): string {
  return `${mode}:${pathogen}:${difficulty}`;
}

export const TOTAL_MEDALS = 18;

export interface Progress {
  wins: number;
  /** Extra pathogens unlocked by winning the previous one. */
  pathogens: PathogenId[];
  /** Brutal unlocks on the first win above casual. */
  brutal: boolean;
  /** Every scenario but Standard unlocks with the first win. */
  scenarios: boolean;
  /** Best run per seed, so a challenge link can show a personal target. */
  best: Record<string, { deadPct: number; day: number }>;
  /** Mastery medals earned per `${mode}:${pathogen}:${difficulty}` cell. */
  medals: Record<string, true>;
}

const EMPTY: Progress = {
  wins: 0,
  pathogens: ["bacteria"],
  brutal: false,
  scenarios: false,
  best: {},
  medals: {},
};

export function emptyProgress(): Progress {
  return { ...EMPTY, pathogens: [...EMPTY.pathogens], best: {}, medals: {} };
}

export function loadProgress(): Progress {
  try {
    if (typeof localStorage === "undefined") return emptyProgress();
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyProgress();
    const parsed = JSON.parse(raw) as Partial<Progress>;
    return {
      wins: Number(parsed.wins) || 0,
      pathogens: Array.isArray(parsed.pathogens) && parsed.pathogens.length ? parsed.pathogens : ["bacteria"],
      brutal: Boolean(parsed.brutal),
      scenarios: Boolean(parsed.scenarios),
      best: parsed.best && typeof parsed.best === "object" ? parsed.best : {},
      medals: parsed.medals && typeof parsed.medals === "object" ? parsed.medals : {},
    };
  } catch {
    return emptyProgress();
  }
}

export function saveProgress(progress: Progress): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(KEY, JSON.stringify(progress));
  } catch {
    // A full or blocked storage must never cost the player their run.
  }
}

export function pathogenUnlocked(p: Progress, id: PathogenId): boolean {
  return p.pathogens.includes(id);
}

export function difficultyUnlocked(p: Progress, id: DifficultyId): boolean {
  return id !== "brutal" || p.brutal;
}

export function scenarioUnlocked(p: Progress, id: ScenarioId): boolean {
  return id === "standard" || p.scenarios;
}

const CHAIN: PathogenId[] = ["bacteria", "virus", "fungus"];

/**
 * Record a finished run. Winning is the only currency: it unlocks the next
 * pathogen, brutal (if the win was above casual) and the whole scenario list.
 * Fixture runs count — they are real runs, just started from a link.
 */
export function recordWin(st: GameState): { progress: Progress; unlocked: string[] } {
  const progress = loadProgress();
  // On the world's chair the cure finishing (`phase === "lost"`) is the win, matching `outcomeOf`
  // and `EndScreen`; checking `phase === "won"` alone rewarded cure defeats and ignored cure wins.
  const won = st.mode === "cure" ? st.phase === "lost" : st.phase === "won";
  if (!won) return { progress, unlocked: [] };

  const unlocked: string[] = [];
  progress.wins += 1;

  const index = CHAIN.indexOf(st.pathogen);
  const next = index >= 0 ? CHAIN[index + 1] : undefined;
  if (next && !progress.pathogens.includes(next)) {
    progress.pathogens = [...progress.pathogens, next];
    unlocked.push(next);
  }
  if (st.difficulty !== "casual" && !progress.brutal) {
    progress.brutal = true;
    unlocked.push("brutal");
  }
  if (!progress.scenarios) {
    progress.scenarios = true;
    unlocked.push("scenarios");
  }

  const deadPct = (totals(st).dead / TOTAL_POP) * 100;
  if (st.seed !== undefined) {
    const key = String(st.seed);
    const previous = progress.best[key];
    const better = !previous || (st.mode === "cure" ? deadPct < previous.deadPct : deadPct > previous.deadPct);
    if (better) {
      progress.best = { ...progress.best, [key]: { deadPct, day: st.day } };
    }
  }

  const mKey = medalKey(st.mode, st.pathogen, st.difficulty);
  if (!progress.medals[mKey]) {
    progress.medals = { ...progress.medals, [mKey]: true };
  }

  saveProgress(progress);
  return { progress, unlocked };
}

export function medalCount(p: Progress): number {
  return Object.keys(p.medals ?? {}).length;
}
