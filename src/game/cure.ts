import { REGION_BY_ID } from "./regions";
import type { DifficultyId, GameState } from "./types";

/**
 * The cure side of the same outbreak. Every lever moves a number `stepDay` already reads — research
 * capacity, a region's immunity, its border — so the world plays the simulation that is already
 * running instead of a second one written for it. What limits the player is money, and the money is
 * a function of a world that is still alive to pay it.
 */
export type CureActionId = "lab" | "rollout" | "lockdown";

/**
 * The purse and the prices, in millions. They are one object so a sweep can move them together and the
 * code that reads them cannot drift from the numbers this was priced with; what each one is worth is
 * measured in `scripts/cure-sweep.mjs` (`npm run balance:cure`), whose header carries the table.
 *
 * `income` is per day, before the survivors' share scales it down: the labs are funded by the people
 * still alive to be taxed. `rolloutShare` is one country's share of people a single purchase protects.
 *
 * Measured since the world's clock became a funded programme (`CURE_WORLD` and `ERADICATION` below),
 * 24 runs a cell over both origins with the disease played by `autoEvolve`, day cap 2000:
 *
 *   `income` at 0.6 is a shoulder for the answer and a dial for the tempo. On normal bacteria the labs
 *   and vaccination arms are 24/24 at 0.3, 0.6 and 1.2 alike (p=1.00); the purse shows in moves and
 *   days instead — 9.1 moves at 0.3 against 32.6 at 1.2, and the same win thirteen days sooner. Below
 *   0.6 the programme is a queue of single purchases rather than a choice; above it the queue empties
 *   before the outbreak is decided.
 *   `rolloutShare` at 0.15 is what makes vaccination an arm rather than decoration. At the shipped 0.03
 *   of the old mode it held brutal bacteria at 17% and virus at 0% (only fungus was slow enough to
 *   cure); 0.12 reached 88% on bacteria, 0.15 96%, with fungus at 24/24 throughout. The step is the
 *   point: a dose has to buy enough of a country to change its outbreak, and 3% never did.
 *   the prices stay $6/$5/$4. They decide tempo and how much protection the budget can buy, not the
 *   outcome: ×0.5, ×1 and ×2 are all 24/24 on normal bacteria (p=1.00), but ×2 wins vaccination at 80%
 *   dead with 14.6 moves where ×0.5 does it at 0% dead with 67 moves.
 *
 * The purse is no longer a cure that funds itself: with `idle` — zero moves — every cell is a loss, on
 * every chair and every pathogen, and it settles inside 652 days (`BURNOUT`). It used to win casual
 * outright and 20 of 24 brutal fungus seeds. Funded, all three arms win every cell, and no row reaches
 * the 2000-day cap:
 *
 *   difficulty  idle   labs   vaccinate  mixed
 *   casual      0/24   24/24  24/24      24/24
 *   normal      0/24   24/24  24/24      24/24
 *   brutal      0/24   24/24  24/24      24/24
 *
 * (The sweep's header carries the days and the dead toll of every cell: the chairs separate on cost,
 * not on the answer — casual stops the wave at 0–11% dead, brutal pays 41% for vaccination on fungus
 * and 89% for `mixed` on virus.)
 *
 * `latePush` is what keeps the quiet endgame from being a wait. It moves the cells that end by cure and
 * leaves the endings alone: the long funded tails are brutal vaccination (1068 days on fungus, 928 on
 * bacteria), and the single hand-run the rule was written for — seed 7, casual fungus, `usa` — reached
 * 75% on day 387 and needed 139 more days to finish before the push closed it 54 days after the same
 * milestone.
 */
