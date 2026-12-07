import { REGIONS, TOTAL_POP } from "./regions";
import { everInfected } from "./sim";
import type { Totals } from "./sim";
import type { GameMode, GameState } from "./types";

/**
 * Deterministic mid-to-endgame Crisis Dilemmas.
 *
 * Pure module (zero React imports, zero RNG): each dilemma triggers once per live run
 * when clear simulation thresholds are crossed, presenting two strategic trade-offs
 * that act strictly through existing simulation state fields.
 */

export interface DilemmaChoice {
  id: "a" | "b";
  label: string;
  summary: string;
  /** Short pro/con effect chips shown on the choice card. */
  effects: Array<{ text: string; tone: "good" | "warn" | "info" }>;
}

export interface CrisisDilemma {
  id: string;
  mode: GameMode;
  kicker: string;
  title: string;
  briefing: string;
  choices: [DilemmaChoice, DilemmaChoice];
  trigger: (st: GameState, totals: Totals) => boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const cleanRegionCount = (st: GameState) =>
  REGIONS.filter((r) => {
    const rs = st.regions[r.id];
    return rs && everInfected(rs) === 0;
  }).length;

const avgEconStrain = (st: GameState) => {
  const list = Object.values(st.regions);
  if (!list.length) return 0;
  return list.reduce((sum, r) => sum + (r.econStrain ?? 0), 0) / list.length;
};

export const CRISIS_DILEMMAS: CrisisDilemma[] = [
  // ----------------------------------------------------------------- pathogen chair
  {
    id: "global-summit",
    mode: "pathogen",
    kicker: "MIDGAME CRISIS // DIPLOMATIC RESPONSE",
    title: "Emergency Global Health Summit",
    briefing:
      "Lead agencies have convened an emergency summit to pool sequencing data and accelerate the cure. Disrupt the summit now, or stay quiet and bank genetic reserves.",
    trigger: (st) => st.detectedDay !== null && st.cure >= 20,
    choices: [
      {
        id: "a",
        label: "Disrupt Summit Data",
        summary: "Inject conflicting surveillance reports to knock back early cure coordination.",
        effects: [
          { text: "−6% Cure Progress", tone: "good" },
          { text: "+18 Lab Alert", tone: "warn" },
        ],
      },
      {
        id: "b",
        label: "Stay Dark & Bank DNA",
        summary: "Let the summit conclude quietly while harvesting fresh genetic headroom.",
        effects: [
          { text: "+8 DNA", tone: "good" },
          { text: "−10% Global Attention", tone: "info" },
        ],
      },
    ],
  },
  {
    id: "supply-bottleneck",
    mode: "pathogen",
    kicker: "MIDGAME CRISIS // LOGISTICS PRESSURE",
    title: "Global Transit Bottleneck",
    briefing:
      "Freight hubs and cold-chain corridors are straining under emergency screening. Lean into covert disruption for operational leverage, or stabilize your culture for extra DNA.",
    trigger: (st, t) => st.cure >= 50 || t.ever / TOTAL_POP >= 0.25,
    choices: [
      {
        id: "a",
        label: "Exploit Supply Strain",
        summary: "Leverage chaotic checkpoints to build covert network credits.",
        effects: [
          { text: "+2 Operation Credits", tone: "good" },
          { text: "+12 Economic Strain", tone: "info" },
        ],
      },
      {
        id: "b",
        label: "Harvest Silent Adaptation",
        summary: "Conserve evolutionary energy and ease regional vigilance.",
        effects: [
          { text: "+10 DNA", tone: "good" },
          { text: "−6 Regional Alert", tone: "info" },
        ],
      },
    ],
  },
  {
    id: "last-bastion-breach",
    mode: "pathogen",
    kicker: "FINAL ACT CRISIS // ENDGAME DECISION",
    title: "Last Bastion Stand-Off",
    briefing:
      "The world is down to its final strongholds and pushing everything into the cure sprint. Spend momentum to break the cure clock, or seed deeper dormant reserves.",
    trigger: (st, t) =>
      st.cure >= 75 || (cleanRegionCount(st) > 0 && cleanRegionCount(st) <= 3 && t.ever >= 100_000_000),
    choices: [
      {
        id: "a",
        label: "Coordinated Cure Setback",
        summary: "Throw everything at stalling the final research sprint.",
        effects: [
          { text: "−10% Cure Progress", tone: "good" },
          { text: "+2 Operation Credits", tone: "good" },
          { text: "+14 Public Fear", tone: "warn" },
        ],
      },
      {
        id: "b",
        label: "Deep Reservoir Reserve",
        summary: "Fortify dormant pockets and bank a final burst of DNA.",
        effects: [
          { text: "+14 DNA", tone: "good" },
          { text: "+18 Dormant Reservoirs", tone: "info" },
        ],
      },
    ],
  },

  // ----------------------------------------------------------------- cure chair
  {
    id: "fast-track-trial",
    mode: "cure",
    kicker: "MIDGAME CRISIS // REGULATORY CALL",
    title: "Fast-Track Phase III Trials",
    briefing:
      "Advisors propose skipping extended safety review to jump the vaccine ahead by weeks. Authorizing it speeds the cure immediately, but public trust will take a hit.",
    trigger: (st) => st.cure >= 25,
    choices: [
      {
        id: "a",
        label: "Authorize Fast-Track",
        summary: "Push the candidate straight into accelerated global trials.",
        effects: [
          { text: "+10% Cure Progress", tone: "good" },
          { text: "+15 Unrest · −10 Compliance", tone: "warn" },
        ],
      },
      {
        id: "b",
        label: "Hold Full Safety Review",
        summary: "Preserve public confidence and unlock emergency donor pledges.",
        effects: [
          { text: "+$12m World Funds", tone: "good" },
          { text: "+8 Compliance", tone: "info" },
        ],
      },
    ],
  },
  {
    id: "emergency-relief",
    mode: "cure",
    kicker: "MIDGAME CRISIS // ECONOMIC PRESSURE",
    title: "Global Relief vs. Lab Surge",
    briefing:
      "Extended lockdowns are straining regional economies and driving street fatigue. Spend treasury reserves to steady compliance, or funnel everything straight into lab capacity.",
    trigger: (st) => avgEconStrain(st) >= 30 || st.day >= 65,
    choices: [
      {
        id: "a",
        label: "Issue Economic Relief",
        summary: "Stabilize closed economies and rebuild public cooperation.",
        effects: [
          { text: "−20 Economic Strain · +12 Compliance", tone: "good" },
          { text: "−$6m World Funds", tone: "warn" },
        ],
      },
      {
        id: "b",
        label: "Surge Lab Capacity",
        summary: "Redirect emergency logistics into sequencing and trial labs.",
        effects: [
          { text: "+10 Research Capacity", tone: "good" },
          { text: "+12 Economic Strain", tone: "warn" },
        ],
      },
    ],
  },
  {
    id: "final-rollout-protocol",
    mode: "cure",
    kicker: "FINAL ACT CRISIS // ERADICATION CALL",
    title: "Final Rollout Protocol",
    briefing:
      "The cure is entering final deployment. Blitz distribution to end the emergency fast, or run a targeted reservoir sweep to prevent an endemic stalemate.",
    trigger: (st) => st.cure >= 75,
    choices: [
      {
        id: "a",
        label: "Blitz Distribution",
        summary: "Prioritize maximum speed to finish the global cure now.",
        effects: [
          { text: "+12% Cure Progress", tone: "good" },
          { text: "+12 Unrest", tone: "warn" },
        ],
      },
      {
        id: "b",
        label: "Targeted Reservoir Sweep",
        summary: "Pair deployment with field sweeps to clear dormant pockets.",
        effects: [
          { text: "−25 Dormant Reservoirs", tone: "good" },
          { text: "+6% Cure Progress", tone: "info" },
        ],
      },
    ],
  },
];

/**
 * Returns the next eligible crisis dilemma for a live run, or `null` if none should fire.
 */
export function nextDilemma(
  st: GameState,
  totals: Totals,
  resolved: ReadonlySet<string>,
): CrisisDilemma | null {
  if (!st.live || st.phase !== "playing") return null;
  for (const d of CRISIS_DILEMMAS) {
    if (d.mode !== st.mode) continue;
    if (resolved.has(d.id)) continue;
    if (d.trigger(st, totals)) return d;
  }
  return null;
}

/**
 * Applies the player's chosen dilemma option cleanly to `GameState` and returns a concise
 * echo summary string for the map feedback strip.
 */
export function resolveDilemma(
  st: GameState,
  dilemmaId: string,
  choiceId: "a" | "b",
): string | null {
  const dilemma = CRISIS_DILEMMAS.find((d) => d.id === dilemmaId);
  if (!dilemma || st.phase !== "playing") return null;

  const regions = Object.values(st.regions);
  const activeRegions = regions.filter((r) => everInfected(r) > 0);
  let echo = "";

  switch (dilemmaId) {
    case "global-summit":
      if (choiceId === "a") {
        st.cure = clamp(st.cure - 6, 0, 100);
        st.institutions.lab.alert = clamp(st.institutions.lab.alert + 18, 0, 100);
        echo = "Cure −6% · Lab alert +18";
      } else {
        st.dna += 8;
        st.dnaEarned += 8;
        st.attention = clamp(st.attention - 0.1, 0, 1);
        echo = "+8 DNA · Attention −10%";
      }
      break;

    case "supply-bottleneck":
      if (choiceId === "a") {
        st.credits += 2;
        for (const r of activeRegions) r.econStrain = clamp((r.econStrain ?? 0) + 12, 0, 100);
        echo = "+2 Credits · Strain +12";
      } else {
        st.dna += 10;
        st.dnaEarned += 10;
        for (const r of regions) r.alert = clamp(r.alert - 6, 0, 100);
        echo = "+10 DNA · Alert −6";
      }
      break;

    case "last-bastion-breach":
      if (choiceId === "a") {
        st.cure = clamp(st.cure - 10, 0, 100);
        st.credits += 2;
        for (const r of activeRegions) r.fear = clamp((r.fear ?? 0) + 14, 0, 100);
        echo = "Cure −10% · +2 Credits";
      } else {
        st.dna += 14;
        st.dnaEarned += 14;
        for (const r of activeRegions) {
          r.dormantReservoir = clamp((r.dormantReservoir ?? 0) + 18, 0, 100);
        }
        echo = "+14 DNA · Reservoirs fortified";
      }
      break;

    case "fast-track-trial":
      if (choiceId === "a") {
        st.cure = clamp(st.cure + 10, 0, 99.5);
        for (const r of activeRegions) {
          r.unrest = clamp((r.unrest ?? 0) + 15, 0, 100);
          r.compliance = clamp((r.compliance ?? 80) - 10, 0, 100);
        }
        echo = "Cure +10% · Unrest +15";
      } else {
        st.budget += 12;
        for (const r of regions) r.compliance = clamp((r.compliance ?? 80) + 8, 0, 100);
        echo = "+$12m Funds · Compliance +8";
      }
      break;

    case "emergency-relief":
      if (choiceId === "a") {
        st.budget = Math.max(0, st.budget - 6);
        for (const r of regions) {
          r.econStrain = clamp((r.econStrain ?? 0) - 20, 0, 100);
          r.compliance = clamp((r.compliance ?? 80) + 12, 0, 100);
        }
        echo = "Strain −20 · Compliance +12";
      } else {
        st.researchCapacity = clamp(st.researchCapacity + 10, 0, 100);
        for (const r of regions) r.econStrain = clamp((r.econStrain ?? 0) + 12, 0, 100);
        echo = "Capacity +10 · Strain +12";
      }
      break;

    case "final-rollout-protocol":
      if (choiceId === "a") {
        st.cure = clamp(st.cure + 12, 0, 99.5);
        for (const r of regions) r.unrest = clamp((r.unrest ?? 0) + 12, 0, 100);
        echo = "Cure +12% · Unrest +12";
      } else {
        st.cure = clamp(st.cure + 6, 0, 99.5);
        for (const r of regions) {
          r.dormantReservoir = clamp((r.dormantReservoir ?? 0) - 25, 0, 100);
        }
        echo = "Reservoirs −25 · Cure +6%";
      }
      break;

    default:
      return null;
  }

  const picked = dilemma.choices.find((c) => c.id === choiceId);
  st.news.unshift({
    id: ++st.seq,
    day: st.day,
    text: `${dilemma.title}: ${picked?.label ?? "Decision executed"} (${echo}).`,
    kind: st.mode === "cure" ? "good" : "warn",
    milestone: true,
  });
  if (st.news.length > 48) st.news.length = 48;

  return echo;
}
