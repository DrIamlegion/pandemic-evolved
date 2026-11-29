import type {
  GameState,
  InstitutionId,
  InstitutionState,
  InstitutionStance,
  NewsTopic,
} from "./types";

/**
 * The three institutions the operations are aimed at, and the only rule that turns their alert into
 * something the sim and the rail both read.
 *
 * The second economy already had a price that remembered how often a trick was used (`opUses`). This
 * is the same idea spent on a body rather than a button: the lab you hacked remembers the hack, and
 * after enough of them it audits its own samples, which is a wall the next hack has to pay to climb.
 * Nothing here reads the clock or the RNG — an alert is a function of the days an institution was
 * hit and the days it was left alone — so a run stays a function of its seed and day count.
 *
 * The balance arms never buy an operation, so every institution sits at alert 0 there and every
 * number in `npm run balance` is untouched.
 */
export const INSTITUTION_ORDER: InstitutionId[] = ["lab", "regulator", "media"];

export interface InstitutionDef {
  id: InstitutionId;
  /** The body's own name, as the rail prints it. */
  name: string;
  /** The word the order prints in front of its target, because the full name does not fit a button. */
  short: string;
  /** The one-time bulletin pushed when this body hardens; fixed copy, no wording is parsed back. */
  hardened: string;
  /** Which footage the desk cuts to for that bulletin. */
  topic: NewsTopic;
}

export const INSTITUTIONS: Record<InstitutionId, InstitutionDef> = {
  lab: {
    id: "lab",
    name: "Research Consortium",
    short: "LAB",
    hardened:
      "The Research Consortium audits its samples end to end: the next hack there costs 35% more.",
    topic: "cure",
  },
  regulator: {
    id: "regulator",
    name: "Global Health Regulator",
    short: "REGULATOR",
    hardened:
      "The Global Health Regulator countersigns every approval twice: the next bribe costs 35% more.",
    topic: "cure",
  },
  media: {
    id: "media",
    name: "World News Network",
    short: "MEDIA",
    hardened:
      "The World News Network opens a fact-check desk: the next bad trial costs 35% more.",
    topic: "detection",
  },
};

/**
 * The dial. One successful operation is a quarter of the way to a hardened body; a quiet day takes a
 * little back. A cooldown of 45 days costs the attacker about thirteen points of alert, so three
 * hacks inside one campaign reach the wall and spreading the four operations across the three bodies
 * keeps every one of them soft — which is the trade the numbers are for.
 */
export const INSTITUTION = {
  /** What one successful operation adds to its target's alert. */
  alertStep: 25,
  /** Alert at which the body stops being an easy mark. */
  hardenAt: 60,
  /** Alert lost per quiet day: slow enough that timing matters, fast enough to recover from. */
  decayPerDay: 0.3,
  /** Days a bought institution stays compromised on the rail. */
  compromisedDays: 6,
  /** What a hardened body adds to the price of the next operation against it. */
  surcharge: 1.35,
} as const;

/** The three bodies at the start of a run: nobody has been bought yet. */
export function freshInstitutions(): Record<InstitutionId, InstitutionState> {
  return Object.fromEntries(
    INSTITUTION_ORDER.map((id) => [
      id,
      { alert: 0, stance: "normal" as InstitutionStance, hitDay: null, warned: false },
    ]),
  ) as Record<InstitutionId, InstitutionState>;
}

/**
 * What each body is doing for the world today, in the rail's words, read from numbers the run
 * already keeps.
 *
 * The stance above answers "how suspicious is this body". This answers "what is it doing right now",
 * and it does so without a field of its own: the lab is judged by `researchCapacity`, the regulator
 * by the pace it signs off (`cure`), the media by `attention`. Whether a body has been bent is on
 * record too — the day its operation last ran is in `st.ops`, and a retracted trial is an entry in
 * `opEffects` with its own end day. So a reading cannot disagree with the meters beside it, and the
 * card needs no state the run does not already carry.
 */
export interface InstitutionReading {
  /** The meter's name in the rail: the number's own word, not the body's. */
  label: string;
  /** 0-100, straight from the run. */
  value: number;
  /** The state that number is in: intact, or still bent by the last operation against this body. */
  note: string;
}

const READING_LABEL: Record<InstitutionId, string> = {
  lab: "RESEARCH",
  regulator: "APPROVAL",
  media: "ATTENTION",
};

/** The operation that bends each body, and therefore the day its meter starts telling a story. */
const BENDER: Record<InstitutionId, string> = { lab: "hack", regulator: "bribe", media: "trial" };