export const CURE = {
  income: 0.6,
  labCapacity: 10,
  rolloutShare: 0.15,
  /**
   * The last mile. `priorityFactor` reads an outbreak, so a world that has buried its healthy population
   * falls back to the floor and grinds: the seed-7 casual fungus run reached 75% on day 387 and needed 139
   * more days of a clock nothing was pushing. Once the cure exists and cases are rare, the programme is
   * no longer racing a wave but hunting the last ones — the same stock goes `boost` times as far as the
   * wave disappears, which is the shape of every real endgame (case-finding and ring vaccination are
   * cheap when there are few cases). Both gates matter: `afterCure` keeps the early race untouched, and
   * `share` keeps the boost off a young outbreak that merely has few cases so far. 0.08 at 4 is where the
   * same run's tail went from 133 days to 54; 0.05 at 3 (83 days) and 0.05 at 4 (73) were measured first.
   */
  latePush: { afterCure: 75, share: 0.08, boost: 4 },
};

/**
 * The world's own clock in a cure run. `DIFFICULTIES` labels the disease — that is what the start
 * screen asks for — but the response is the other chair, and reading one row for both scrambled the
 * seat: casual was where the world lost every cell (its cure ran 7× slower than the outbreak it was
 * chasing) and brutal where it won five of nine on the disease's own tempo.
 *
 * `casual → normal`: the outbreak still spreads and mutates at casual's pace, but the world believes
 * the reports on normal's schedule and its labs start at normal's rate, so the player gets the days
 * they need to act at all.
 * `brutal → casual`: the outbreak keeps brutal's aggression — spread, the burial cap, the cure
 * resistance — but a world that funds nothing researches at casual's rate, so `idle` no longer ends
 * the run on its own. Labs close the gap: each one purchased restores a share of brutal's own
 * programme, and `labsToOwn` of them restore it entirely.
 *
 * Measured, 24 runs a cell, every policy against `idle` (`scripts/cure-sweep.mjs`). Before it, casual
 * was the hardest chair (0% in every cell, the disease collapsing the world at day 200–306 before a move
 * was affordable) and brutal the easiest (`idle` won every bacteria and fungus cell at day 320–420).
 * With it the funded arms win every cell on every chair and the chairs separate on cost: casual stops
 * the wave at 0–11% dead, brutal pays 41% (vaccination on fungus) to 89% (`mixed` on virus) for the
 * same win, and `idle` loses every cell everywhere.
 */
export const CURE_WORLD = {
  response: { casual: "normal", normal: "normal", brutal: "casual" } as Record<DifficultyId, DifficultyId>,
  /** Funded laboratories that bring the clock up to the difficulty's own `cure.speed`. */
  labsToOwn: 8,
  /**
   * What the world's own programme is worth before the budget has spent a million. A stock of capacity
   * is not a programme: an unfunded clock runs at this share of its rate, which is what makes doing
   * nothing a loss instead of a slow win. It reads `GameState.responseSpent`, not the lab count, because
   * a dose or a closed border is also money the world committed — gated on laboratories, the vaccination
   * arm lost its research and fell to 25% on brutal bacteria with seventeen runs at the cap. At 0.15 the
   * fungus `idle` rows still cured 100% by day 1418; 0.05 is where the clock no longer answers a wave
   * the world never funded.
   */
  passiveShare: 0.05,
};

/**
 * The world's first failure, for the runs that would otherwise never resolve: a response that never
 * funded anything, with the wave already past this share of the dead. Waiting is not a strategy — a
 * world that buried a quarter of itself without spending a million has failed, whatever the outbreak
 * does next, and without the rule those runs sat at 43% dead and 0.002% ill on day 2000, unresolved by
 * any of the other endings (the ill-share gate of `ERADICATION` never opened, because the survivors were
 * not immune: the wave stopped for the world's own reasons, not for theirs). It fires on
 * `responseSpent === 0` alone, which every lever falsifies, so it only ever ends `idle`. Measured in
 * `scripts/cure-sweep.mjs`: 0/24 in all eighteen cells, 195–652 days, every one of them at 25% dead.
 */
export const BURNOUT = { deadShare: 0.25 };

