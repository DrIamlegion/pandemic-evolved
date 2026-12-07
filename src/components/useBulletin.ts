import { useEffect, useRef, useState } from "react";
import { advanceAnnouncements } from "../game/announce";
import type { GameState, NewsTopic } from "../game/types";

export interface Bulletin {
  /** News id, so React can tell two bulletins with the same text apart. */
  id: number;
  text: string;
  day: number;
  /** What the report is about; the desk picks its footage from this. */
  topic?: NewsTopic;
}

/** How long a report stays on screen before it clears itself. */
const VISIBLE_MS = 7000;

/**
 * The run's newest milestone, held briefly for the visual bulletin. It shares
 * `advanceAnnouncements` with the live region, so the report and the spoken line
 * are the same events — and both stay silent during fast ticks.
 */
export function useBulletin(
  st: GameState | null,
  speed: number,
): [Bulletin | null, () => void] {
  const newest = st?.news[0]?.id ?? 0;
  const cursor = useRef(newest);
  const owner = useRef(st);
  const [bulletin, setBulletin] = useState<Bulletin | null>(null);

  useEffect(() => {
    if (!st) {
      owner.current = null;
      setBulletin(null);
      return;
    }
    // A new run is a new desk: the report on screen and the cursor into the old run's news both
    // belong to the run that ended, and news ids restart from one on the next one.
    if (owner.current !== st) {
      owner.current = st;
      cursor.current = st.news[0]?.id ?? 0;
      setBulletin(null);
      return;
    }
    const next = advanceAnnouncements(st, speed, cursor.current);
    cursor.current = next.cursor;
    if (next.text) setBulletin({ id: newest, text: next.text, day: st.day, topic: next.topic });
  }, [newest, speed, st]);

  useEffect(() => {
    if (!bulletin) return;
    const timer = window.setTimeout(() => setBulletin(null), VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [bulletin]);

  return [bulletin, () => setBulletin(null)];
}