const METER: Record<InstitutionId, (st: GameState) => number> = {
  lab: (st) => st.researchCapacity,
  regulator: (st) => st.cure,
  media: (st) => st.attention * 100,
};

const BENT: Record<InstitutionId, string> = {
  lab: "queue sabotaged",
  regulator: "signatures held",
  media: "sceptical",
};

const INTACT: Record<InstitutionId, string> = {
  lab: "sequencing intact",
  regulator: "signing on time",
  media: "desk quiet",
};

export function institutionReading(st: GameState, id: InstitutionId): InstitutionReading {
  const last = st.ops[BENDER[id]];
  const days = last === undefined ? null : Math.max(0, st.day - last);
  // A trial is the one operation whose mark outlives its own button: it sits in `opEffects` until
  // its day runs out, which is exactly the window the media is sceptical in.
  const trial = id === "media" && st.opEffects.some((e) => e.id === "trial" && st.day < e.until);
  const bent = trial || (days !== null && days < INSTITUTION.compromisedDays);
  return {
    label: READING_LABEL[id],
    value: METER[id](st),
    note: bent ? (days === null ? BENT[id] : `${BENT[id]} ${days}d ago`) : INTACT[id],
  };
}

/**
 * Where an institution stands today. A hardened body outranks a bought one: once its procedures have
 * changed, closing its eyes for a few days does not undo the audit. Compromise is only the window
 * right after a successful operation, which is why it is derived from the day it was hit rather than
 * stored as a countdown.
 */
export function institutionStance(st: GameState, id: InstitutionId): InstitutionStance {
  const inst = st.institutions?.[id];
  if (!inst) return "normal";
  if (inst.alert >= INSTITUTION.hardenAt) return "hardened";
  if (inst.hitDay !== null && st.day - inst.hitDay < INSTITUTION.compromisedDays) return "compromised";
  return "normal";
}

/**
 * Counter-intelligence: what a body *does* once the numbers say it is no longer being fooled.
 *
 * The alert above is the body's memory of being played for a fool; this is the other half of the
 * same picture — the world's attention, the cure programme's progress and the operations that have
 * actually run against this one body. All three are already on the record (`attention`, `cure`,
 * `opUses`, `opEffects`), so an escalation is a reading of the run rather than new state: no clock,
 * no RNG, nothing to keep in step with a save.
 *
 * Three rungs. `NOMINAL` is business as usual. `HEIGHTENED` is a body that has started watching and
 * has put one named measure in place. `LOCKDOWN` is a body that has closed its doors and is running
 * the measure in earnest. The measure is flavour with a reason attached, not a new modifier: the
 * only thing escalation changes about the numbers is what the alert already changed (the 35%
 * surcharge on operations against a hardened body), which is why `npm run balance` cannot see it.
 *
 * Only a pathogen run escalates: the world's chair has no operations to answer, so every body reads
 * `NOMINAL` there and the cure cards are exactly what they were.
 */
export type EscalationLevel = "NOMINAL" | "HEIGHTENED" | "LOCKDOWN";

export interface CountermeasureDef {
  name: string;
  line: string;
}

/** What each body puts in place, per rung. Fixed copy; nothing is parsed back out of it. */
export const COUNTERMEASURES: Record<
  InstitutionId,
  Record<"HEIGHTENED" | "LOCKDOWN", CountermeasureDef>
> = {
  lab: {
    HEIGHTENED: {
      name: "Air-Gapped Servers",
      line: "The sequencing queue comes off the network: sample data no longer travels where a hack can follow it.",
    },
    LOCKDOWN: {
      name: "Chain-of-Custody Audit",
      line: "Every culture is signed twice and re-sequenced from the original stock before it enters the queue.",
    },
  },
  regulator: {
    HEIGHTENED: {
      name: "Emergency Protocol",
      line: "Approvals skip the usual desk and are countersigned in triplicate; nothing is signed on a hunch.",
    },
    LOCKDOWN: {
      name: "Precautionary Recall",
      line: "The regulator recalls the batch, reopens the file and re-reads every trial on the record.",
    },
  },
  media: {
    HEIGHTENED: {
      name: "WHO Fact-Check Taskforce",
      line: "Every claim is checked against the case counts before it airs, and the desk runs the numbers itself.",
    },
    LOCKDOWN: {
      name: "Broadcast Embargo",
      line: "The network pools its footage and shares nothing until the story settles — the outbreak goes quiet on air.",
    },
  },
};