/**
 * The world's second ending, for the runs that would otherwise never resolve: the outbreak is over
 * when nobody is left ill and enough of the living are immune that it cannot start again — either
 * because they recovered or because they were vaccinated. The shares are of the whole population
 * (ill) and of the survivors (immune), so the dead are not asked to be immune.
 *
 * The ending is epidemiological on purpose: a world that burned through the outbreak and is left
 * immune has ended it. A research floor (`cure >= 60`) was measured and rejected — it reads better on
 * a burn-out, but it delays every legitimate ending until the programme catches up, and the brutal
 * vaccination arm went from 12/12 to 9/12 with three runs still playing at the day cap. A dead-share
 * guard fails the other way: it takes the brutal `mixed` win (89% dead) as well as the burn-out it was
 * aimed at. It is also what gives the vaccination arm its ending: on casual fungus the same policy used
 * to sit unresolved at day 2000 with the cure at 34%, and now closes at day 283.
 *
 * It also has to be the world's own ending: `sim.ts` requires `responseSpent > 0`. A wave that burned
 * out because nobody answered is not an eradication — that is `BURNOUT` below, and before the gate the
 * `idle` rows won 24/24 on casual bacteria at 92% dead and 54% cure, which is the one thing the seat
 * may not want. Measured in `scripts/cure-sweep.mjs`; the funded arms keep their wins (brutal `mixed`
 * on virus eradicates 21 of 24 at 89% dead, brutal vaccination 24/24 on virus at 81%).
 */
export const ERADICATION = { infectedShare: 0.001, immuneShare: 0.6 };

export interface CureAction {
  id: CureActionId;
  name: string;
  /** Millions. */
  cost: number;
  /** One line, shown as the button's tooltip. */
  desc: string;
  /** Set when the action needs a country picked on the map. */
  needsRegion?: boolean;
  run: (st: GameState, regionId: string | null) => void;
}

export const CURE_ACTIONS: Record<CureActionId, CureAction> = {
  lab: {
    id: "lab",
    name: "Fund the labs",
    cost: 6,
    desc: `Sequencing, trial sites and staff: research capacity rises by ${CURE.labCapacity} points, and the programme runs at the pace the budget paid for.`,
    run: (st) => {
      st.researchCapacity = Math.min(100, st.researchCapacity + CURE.labCapacity);
      // Counted apart from the stock: the stock drifts up on its own, so only a purchase can say the
      // player paid for the clock (`CURE_WORLD.labsToOwn`).
      st.labs += 1;
    },
  },
  rollout: {
    id: "rollout",
    name: "Vaccinate",
    cost: 5,
    needsRegion: true,
    // Read off the constant: the card said "three percent" for a round after the value moved, which is
    // exactly the drift the one-object rule is for.
    desc: `Pick a country first: ${Math.round(CURE.rolloutShare * 100)} percent of its people are protected before the wave gets there.`,
    run: (st, regionId) => {
      const def = regionId ? REGION_BY_ID[regionId] : null;
      const r = regionId ? st.regions[regionId] : null;
      if (!def || !r) return;
      // Doses go to people who are not already protected *and not already ill*: the ill still die of
      // an infection they had before the needle, so counting them here made `immune` climb past the
      // living population and made an eradicated ending read true on a world that was 94% dead.
      const alive = Math.max(0, def.pop - r.dead - r.immune - r.infected);
      r.immune += Math.min(alive, def.pop * CURE.rolloutShare);
    },
  },
  lockdown: {
    id: "lockdown",
    name: "Close the borders",
    cost: 4,
    needsRegion: true,
    desc: "Pick a country first: its airports and ports shut today, and the travel window with them.",
    run: (st, regionId) => {
      const r = regionId ? st.regions[regionId] : null;
      if (!r) return;
      r.bordersClosed = true;
      r.alert = 100;
    },
  },
};

export const CURE_ORDER: CureActionId[] = ["lab", "rollout", "lockdown"];

/** Why the button is unavailable, or null when it can run. */
export function cureBlocked(
  st: GameState,
  id: CureActionId,
  regionId?: string | null,
): string | null {
  if (CURE_ACTIONS[id].needsRegion && !regionId) return "Pick a country on the map first";
  const cost = CURE_ACTIONS[id].cost;
  if (st.budget < cost) return `Needs $${cost}m`;
  return null;
}
