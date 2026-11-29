import type { GameState, NewsTopic } from "./types";

/** From 2x a day lasts under a second, so speech would be interrupted by the
 *  next line before it finished. Above this the run stays silent. */
const FAST_SPEED = 2;

export interface Announcement {
  /** Newest news id handled; pass it back in on the next call. */
  cursor: number;
  /** The line to speak, or null when there is nothing to say. */
  text: string | null;
  /** What the report is about, so the desk can cut to matching footage. */
  topic?: NewsTopic;
}

/**
 * Advance the announcement cursor over a run's news and return the line to speak.
 * Pure, so the caller owns the cursor:
 *
 *  - only items the simulation marked as milestones are spoken;
 *  - the cursor moves past everything seen, so flavour is never spoken late;
 *  - silent from 2x while the run is playing (its ending still speaks);
 *  - ids below the cursor mean a new run, so the cursor restarts rather than
 *    swallowing the new run's milestones.
 */
export function advanceAnnouncements(st: GameState, speed: number, cursor: number): Announcement {
  const newest = st.news[0]?.id ?? 0;
  const base = newest < cursor ? 0 : cursor;
  if (newest <= base) return { cursor: base, text: null };

  const quiet = speed >= FAST_SPEED && st.phase === "playing";
  const item = quiet ? undefined : st.news.find((n) => n.id > base && n.milestone);
  return { cursor: newest, text: item ? item.text : null, topic: item?.topic };
}