/**
 * The dial. One hack is a quarter of a body's patience; a hot world and a cure that is getting
 * somewhere are the rest. The rungs are set so a careful campaign can stay `NOMINAL` in one body
 * while another is already at `LOCKDOWN`, which is the point of spreading the operations.
 */
export const ESCALATION = {
  /** Score at which a body stops being nominal. */
  heightenAt: 32,
  /** Score at which it closes its doors. */
  lockdownAt: 70,
} as const;

/** What each rung of pressure is worth, per body: where it hurts most is what it watches most. */
const PRESSURE: Record<InstitutionId, { hits: number; attention: number; cure: number }> = {
  lab: { hits: 12, attention: 40, cure: 0.45 },
  regulator: { hits: 12, attention: 35, cure: 0.35 },
  media: { hits: 10, attention: 55, cure: 0.15 },
};

/** The word for an operation against each body, so the reason line can be read at a glance. */
const OP_WORD: Record<InstitutionId, string> = { lab: "hacks", regulator: "bribes", media: "trials" };

export interface InstitutionEscalation {
  id: InstitutionId;
  level: EscalationLevel;
  /** The measure in place, or null while the body is nominal. */
  countermeasure: CountermeasureDef | null;
  /** The pressure the rung was read from, for the card's own explanation. */
  score: number;
  /** One line of numbers: what pushed this body up the ladder. */
  reason: string;
}

export function institutionEscalation(st: GameState, id: InstitutionId): InstitutionEscalation {
  const alert = Math.round(st.institutions?.[id]?.alert ?? 0);
  const hits = st.opUses[BENDER[id]] ?? 0;
  const attention = Math.round(Math.max(0, Math.min(1, st.attention)) * 100);
  const cure = Math.round(st.cure);
  const trial = id === "media" && st.opEffects.some((e) => e.id === "trial" && st.day < e.until);
  const p = PRESSURE[id];
  const score =
    alert + Math.min(3, hits) * p.hits + attention * p.attention + Math.min(100, cure) * p.cure + (trial ? 8 : 0);

  const reason = `${hits} ${OP_WORD[id]} · attention ${attention}% · cure ${cure}%`;
  if (st.mode !== "pathogen") {
    return { id, level: "NOMINAL", countermeasure: null, score, reason };
  }
  const level: EscalationLevel =
    score >= ESCALATION.lockdownAt ? "LOCKDOWN" : score >= ESCALATION.heightenAt ? "HEIGHTENED" : "NOMINAL";
  return {
    id,
    level,
    countermeasure: level === "NOMINAL" ? null : COUNTERMEASURES[id][level],
    score,
    reason,
  };
}

/**
 * Covert infiltration: the interactive half of an operation. `runOperation` in `sim.ts` is the direct
 * order the clock and every sweep use; this is the console a player is handed instead, with three small
 * deterministic protocols — one per body — and two ways out (execute, or bypass and take the trace).
 *
 * The protocols are generated from `seed`, `day`, `institution` and the operation's id, with a local
 * hash and no RNG: the clock's stream is untouched, so `replay.test.mjs` and the calibrated tables see
 * exactly the run they saw before this layer existed. Nothing here reads `Date.now()` either.
 */
export type InfiltrationProtocol = "signal" | "redaction" | "scrub";

/** The three carrier bands a signal node can sit on, as the console names them. */
export type Frequency = "LOW" | "MID" | "HIGH";

export const FREQUENCIES: Frequency[] = ["LOW", "MID", "HIGH"];

/** What a clean execution is worth, and what a trace costs the body. */
export const INFILTRATION = {
  /** Extra effect on top of the operation's own result, as a share of that result. */
  bonus: 0.25,
  /** Alert the clean run erases from the blow the operation already dealt. */
  suppressAlert: 10,
  /** Alert a bypassed or mis-wired console adds to that same body. */
  traceAlert: 10,
  /** How many log lines and trial figures each protocol asks the player to mark. */
  marks: 2,
} as const;

export interface SignalNode {
  id: string;
  label: string;
  /** The carrier the node has to reach, in MHz; the band is what the player has to set. */
  mhz: number;
  /** The band that carrier sits in. */
  target: Frequency;
  /** The band the node starts on: never the target, so there is always something to align. */
  start: Frequency;
}

export interface RedactionLine {
  id: string;
  /** `HH:MM` stamp the audit desk logged it at. */
  stamp: string;
  operator: string;
  text: string;
  /** Set on the two lines the player has to redact. Never printed as a label. */
  suspect: boolean;
}

