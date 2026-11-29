// The calibration table, in one place.
//
// This used to live in the header of `walkover-sweep.mjs` and again in the comments of `sim.ts` and
// `evolution.ts`, and the copies drifted: `sim.ts` still quoted brutal virus at 93.8/94.5 (+0.8) and
// normal fungus at 56.5/55.8 long after both columns had been trimmed to 89.8/92.8 (+3.0) and
// 49.8/51.3. Every tuning decision is read against these numbers, so a stale copy is worse than no
// copy. `TABLE` is the target, `MEASURED` is the record of what the shipped build does; the sweeps
// import `TABLE` instead of restating it, and the comments point here.
//
// Two references, because one is not enough. `TABLE` is the intent, measured on `precise` (spend the
// moment DNA lands); `PLAY` is the level a deliberate player reaches, measured on `cadence` (one
// purchase per sitting). They differ by up to ten points on one cell, so a level claim without its arm
// is ambiguous. Neither is a difficulty specification: both are tripwires that say which column moved.
//
// `GATE` is not a third reference for the game: it is the level of the arm `npm run balance` plays, and
// it exists so that sweep's exit code can be measured against calibration instead of against a clean
// sweep. It is gene-free and single-origin because that arm is, which is why it is not read as a level
// of the game — `TABLE` and `PLAY` are, with the loadout the player has.
//
// Both are measured under the shipped rule: `cureMode` defaults to `priority` (each region's own outbreak
// funds research, at a 0.4 floor until the world notices) with `RESEARCH.base` 0.0015. `--cure=global` is
// the flat capacity stock they were measured under before that re-calibration, at the old 0.0006.
//
// The `human-limited` rows that `MEASURED` records are a sensitivity arm, not a verdict: its lapse is
// unfitted (`HUMAN_LIMITS` in `./balance.mjs`), and on brutal bacteria and virus that profile beats
// `precise` even at lapse 0, because the cadence — not the lapse — is what moves it. That is also why
// the skill's rule of setting targets only from human-limited runs cannot be applied yet: the profile
// is not measurable until a person's play is, while both policy arms are fully specified here.

/**
 * The calibration target, precise arm, with the reference gene loadout (`REFERENCE_GENES`), under the
 * shipped priority cure: the level the cure-side decisions are priced against, not a description of the
 * build. The numbers did not move when the cure rule did — the brake was re-derived to land back on them
 * (`RESEARCH.base` 0.0006 → 0.0015), and moving the target with the rule would make that claim untestable.
 * `MEASURED` records where the shipped build lands instead: 72.8 / 58.0 / 53.8 and 94.5 / 88.8 / 94.5, worst
 * cell 2.0 points low.
 *
 * It is not a gene-free intent set either: an earlier build was measured without genes at 63.5 / 59.0 /
 * 48.8 and 91.5 / 88.5 / 94.8, and the reference loadout is worth up to ten points on normal bacteria.
 */
export const REFERENCE_GENES = ["atp", "teracyte", "aerocyte", "aquacyte"];

export const TABLE = {
  normal: { bacteria: 73.5, virus: 59.5, fungus: 55.8 },
  brutal: { bacteria: 95.3, virus: 89.8, fungus: 95.3 },
};

/**
 * What the shipped build actually does, pooled over two origins at 200 seeds each (400 runs a cell),
 * precise / human-limited, with the reference gene loadout. Recorded at the constants in `evolution.ts`,
 * `sim.ts` and `genes.ts` as of the last calibration round, which is the round that shipped the priority
 * cure (`cureMode` default) and `RESEARCH.base` 0.0015. Reproduce with
 *
 *   npm run balance:gap -- --difficulty=normal,brutal --origins=westafrica,usa --seeds=200 \
 *     --genes=atp,teracyte,aerocyte,aquacyte
 *
 * (`balance:walkover` prints the same levels per single origin with `--genes` passed the same way.)
 *
 * and pool the two counts; a single-origin run is not this number (the origins differ by several
 * points) and should not be compared against it as if it were.
 *
 * The second origin was written down as `eastasia` for several rounds. There is no such region: the
 * simulation falls back to the first region for an unknown id, so those runs were `usa`. The counts
 * are unchanged — this is a relabel, found by the survey over all 34 origins — and `startGame` now
 * throws on an unknown origin so it cannot happen again.
 */
export const MEASURED = {
  origins: ["westafrica", "usa"],
  seedsPerOrigin: 200,
  genes: ["atp", "teracyte", "aerocyte", "aquacyte"],
  rows: {
    normal: {
      bacteria: { precise: 72.8, human: 59.5 },
      virus: { precise: 58.0, human: 50.0 },
      fungus: { precise: 53.8, human: 60.8 },
    },
    brutal: {
      bacteria: { precise: 94.5, human: 97.0 },
      virus: { precise: 88.8, human: 93.8 },
      fungus: { precise: 94.5, human: 89.0 },
    },
  },
};

