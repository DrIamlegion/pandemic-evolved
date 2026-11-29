import { manifestoFx } from "./manifesto";
import type { Manifesto, ScenarioDef, ScenarioFx, ScenarioId } from "./types";

/** Scenario multipliers resolved against a run: every factor defaults to 1. */
export function emptyScenarioFx(): ScenarioFx {
  return { cureSpeed: 1, detection: 1, air: 1, water: 1, cold: 0, heat: 0 };
}

/**
 * A scenario is a rule change, not a difficulty: it makes some strategies better
 * and others worse without simply raising every number. Because it is only data
 * in the run config, every scenario is also a shareable URL.
 */
export const SCENARIOS: Record<ScenarioId, ScenarioDef> = {
  standard: {
    id: "standard",
    name: "Standard",
    blurb: "The world as it is.",
    fx: {},
  },
  frozen: {
    id: "frozen",
    name: "Frozen World",
    blurb: "A new ice age. The cure programme is slower and the cold is home ground.",
    fx: { cureSpeed: 0.82, cold: 3, heat: -1 },
  },
  antivax: {
    id: "antivax",
    name: "Anti-Vax",
    blurb: "Faith in vaccination has collapsed. The world notices late and researches slowly.",
    fx: { cureSpeed: 0.6, detection: 1.35 },
  },
  // A different shape from `antivax`, which is late and slow: here the world argues about whether the
  // outbreak is real, so it notices very late, and once the evidence is undeniable the programme runs
  // faster than usual. The scenario is data only; the flavour it needs is the rumour/archive pair the
  // news desk prints in this run (see `pushRumour` in `sim.ts`).
  fakenews: {
    id: "fakenews",
    name: "Fake News",
    blurb:
      "The story spreads faster than the evidence. The world argues about whether it is real, so it notices late — but once it stops arguing, the cure moves fast.",
    fx: { detection: 2.2, cureSpeed: 1.25 },
  },
  sealed: {
    id: "sealed",
    name: "Sealed Borders",
    blurb: "Governments close the airports on day one. Nothing spreads by air or sea easily.",
    fx: { air: 0.4, water: 0.55 },
  },
  heatwave: {
    id: "heatwave",
    name: "Heatwave",
    blurb: "The planet has warmed. Hot regions are fertile ground; the cold ones are not.",
    fx: { heat: 3, cold: -1 },
  },
};

export const SCENARIO_ORDER: ScenarioId[] = [
  "standard",
  "frozen",
  "antivax",
  "fakenews",
  "sealed",
  "heatwave",
];

export function scenarioFx(id: ScenarioId | undefined, manifesto?: Manifesto): ScenarioFx {
  const def = (id && SCENARIOS[id]) || SCENARIOS.standard;
  const fx = { ...emptyScenarioFx(), ...(def.fx as Partial<ScenarioFx>) };
  // A fake-news run is built from its story: the manifesto's two counters replace the fixed pair the
  // scenario carries as a fallback, so the pills the player picks are the run's clock.
  if (def.id === "fakenews" && manifesto) {
    const story = manifestoFx(manifesto);
    fx.detection = story.detection;
    fx.cureSpeed = story.cureSpeed;
  }
  return fx;
}
