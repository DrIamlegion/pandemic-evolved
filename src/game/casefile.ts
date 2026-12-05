import { NODE_BY_ID, activeSynergies } from "./evolution";
import { INSTITUTION_ORDER, INSTITUTIONS, institutionEscalation, type EscalationLevel } from "./institutions";
import { OPERATIONS } from "./ops";
import type { GameState } from "./types";

/**
 * The strain dossier: everything the run has *proved*, gathered in one place and read straight out of
 * the state — no prose is parsed back out of the news, and no number is recomputed differently from
 * the screens that wrote it.
 *
 * Four evidence types, four sources that already exist:
 *
 * - **Specimens** — the mutations that came through the culture dish. Their exhibit numbers are the
 *   same alphabetical numbering the workbench paints on the cells (`[EV-01]`, `[EV-02]`, …), so a
 *   tagged tile always matches a line in the file; one still growing carries the number it will
 *   take, exactly as the selected cell does.
 * - **Synergies** — the pairs that are live, from `activeSynergies`, which is the same call the
 *   dossier makes.
 * - **Countermeasures** — what the institutions have done about it, from `institutionEscalation`.
 * - **Reports** — the news items the simulation itself flagged as a milestone when it created them
 *   (`NewsItem.milestone`), newest first.
 *
 * Pure: it reads the state and allocates nothing the run would notice.
 */
export interface CaseSpecimen {
  /** `EV-01`, matching the tag on the workbench cell. */
  tag: string;
  name: string;
  /** Still in the dish, counting down. */
  growing: boolean;
  /** Days left for a growing specimen, 0 for a banked one. */
  days: number;
}

/** A lab protocol the player ran on a dish, kept after the culture lands. */
export interface CaseProtocol {
  day: number;
  name: string;
  protocol: "ALIGNMENT" | "TITRATION";
}

export interface CaseCountermeasure {
  /** The body's own name, as the rail prints it. */
  institution: string;
  level: EscalationLevel;
  name: string;
  line: string;
  reason: string;
}

export interface CaseReport {
  id: number;
  day: number;
  text: string;
}

/** One order that went through the COVERT OPS console, clean or traced. */
export interface CaseInfiltration {
  day: number;
  /** The operation's own name, as the rail prints it. */
  op: string;
  institution: string;
  verdict: "CLEAN" | "BYPASS";
}

export interface CaseFileData {
  specimens: CaseSpecimen[];
  /** Completed alignment and titration runs, oldest first. */
  protocols: CaseProtocol[];
  growing: number;
  cultured: number;
  synergies: { name: string; line: string }[];
  countermeasures: CaseCountermeasure[];
  infiltrations: CaseInfiltration[];
  reports: CaseReport[];
  /** How many exhibits the file holds, for a count on a closed drawer. */
  total: number;
}

/** How many intercepted reports the file keeps: the recent ones, not the whole bulletin reel. */
export const CASE_REPORTS = 10;

export function caseFile(st: GameState): CaseFileData {
  // The same alphabetical walk the lattice numbers its cells with, so the two cannot disagree.
  const owned = Object.keys(st.purchased)
    .filter((id) => st.purchased[id])
    .sort();

  const specimens: CaseSpecimen[] = [];
  owned.forEach((id, i) => {
    if (!st.incubated[id]) return;
    specimens.push({
      tag: `EV-${String(i + 1).padStart(2, "0")}`,
      name: NODE_BY_ID[id]?.name ?? id,
      growing: false,
      days: 0,
    });
  });
  // Every dish in the matrix is an exhibit still growing; the matrix can hold more than one.
  st.cultures.forEach((culture, index) => {
    specimens.push({
      tag: `EV-${String(owned.length + index + 1).padStart(2, "0")}`,
      name: NODE_BY_ID[culture.nodeId]?.name ?? culture.nodeId,
      growing: true,
      days: culture.daysLeft,
    });
  });
  const growing = specimens.filter((s) => s.growing).length;
  const cultured = specimens.length - growing;
  const protocols: CaseProtocol[] = st.labProtocols.map((r) => ({
    day: r.day,
    name: NODE_BY_ID[r.nodeId]?.name ?? r.nodeId,
    protocol: r.protocol === "align" ? "ALIGNMENT" : "TITRATION",
  }));

  const synergies = activeSynergies(st.purchased, st.incubated, st.mode).map((s) => ({
    name: s.name,
    line: s.line,
  }));

  // Only a pathogen run is fought by the institutions; the world's chair has no casefile to open.
  const countermeasures: CaseCountermeasure[] =
    st.mode === "pathogen"
      ? INSTITUTION_ORDER.map((id) => institutionEscalation(st, id))
          .filter((e) => e.countermeasure !== null)
          .map((e) => ({
            institution: INSTITUTIONS[e.id].name,
            level: e.level,
            name: e.countermeasure ? e.countermeasure.name : "",
            line: e.countermeasure ? e.countermeasure.line : "",
            reason: e.reason,
          }))
      : [];

  // The desk's own flags: the simulation decided which of its events were milestones where it made
  // them, so this is a filter, not a reading of the copy.
  // Every console order the run kept, newest first: the clean breaches and the traced ones. The
  // simulation writes the record where the operation runs, so this is a read, not a second log.
  const infiltrations: CaseInfiltration[] = (st.infiltrations ?? [])
    .map((entry) => ({
      day: entry.day,
      op: OPERATIONS[entry.op as keyof typeof OPERATIONS]?.name ?? entry.op,
      institution: INSTITUTIONS[entry.institution].name,
      verdict: entry.verdict === "clean" ? ("CLEAN" as const) : ("BYPASS" as const),
    }))
    .reverse()
    .slice(0, CASE_REPORTS);

  const reports: CaseReport[] = st.news
    .filter((n) => n.milestone)
    .slice(0, CASE_REPORTS)
    .map((n) => ({ id: n.id, day: n.day, text: n.text }));

  return {
    specimens,
    protocols,
    growing,
    cultured,
    synergies,
    countermeasures,
    infiltrations,
    reports,
    total:
      specimens.length +
      protocols.length +
      synergies.length +
      countermeasures.length +
      infiltrations.length +
      reports.length,
  };
}