/**
 * The origin survey: every start region, normal and then brutal, 30 seeds, both profiles, level
 * against `TABLE`.
 * The levels scatter with a standard deviation over origins of 10.1 / 9.7 / 10.8 points (bacteria /
 * virus / fungus), where sampling alone at 30 seeds predicts 8.9 / 9.1 / 9.1. So a start is worth
 * roughly 5 points of true spread — real, and smaller than the difficulty columns it sits under.
 *
 * On normal no cell is 0/30 or 30/30: the range is 23.3% (china, fungus) to 86.7% (andes, bacteria), so
 * no start is unwinnable or a walkover at this resolution. The rows worth acting on are the ones where all
 * three pathogens agree, because a single cell carries ~9 points of noise: greenland led the survey at
 * +12.9 points on average and southafrica trailed it at -12.7.
 *
 * Raised to 200 seeds, both shrink to the edge of noise and neither is worth a region change:
 *
 *   greenland    +3.0 / -5.0 / +7.7   (+1.9 average, and the virus cell changes sign)
 *   southafrica  -6.5 / -3.5 / -2.3   (-4.1 average, about two standard errors from zero)
 *
 * So greenland's "easy on all three" was sampling and southafrica's hardness survives at a third of
 * its size. Rerun with the survey command plus `--seeds=200 --difficulty=normal --fixes=baseline`. A
 * region change needs a start whose three cells agree at 200 seeds, which is neither of these.
 *
 * Brutal, same seeds over the same 34 starts, has no start spread to speak of: the levels scatter with
 * a standard deviation over origins of 5.3 / 4.7 / 3.1 points against 5.2 / 5.5 / 3.6 from sampling
 * alone at 30 seeds, so a start is worth nothing measurable there. The mean delta over the 34 starts is
 * -0.9 / +1.6 / +1.2, close to the two-origin pool (94.0 / 89.8 / 96.8) and to the targets, and ten
 * starts put at least one cell at 30/30 — that is the ceiling being reached, not a region effect, and
 * it is why the spread vanishes: on brutal the plan wins or loses almost everywhere.
 *
 * What brutal does carry is the direction of the profile gap: human-limited beats precise on bacteria
 * at 29 of 34 starts (+7.6 points on average) and on virus at 22 (+4.9), and loses on fungus at 30 of
 * 34 (-6.1). No single start resolves a gap of that size on 30 seeds, but the sign across starts is
 * not noise on bacteria and fungus (one-sided p = 2e-5 and 3e-3 by a sign test) and virus is borderline
 * at 22 of 34 (p = 0.05). It matches the paired 200-seed rows on westafrica and usa, so it is the
 * columns, not the map: buying late pays where the cure race is fast and costs on the column whose
 * plan wants everything early.
 *
 * This survey is also how the second origin was found: `--origin=eastasia` had been measuring `usa`,
 * because the simulation fell back to the first region for an id it does not know (`startGame` throws
 * on one now).
 */

/**
 * The playable level: what a deliberate player reaches — one purchase per sitting, nothing missed
 * (`cadence`, the arm the profile gap is quoted against). A record like `MEASURED`, not a target:
 * `TABLE` carries the intent and this is what a person who reads the panel and waits for the right
 * trait actually gets. The distance between the two is the finding, so it is published as a gap and
 * not closed by editing either number.
 *
 * Same pool as `MEASURED` (westafrica + usa, 200 seeds each, 400 runs a cell) so the two are read
 * side by side; reproduce both arms and the shipped profile in one run with the `MEASURED` command above,
 * which is the same pool and the same genes at the shipped priority rule:
 *
 *   npm run balance:gap -- --difficulty=normal,brutal --origins=westafrica,usa --seeds=200 \
 *     --genes=atp,teracyte,aerocyte,aquacyte
 */
export const PLAY = {
  normal: { bacteria: 75.0, virus: 55.8, fungus: 61.5 },
  brutal: { bacteria: 97.3, virus: 92.0, fungus: 95.5 },
};

/**
 * The level the balance sweep's own arm reaches: `GOOD_BUILD`, `precise`, no genes, westafrica, the
 * shipped priority cure, 200 seeds a cell. That sweep is a gate (`npm run check`), so it needs a
 * statement of what this configuration does rather than a target it was never tuned to: `TABLE` would
 * be red on it by 13 points on normal bacteria, because `TABLE` is both intentional and recorded with
 * `REFERENCE_GENES`, and neither is what the sweep plays. Every cell here is within ~3 points of the
 * gene-free two-origin pool the reference document prints (58.8 / 59.8 / 47.5 and 93.3 / 87.3 / 95.8),
 * which is the check that a single start is not standing in for the map.
 *
 *   npm run balance:gap -- --difficulty=casual,normal,brutal --origins=westafrica --seeds=200
 *
 * (`precise` column, no `--genes`). Casual wins every seed on all three pathogens — 200/200 there,
 * and every arm on all eight starts in the gap sweep's note in `./balance.mjs` — so its level is 100 and the
 * gate asks for a clean casual sweep, which is that cell's documented result rather than perfectionism.
 */
export const GATE = {
  casual: { bacteria: 100.0, virus: 100.0, fungus: 100.0 },
  normal: { bacteria: 60.5, virus: 59.5, fungus: 44.5 },
  brutal: { bacteria: 92.0, virus: 88.0, fungus: 97.5 },
};

/**
 * The share below which a cell is a regression rather than a calibrated loss: `GATE`'s level less 1.645
 * binomial standard errors on the seeds actually played, a one-sided 95% band. A cell that is merely
 * on the wrong side of the seed draw is not a defect, so the gate is not a claim that a calibrated
 * level is exact.
 *
 * Two consequences worth knowing before quoting a floor. At a level of 100 the spread is zero, so the
 * band is zero and every single seed is required — that is the casual cell's real level. And the band
 * is in points, so it is only as tight as the seed count allows: at five seeds a 60% cell cannot reject
 * itself (the floor falls to 24%), which is why the sweep plays 40 rather than the five it used to.
 */
export const gateFloor = (level, n) => {
  const p = Math.min(1, Math.max(0, level / 100));
  return Math.max(0, p - 1.645 * Math.sqrt((p * (1 - p)) / n)) * 100;
};

/** Signed distance of a measured rate from its `PLAY` level, in points. */
export const playGap = (difficulty, pathogen, rate) => rate - PLAY[difficulty][pathogen];

/** Signed distance of a measured rate from its target, in points. */
export const tableGap = (difficulty, pathogen, rate) => rate - TABLE[difficulty][pathogen];
