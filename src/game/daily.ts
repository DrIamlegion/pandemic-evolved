import { REGIONS } from "./regions";
import type { DifficultyId, PathogenId } from "./types";

/**
 * Today's community run: one seed, one pathogen, one difficulty and one patient zero for the whole
 * server, derived from the UTC date alone.
 *
 * The formula is the Discord bot's own (`cloudflare/honeypot/src/daily.mjs`): SHA-256 over
 * `pandemic-evolved:<day>`, then four 32-bit words off the digest for the seed and the three picks.
 * It is repeated here, not approximated, so the button on the setup screen opens exactly the run the
 * `#📅-daily-seed` post announces; `scripts/replay.test.mjs` holds the two implementations together.
 *
 * The seed is the digest's job, not `startGame`'s: a daily needs no server to hand the same world to
 * every player, and a link that carries the number reproduces it months later.
 */
export interface DailyPlan {
  dayKey: string;
  seed: number;
  pathogen: PathogenId;
  difficulty: DifficultyId;
  origin: string;
}

/** The bot's list order. Indexing depends on it, so it is written out instead of read off an
 *  object's key order — a reordered `PATHOGENS` must not silently change every day's pick. */
const PATHOGEN_ORDER: PathogenId[] = ["bacteria", "virus", "fungus"];
const DIFFICULTY_ORDER: DifficultyId[] = ["casual", "normal", "brutal"];
/** `regions.ts` order, which the bot mirrors index for index. */
const REGION_ORDER = REGIONS.map((region) => region.id);

/** The date the plan belongs to, in the UTC calendar the seed is derived from. */
export function dailyLabel(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** The bot's big-endian read of four digest bytes. */
const word = (bytes: Uint8Array, offset: number) =>
  (((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0);

/**
 * The plan for the UTC day `now` falls in. Async because the derivation is a digest; WebCrypto is in
 * every browser this build targets and in Node, so the suite runs the same code the tab does.
 */
export async function dailyPlan(now: Date = new Date()): Promise<DailyPlan> {
  const dayKey = dailyLabel(now);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`pandemic-evolved:${dayKey}`),
  );
  const bytes = new Uint8Array(digest);
  return {
    dayKey,
    // 1-99,999: the seed range the bot hands out, so a shared daily link is never seed 0.
    seed: (word(bytes, 0) % 99999) + 1,
    pathogen: PATHOGEN_ORDER[word(bytes, 4) % PATHOGEN_ORDER.length],
    difficulty: DIFFICULTY_ORDER[word(bytes, 8) % DIFFICULTY_ORDER.length],
    origin: REGION_ORDER[word(bytes, 12) % REGION_ORDER.length],
  };
}
