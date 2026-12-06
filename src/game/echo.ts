/**
 * The order the plate is echoing, and the run it belongs to.
 *
 * An echo is view state, but it outlives a click by a few seconds — long enough to be on screen when
 * the player starts a new outbreak or resumes a save. Kept in the app alone, the last order of the
 * old run drew its ripple over the new one. The echo therefore carries its owner: the plate asks for
 * the echo *of this run*, and a run the echo was not raised on gets nothing, whichever path replaced
 * the run.
 *
 * `settleEcho` is id-checked for the other race: the timer of an earlier echo must not clear a newer
 * one that was raised while it was pending.
 *
 * The module imports nothing, so the state machine is testable on its own.
 */
export interface MapEcho {
  id: number;
  /** The country the order was aimed at; null for an order that spends on the whole world. */
  regionId: string | null;
  label: string;
  detail: string;
  tone: "cure" | "ops";
}

export interface EchoState<Owner = unknown> {
  /** The last id handed out, so a raise never repeats one. */
  seq: number;
  active: MapEcho | null;
  /** The run the active echo was raised on. */
  owner: Owner | null;
}

export const noEcho: EchoState<never> = { seq: 0, active: null, owner: null };

/** Raise an echo for one run, replacing whatever was showing. */
export function raiseEcho<Owner>(
  state: EchoState<Owner>,
  owner: Owner,
  echo: Omit<MapEcho, "id">,
): EchoState<Owner> {
  const seq = state.seq + 1;
  return { seq, active: { ...echo, id: seq }, owner };
}

/** What the plate may draw: the active echo, and only on the run it was raised on. */
export function echoFor<Owner>(state: EchoState<Owner>, run: Owner | null): MapEcho | null {
  if (!run || state.owner !== run) return null;
  return state.active;
}

/** The timer's answer. A stale id leaves a newer echo alone. */
export function settleEcho<Owner>(state: EchoState<Owner>, id: number): EchoState<Owner> {
  if (!state.active || state.active.id !== id) return state;
  return { ...state, active: null, owner: null };
}