export interface ScrubRow {
  id: string;
  arm: string;
  enrolled: number;
  deaths: number;
  /** Set on the two figures that cannot be true. Never printed as a label. */
  suspect: boolean;
}

export type InfiltrationChallenge =
  | {
      protocol: "signal";
      institution: InstitutionId;
      title: string;
      brief: string;
      nodes: SignalNode[];
    }
  | {
      protocol: "redaction";
      institution: InstitutionId;
      title: string;
      brief: string;
      marks: number;
      lines: RedactionLine[];
    }
  | {
      protocol: "scrub";
      institution: InstitutionId;
      title: string;
      brief: string;
      marks: number;
      rows: ScrubRow[];
    };

/** The protocol each body is beaten with, and the one line that explains the job. */
export const PROTOCOL_FOR: Record<
  InstitutionId,
  { protocol: InfiltrationProtocol; title: string; brief: string }
> = {
  lab: {
    protocol: "signal",
    title: "SIGNAL ALIGNMENT",
    brief:
      "Three nodes on an air-gapped rack: set each carrier to the band its target sits in. LOW is under 1,000 MHz, MID is 1,000–2,999, HIGH is 3,000 and above.",
  },
  regulator: {
    protocol: "redaction",
    title: "AUDIT REDACTION",
    brief:
      "Five lines from the inspection log; two cannot survive a read. Redact lines stamped outside 09:00–17:00, or signed by an operator who is not on the roster.",
  },
  media: {
    protocol: "scrub",
    title: "DATA SCRUBBING",
    brief:
      "Six arms of the trial table; two death figures are forged. Mask any arm whose deaths exceed its enrolment before the wire goes out.",
  },
};

/** The bands the console's legend names, as one function so the copy and the generator cannot drift. */
export function bandFor(mhz: number): Frequency {
  return mhz < 1000 ? "LOW" : mhz < 3000 ? "MID" : "HIGH";
}

/**
 * A stable draw from the run itself. Same shape as the map's sample hash: seed, day, a key and a salt,
 * no state and no stream, so a challenge is a pure function of the state it is opened in.
 */
function infiltrationRoll(st: GameState, key: string, salt: number): number {
  let h = (st.seed ^ Math.imul(st.day + 1, 0x9e3779b1) ^ salt) >>> 0;
  for (let i = 0; i < key.length; i++) {
    h = Math.imul(h ^ key.charCodeAt(i), 16777619) >>> 0;
    h ^= h >>> 13;
  }
  return (h >>> 0) / 4294967296;
}

const SIGNAL_CARRIERS: Record<Frequency, number[]> = {
  LOW: [420, 680, 915],
  MID: [1240, 1800, 2450],
  HIGH: [3200, 4800, 5800],
};

const SIGNAL_NODES = ["CORE RELAY", "SAMPLE RACK", "ARCHIVE LINK"];

const LOG_LINES = [
  "batch 4C released to sequencing",
  "cold-chain excursion re-logged",
  "culture signed off without a witness",
  "sample 118 re-sequenced from stock",
  "freezer alarm cleared at the rack",
];

/** The audit desk's own operators; a line signed by anyone else is the anomaly. */
export const AUDIT_ROSTER = ["VOSS", "ADEYEMI", "MARSH", "LINDQVIST", "OKAFOR", "REYES"];

const TRIAL_ARMS = [
  "ARM A // PLACEBO",
  "ARM B // LOW DOSE",
  "ARM C // FULL DOSE",
  "ARM D // BOOSTER",
  "ARM E // PAEDIATRIC",
  "ARM F // CONTROL",
];

const ENROLMENTS = [240, 310, 480, 620, 760, 900];

const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * One challenge per body, built from the run and the operation. The two suspects are drawn first and
 * then seeded into the list, so every protocol is solvable and every count is exact.
 */
