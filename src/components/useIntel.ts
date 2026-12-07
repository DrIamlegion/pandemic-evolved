import { useEffect, useRef, useState } from "react";
import type { GameState } from "../game/types";
import { acceptIntel, INTEL_COOLDOWN_MS, requestIntel } from "../news/intel";
import type { IntelReport } from "../news/intel";
import { intelCursor, intelEdge, intelSnapshot } from "../news/intelTrigger";
import type { Bulletin } from "./useBulletin";

/**
 * The live desk, as an upgrade to the simulation's own bulletin and never a replacement for it.
 *
 * A request leaves only on an edge — a new milestone, a cure tier, a country sealing itself, the
 * first mass-casualty threshold — and at most once per `INTEL_COOLDOWN_MS`. The answer is attached
 * to the bulletin that was on screen when it was asked for, so a late reply cannot overwrite a
 * newer story. Every failure path (`null`, a duplicate, a stale answer) just leaves the local copy
 * standing, which is why the game never waits for the network.
 */
export function useIntel(st: GameState | null, bulletin: Bulletin | null): IntelReport | null {
  const [attached, setAttached] = useState<{ id: number; report: IntelReport } | null>(null);
  const cursor = useRef<ReturnType<typeof intelCursor> | null>(null);
  const owner = useRef(st);
  const lastCall = useRef(0);
  const visible = useRef<number | null>(null);
  visible.current = bulletin?.id ?? null;
  // The run object is mutated in place, so the day is the dependency that actually moves.
  const day = st?.day ?? 0;

  useEffect(() => {
    if (!st) return;
    // A report is attached to a bulletin by news id, and a new run numbers its news from one again,
    // so a report from the run that just ended would otherwise answer the new run's first story.
    if (owner.current !== st) {
      owner.current = st;
      cursor.current = null;
      setAttached(null);
    }
    const prev = cursor.current;
    // The first tick only teaches the cursor where the run already stands.
    if (!prev) {
      cursor.current = intelCursor(st);
      return;
    }
    // `useBulletin` writes its story one render after the news id moves, so the tick that
    // first has the new milestone has no bulletin on screen yet. Consuming the edge there
    // would throw away the story the desk was meant to cover, and the answer would land on
    // whatever bulletin happened to be up later: hold the cursor until the story is shown,
    // and answer only while the desk is showing the newest one.
    const newest = st.news[0]?.id ?? 0;
    if (!bulletin || bulletin.id !== newest) return;
    const next = intelCursor(st);
    const edge = intelEdge(st, prev);
    cursor.current = next;
    if (!edge) return;
    if (Date.now() - lastCall.current < INTEL_COOLDOWN_MS) return;
    lastCall.current = Date.now();
    const id = bulletin.id;
    const run = st;
    void requestIntel(intelSnapshot(st, edge)).then((report) => {
      if (!report || !acceptIntel(report)) return;
      if (owner.current !== run || visible.current !== id) return;
      setAttached({ id, report });
    });
  }, [st, day, bulletin]);

  return attached && bulletin && attached.id === bulletin.id ? attached.report : null;
}
