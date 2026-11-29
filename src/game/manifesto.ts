import type { Manifesto, ManifestoBlame, ManifestoMotive, ManifestoTopic } from "./types";

/**
 * A fake-news run starts with a story, and the parts of that story are the run's numbers: a claim
 * that spreads further keeps the world arguing longer (`detection`), and one that survives being
 * checked leaves the cure programme slower (`cureSpeed`). Both are read off two counters, so a
 * builder of nine pills cannot invent a value no one can reason about — the worst story is a run,
 * not a different game.
 *
 * The counters are the same two the genre uses (virality, plausibility); the mapping to our clock is
 * ours, and the defaults are the middle of it: `lab / profit / government` lands on 2.2 and 1.25,
 * which is what the scenario shipped before the builder existed.
 */
export interface ManifestoOption<T extends string> {
  id: T;
  label: string;
  /** What the option is worth, for the player choosing it. */
  blurb: string;
  /** Points of spread: how far the story runs ahead of the evidence. */
  virality: number;
  /** Points of belief: how well the story survives a fact-check. */
  plausibility: number;
  /** The claim itself, printed by the desk; only the topic and blame carry one. */
  claim?: string;
  /** Who is blamed, as it reads in a sentence. */
  who?: string;
}

export const MANIFESTO_TOPICS: ManifestoOption<ManifestoTopic>[] = [
  {
    id: "lab",
    label: "It came from a lab",
    blurb: "Concrete, technical, and it names a culprit nobody outside can check.",
    virality: 2,
    plausibility: 1,
    claim: "the outbreak came out of a laboratory, not a market",
  },
  {
    id: "hoax",
    label: "It is not real",
    blurb: "Travels on its own, and the first body in the street kills it.",
    virality: 2,
    plausibility: 0,
    claim: "there is no outbreak — the counts are inflated for money and control",
  },
  {
    id: "cure",
    label: "The cure is the danger",
    blurb: "Slow to catch on, and it survives every trial that gets published.",
    virality: 1,
    plausibility: 2,
    claim: "the cure hurts people, and the trials are hiding it",
  },
];

export const MANIFESTO_MOTIVES: ManifestoOption<ManifestoMotive>[] = [
  {
    id: "profit",
    label: "Someone is profiting",
    blurb: "A motive everyone already believes, so it needs no evidence.",
    virality: 1,
    plausibility: 1,
  },
  {
    id: "control",
    label: "They want control",
    blurb: "Boring to share, hard to disprove.",
    virality: 1,
    plausibility: 2,
  },
  {
    id: "revenge",
    label: "They did it on purpose",
    blurb: "Outrage spreads fastest and is checked fastest.",
    virality: 2,
    plausibility: 0,
  },
];

export const MANIFESTO_BLAMES: ManifestoOption<ManifestoBlame>[] = [
  { id: "government", label: "The government", blurb: "Close enough to be hated, far enough to be unaccountable.", virality: 1, plausibility: 1, who: "the government" },
  { id: "scientists", label: "The scientists", blurb: "The people who could refute it, blamed first.", virality: 0, plausibility: 2, who: "the scientists" },
  { id: "foreign", label: "A foreign power", blurb: "Nothing binds a story to the facts like a border.", virality: 2, plausibility: 0, who: "a foreign power" },
];

const BASE = { virality: 1, plausibility: 1 };

export function defaultManifesto(): Manifesto {
  return { topic: "lab", motive: "profit", blame: "government" };
}

/** The two counters a story is worth, whatever pills produced it. */
export function manifestoPoints(m: Manifesto): { virality: number; plausibility: number } {
  const pick = <T extends string>(list: ManifestoOption<T>[], id: T) =>
    list.find((o) => o.id === id) ?? list[0];
  const parts = [
    pick(MANIFESTO_TOPICS, m.topic),
    pick(MANIFESTO_MOTIVES, m.motive),
    pick(MANIFESTO_BLAMES, m.blame),
  ];
  return {
    virality: BASE.virality + parts.reduce((n, o) => n + o.virality, 0),
    plausibility: BASE.plausibility + parts.reduce((n, o) => n + o.plausibility, 0),
  };
}

/**
 * What the run reads. Spread of 1-7 keeps the world arguing 1.4-2.6× as long as usual; belief of
 * 1-7 leaves the cure running 1.02-1.48× its normal speed, so a story that is believed everywhere
 * buys the most time and one that is checked at once buys almost none.
 */
export function manifestoFx(m: Manifesto): {
  virality: number;
  plausibility: number;
  detection: number;
  cureSpeed: number;
} {
  const { virality, plausibility } = manifestoPoints(m);
  return {
    virality,
    plausibility,
    detection: Number((1.2 + 0.2 * virality).toFixed(2)),
    cureSpeed: Number((0.95 + 0.075 * plausibility).toFixed(2)),
  };
}

/** The claim as one sentence, for the desk: topic first, the accused last. */
export function manifestoClaim(m: Manifesto): string {
  const topic = MANIFESTO_TOPICS.find((o) => o.id === m.topic) ?? MANIFESTO_TOPICS[0];
  const blame = MANIFESTO_BLAMES.find((o) => o.id === m.blame) ?? MANIFESTO_BLAMES[0];
  return `${topic.claim}; it is ${blame.who}`;
}

/** Every id the fixture link may carry, so a shared URL cannot name a story that does not exist. */
export function readManifesto(raw: {
  topic?: string | null;
  motive?: string | null;
  blame?: string | null;
}): Manifesto | undefined {
  const topic = MANIFESTO_TOPICS.find((o) => o.id === raw.topic);
  const motive = MANIFESTO_MOTIVES.find((o) => o.id === raw.motive);
  const blame = MANIFESTO_BLAMES.find((o) => o.id === raw.blame);
  if (!topic && !motive && !blame) return undefined;
  const fallback = defaultManifesto();
  return {
    topic: topic?.id ?? fallback.topic,
    motive: motive?.id ?? fallback.motive,
    blame: blame?.id ?? fallback.blame,
  };
}