export function infiltrationChallenge(
  st: GameState,
  institution: InstitutionId,
  op: string,
): InfiltrationChallenge {
  const key = `${institution}:${op}`;
  const meta = PROTOCOL_FOR[institution];

  if (meta.protocol === "signal") {
    // A rotation of the three bands, starting at a seeded offset: every node is a different carrier,
    // so the rack always asks the player to read all three lines instead of setting one band thrice.
    const base = Math.floor(infiltrationRoll(st, `${key}:band`, 3) * 3) % 3;
    const nodes = SIGNAL_NODES.map((label, i) => {
      const target = FREQUENCIES[(base + i) % 3];
      const pool = SIGNAL_CARRIERS[target];
      const mhz = pool[Math.floor(infiltrationRoll(st, `${key}:${i}`, 5) * pool.length) % pool.length];
      const shift = 1 + (Math.floor(infiltrationRoll(st, `${key}:${i}`, 7) * 2) % 2);
      const start = FREQUENCIES[(FREQUENCIES.indexOf(target) + shift) % 3];
      return { id: `node-${i + 1}`, label, mhz, target, start };
    });
    return { protocol: "signal", institution, title: meta.title, brief: meta.brief, nodes };
  }

  if (meta.protocol === "redaction") {
    const marks = INFILTRATION.marks;
    const suspects = new Set<number>();
    let salt = 11;
    while (suspects.size < marks) {
      suspects.add(Math.floor(infiltrationRoll(st, key, salt++) * LOG_LINES.length) % LOG_LINES.length);
    }
    const lines = LOG_LINES.map((text, i) => {
      const suspect = suspects.has(i);
      // The two anomalies show both halves of the rule: one is stamped at 02:xx, the other is signed
      // by a contractor the roster has never heard of. A clean line is inside both.
      const afterHours = suspect && i === Math.min(...suspects);
      const minute = suspect
        ? afterHours
          ? 120 + Math.floor(infiltrationRoll(st, `${key}:${i}`, 13) * 50)
          : 540 + Math.floor(infiltrationRoll(st, `${key}:${i}`, 13) * 470)
        : 540 + Math.floor(infiltrationRoll(st, `${key}:${i}`, 13) * 470);
      const operator = suspect
        ? afterHours
          ? AUDIT_ROSTER[Math.floor(infiltrationRoll(st, `${key}:${i}`, 17) * AUDIT_ROSTER.length) % AUDIT_ROSTER.length]
          : "UNLISTED CONTRACTOR"
        : AUDIT_ROSTER[Math.floor(infiltrationRoll(st, `${key}:${i}`, 17) * AUDIT_ROSTER.length) % AUDIT_ROSTER.length];
      return {
        id: `line-${i + 1}`,
        stamp: `${pad2(Math.floor(minute / 60))}:${pad2(minute % 60)}`,
        operator,
        text,
        suspect,
      };
    });
    return {
      protocol: "redaction",
      institution,
      title: meta.title,
      brief: meta.brief,
      marks,
      lines,
    };
  }

  const marks = INFILTRATION.marks;
  const suspects = new Set<number>();
  let salt = 19;
  while (suspects.size < marks) {
    suspects.add(Math.floor(infiltrationRoll(st, key, salt++) * TRIAL_ARMS.length) % TRIAL_ARMS.length);
  }
  const rows = TRIAL_ARMS.map((arm, i) => {
    const enrolled = ENROLMENTS[Math.floor(infiltrationRoll(st, `${key}:${i}`, 23) * ENROLMENTS.length) % ENROLMENTS.length];
    const deaths = suspects.has(i)
      ? enrolled + 12 + Math.floor(infiltrationRoll(st, `${key}:${i}`, 29) * 40)
      : Math.round(enrolled * (0.02 + infiltrationRoll(st, `${key}:${i}`, 29) * 0.05));
    return { id: `row-${i + 1}`, arm, enrolled, deaths, suspect: suspects.has(i) };
  });
  return { protocol: "scrub", institution, title: meta.title, brief: meta.brief, marks, rows };
}

const expectedIds = (challenge: InfiltrationChallenge): string[] =>
  challenge.protocol === "redaction"
    ? challenge.lines.filter((line) => line.suspect).map((line) => line.id)
    : challenge.protocol === "scrub"
      ? challenge.rows.filter((row) => row.suspect).map((row) => row.id)
      : [];

/**
 * Whether an answer is a clean execution. Signal answers are one band per node in order; the other two
 * are the marked ids. A partial, extra or wrong mark is a sloppy execution, never a throw.
 */
export function resolveInfiltration(
  challenge: InfiltrationChallenge,
  answer: readonly string[],
): boolean {
  if (challenge.protocol === "signal") {
    return (
      answer.length === challenge.nodes.length &&
      challenge.nodes.every((node, i) => answer[i] === node.target)
    );
  }
  const want = expectedIds(challenge).sort();
  const got = [...new Set(answer)].sort();
  return want.length === got.length && want.every((id, i) => id === got[i]);
}

/** The correct answer, for the tests and the console's own auto-focus; never printed. */
export function infiltrationSolution(challenge: InfiltrationChallenge): string[] {
  if (challenge.protocol === "signal") return challenge.nodes.map((node) => node.target);
  return expectedIds(challenge);
}
