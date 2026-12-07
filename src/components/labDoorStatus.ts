import { NODES, isClosedOn, nodeCost } from "../game/evolution";
import { isLocked, slotCapacity } from "../game/sim";
import type { GameState } from "../game/types";

/**
 * Why the laboratory door has something behind it. The rail already draws a copper halo when a
 * trait is affordable; the same reading also names the reason, so the player does not have to open
 * the page to find out whether the visit pays.
 *
 * Two states matter, and they never fire together: a culture that landed today or yesterday (the
 * genome changed under the player), and a free slot with enough DNA for the cheapest trait the run
 * can actually buy. `labDoorLabel` keeps the two doors — the rail's and the theatre card's — on one
 * wording, and the price rule is the dossier's own (`isLocked`, `isClosedOn`, `nodeCost`), so door
 * and bench cannot disagree.
 */
export type LabDoorStatus = "mutation" | "ready" | null;

export function labDoorStatus(st: GameState): LabDoorStatus {
  // A door with a free dish and DNA behind it still reads READY; only a full matrix is busy enough
  // to say nothing.
  if (st.mode !== "pathogen" || st.phase !== "playing") return null;
  if (st.cultures.length >= slotCapacity(st)) return null;
  // A landing is news for the day it happens and the day after; after that the door is a door.
  if (st.lastCulture && st.day - st.lastCulture.day <= 1) return "mutation";
  const dna = Math.floor(st.dna);
  const growing = new Set((st.cultures ?? []).map((culture) => culture.nodeId));
  const affordable = NODES.some(
    (n) =>
      !st.purchased[n.id] &&
      !growing.has(n.id) &&
      !isClosedOn(n, st.difficulty) &&
      !isLocked(st, n) &&
      dna >= nodeCost(n, st.pathogen, st.purchased, st.taxScope),
  );
  return affordable ? "ready" : null;
}

export function labDoorLabel(status: Exclude<LabDoorStatus, null>): string {
  return status === "mutation" ? "MUTATION READY" : "READY TO EVOLVE";
}
