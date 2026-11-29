import { DIFFICULTIES, PATHOGENS } from "./evolution";
import { readManifesto } from "./manifesto";
import { startGame, stepDay } from "./sim";
import type { StartConfig } from "./sim";
import type { GameState } from "./types";

/**
 * Dev entry for a reproducible run, so a UI state can be reviewed, screenshotted
 * or argued about without playing to it first:
 *
 *   ?seed=7&day=60&origin=usa&pathogen=bacteria&difficulty=brutal
 *
 * `seed` is the only required parameter. The run is fast-forwarded `day` days
 * and left paused, so two people looking at the same link see the same screen.
 * Add `play=1` to keep it running.
 *
 * `day` is not capped: a run can outlast any number a share link would guess, and the replay stops on
 * its own ending, so naming a later day lands on that ending instead of on a cut-off screen. The 500
 * cap this used to carry cut exactly those cards: a cure won on day 1341 (brutal fungus, westafrica,
 * seed 3) reopened as a live run on day 500, with the victory nowhere in the link.
 */
export interface Fixture {
  config: StartConfig;
  day: number;
  paused: boolean;
}

/**
 * Play a fixture to the day it names. Both the app and the replay test go through
 * here, so a URL cannot mean one thing on screen and another in the suite.
 */
export function replayFixture(fixture: Fixture): GameState {
  const st = startGame(fixture.config);
  for (let i = 0; i < fixture.day && st.phase === "playing"; i++) stepDay(st);
  return st;
}

export function readFixture(search: string): Fixture | null {
  const params = new URLSearchParams(search);
  const seed = params.get("seed");
  if (seed === null) return null;

  const pathogen = params.get("pathogen") ?? "";
  const difficulty = params.get("difficulty") ?? "";
  const day = Number(params.get("day") ?? 0);
  const genes = (params.get("genes") ?? "")
    .split(",")
    .map((g) => g.trim())
    .filter(Boolean);

  // "12.5,180" — an opponent's dead share and the day they reached it.
  const beat = (params.get("beat") ?? "").split(",").map(Number);
  const challenge =
    beat.length === 2 && beat.every((n) => Number.isFinite(n))
      ? { deadPct: beat[0], day: Math.round(beat[1]) }
      : undefined;

  return {
    config: {
      diseaseName: params.get("name") || "FIXTURE",
      pathogen: (pathogen in PATHOGENS ? pathogen : "bacteria") as StartConfig["pathogen"],
      difficulty: (difficulty in DIFFICULTIES ? difficulty : "normal") as StartConfig["difficulty"],
      // `usa` is a region id (`regions.ts`); `startGame` throws on anything else, so a typo in a
      // shared link fails loudly instead of quietly playing the first region.
      origin: params.get("origin") || "usa",
      seed: Number(seed) || 1,
      genes,
      scenario: params.get("scenario") ?? undefined,
      // The side is part of the run, so it travels in the link like everything else.
      mode: params.get("mode") === "cure" ? "cure" : "pathogen",
      // The opponent travels in the link like the side does: `titan=1` is a real, replayable run,
      // and a link without it is the calibrated baseline the screenshots and sweeps use.
      titan: params.get("titan") === "1",
      // A fixture is a run somebody is looking at, so its field samples are on the map; the sweeps call
      // `startGame` directly and never set this.
      live: true,
      // A fake-news story is part of the run's rules, so it travels in the link with everything else:
      // `readManifesto` drops ids it does not know instead of letting a typo invent a run.
      manifesto: readManifesto({
        topic: params.get("topic"),
        motive: params.get("motive"),
        blame: params.get("blame"),
      }),
      challenge,
    },
    // The loop below stops at the phase change, so a day past the ending costs nothing extra and a day
    // far past it cannot run away; only the lower bound and the whole number need enforcing.
    day: Number.isFinite(day) ? Math.max(0, Math.floor(day)) : 0,
    paused: params.get("play") === null,
  };
}

/**
 * The inverse of readFixture: a link that rebuilds this exact run. Used for the
 * "copy replay link" action and for challenge links, so shares always describe a
 * state the app can actually reproduce.
 */
export function fixtureSearch(
  config: StartConfig,
  opts: { day?: number; play?: boolean; beat?: { deadPct: number; day: number } } = {},
): string {
  const params = new URLSearchParams();
  if (config.seed !== undefined) params.set("seed", String(config.seed));
  params.set("origin", config.origin);
  params.set("pathogen", config.pathogen);
  params.set("difficulty", config.difficulty);
  params.set("name", config.diseaseName);
  if (config.genes?.length) params.set("genes", config.genes.join(","));
  if (config.scenario && config.scenario !== "standard") params.set("scenario", config.scenario);
  if (config.mode === "cure") params.set("mode", "cure");
  if (config.titan) params.set("titan", "1");
  if (config.scenario === "fakenews" && config.manifesto) {
    params.set("topic", config.manifesto.topic);
    params.set("motive", config.manifesto.motive);
    params.set("blame", config.manifesto.blame);
  }
  const beat = opts.beat ?? config.challenge;
  if (beat) params.set("beat", `${beat.deadPct.toFixed(2)},${Math.round(beat.day)}`);
  if (opts.day !== undefined) params.set("day", String(opts.day));
  if (opts.play) params.set("play", "1");
  return `?${params.toString()}`;
}

/** The config a live run was started from, for sharing. */
export function configOf(st: GameState): StartConfig {
  return {
    diseaseName: st.diseaseName,
    pathogen: st.pathogen,
    difficulty: st.difficulty,
    origin: st.origin,
    genes: st.genes,
    scenario: st.scenario,
    mode: st.mode,
    manifesto: st.manifesto,
    challenge: st.challenge ?? undefined,
    titan: st.titan ? true : undefined,
    live: st.live,
  };
}
