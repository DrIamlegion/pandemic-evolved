// The bot behind the balance sweeps. Both sweeps must play the same way, or their
// numbers cannot be compared: one "good build", one rule for when a culture is set.
//
// Two execution profiles are modelled, and every sweep reports which one a row belongs to:
//
//   precise        reads the tree and the DNA total exactly and spends the instant a trait is
//                  affordable. This is the profile for exploit and degenerate-strategy detection —
//                  "can this be broken" — and it is the one the reach/lethality ladders were
//                  measured on. It is not a difficulty estimate: a person does not play like this.
//   human-limited  the same plan with the limits this game's decisions exercise: one trait per
//                  sitting, and one sitting in four not looked at at all. The lapse is a declared
//                  first guess; see HUMAN_LIMITS below for what it costs and which cells it bites.
//
// The gap between those two is quoted against `cadence` — the same one-trait-per-sitting plan with
// nothing missed — because one purchase a day is a strategy in this game rather than a handicap.
//
// Difficulty and pacing verdicts rest on the human-limited rows; the precise rows say what the rules
// allow, not how hard the game is. See `.agents/skills/evaluating-gameplay-balance`.

export const GOOD_BUILD = [
  "t_air1", "t_water1", "t_air2", "t_water2",
  "a_drug1", "a_drug2", "a_hard1", "a_hard2",
  "t_bioaerosol",
  "s_fever", "s_inflammation", "s_anaemia", "s_haemophilia", "s_shock",
  "s_coughing", "s_pneumonia", "s_fibrosis", "s_organfailure",
  "a_env", "a_biofilm", "a_cold1", "a_heat1",
];

export const CLONES = ["c_bank1", "c_bank2", "c_bank3"];

/**
 * The spore line appended to the same build: fungus's signature ability, bought with whatever DNA the
 * plan leaves over, and fired the moment a charge is ready (`fireSpores`). It exists as a separate
 * build because spores are a reach mechanic that costs DNA and a daily charge — appending them to
 * every run would move fungus's whole level and hide the effect it is there to measure.
 */
export const SPORE_BUILD = [...GOOD_BUILD, "a_fungal_spores"];

export const PROFILES = ["precise", "human-limited"];

/**
 * The reference the profile gap is quoted against: the human cadence with nothing missed. It is not in
 * `PROFILES` because it is not a player model — it exists so the lapse can be read on its own. One
 * purchase a day is not a handicap in this game: over eight origins on brutal it beats `precise` by 3.9
 * points on bacteria and 2.7 on virus, so a human-minus-precise gap mixes a strategy with a limit.
 */
export const CADENCE = "cadence";

/**
 * The human limits this game's decisions actually exercise. The game is menu-driven and advances in
 * days, so there is no timing or aim to model. There is also no price uncertainty to model: the
 * panel shows the live cost of every trait, including the complexity surcharge, so a person reads
 * the exact number. What a person does have is one pair of hands and a wandering attention, and
 * that is the whole profile: buy at most one trait per day (never a burst the instant DNA lands),
 * and miss the panel entirely one day in four. Calibrating these needs play reports, which the
 * project has none of yet, so the lapse is a declared first guess rather than a measured fit.
 *
 * Two earlier limits were measured and removed (both under the flat cure clock, before the priority
 * rule shipped). A 6-DNA "stale price" margin took fungus on normal from 55% to 5% on 20 seeds, and a
 * lapse that bought a random affordable trait did the same: the
 * first is contradicted by the panel's live costs, the second is incompetence rather than
 * inattention and compounds through the complexity surcharge. A decision cadence slower than one
 * day was also tried and dropped as dead weight — at one purchase per sitting it bounds the buying
 * rate already, so a separate `decisionDays` knob only means the same thing twice.
 *
 * Every row below is the gene-free configuration: the sweeps carried no genes when they were measured,
 * and the shipped game starts with up to five (`REFERENCE_GENES` in `./table.mjs` has the levels with
 * them). Read this block as the rules-only picture; with genes the human arm even beats precise on
 * normal fungus, which is a gene effect, not a profile one.
 *
 * What this profile must never do is beat the precise one by more than noise. On fungus the gap moves
 * with this number — -3.1 at lapse 0.15 and -16.5 at 0.35 against -8.1 at the shipped value, the same
 * command over the same eight origins with `--pathogens=fungus --difficulty=brutal --lapse=0.15` (or
 * `--lapse=0.35`) — but that curve is one column. Holding the cadence fixed and moving only the lapse,
 * 200 seeds over eight origins (`npm run balance:gap -- --difficulty=normal,brutal`, three arms on the
 * same seeds, paired, both difficulties in one run):
 *
 *   arm                      bacteria   virus   fungus
 *   precise                     90.2     87.3     95.6
 *   cadence (no lapse)          94.1     89.9     96.2   (+3.9 p<0.001 / +2.7 p<0.001 / +0.6 ns)
 *   human, lapse 0.25   shipped 96.4     92.9     88.1   (+2.4 / +2.9 / -8.1 against cadence)
 *
 * The cadence is not a brutal effect. Normal, same run and seeds:
 *
 *   precise                     58.1     57.6     47.8
 *   cadence (no lapse)          68.1     55.4     53.9   (+10.1 p<0.001 / -2.2 p=0.10 / +6.1 p<0.001)
 *   human, lapse 0.25   shipped 58.5     52.6     49.3   (-9.6 p<0.001 / -2.9 p=0.07 / -4.6 p=0.002)
 *
 * So one purchase a day wins on normal too, and by more on bacteria and fungus; the two rules roughly
 * cancel on those two cells (+0.4 and +1.5 human against precise) while the lapse still reads as a
 * handicap against cadence there, which is why the human row reads as a handicap on normal and only on
 * fungus on brutal — the sweep marks that per cell as its VERDICT column. None of it is a difficulty
 * verdict: the cadence moves the level by up to ten points on its own, so levels are read from `TABLE`
 * (precise) and `PLAY` (cadence) in `./table.mjs`, and this row stands beside them as the sensitivity of
 * that level to a guess. Normal virus is the cell whose handicap is not settled against the cadence
 * arm: at 200 the lapse costs -2.9 (p=0.07, `noise`), while human-minus-precise is -5.1 (p=0.002) and
 * human is above precise on 1/8 origins, so the cost shows in that comparison and not in the verdict.
 * The near-zero human-minus-precise on normal bacteria (+0.4, human above precise on 4/8 origins) is
 * two large effects cancelling, not a profile that does nothing: retune either rule and that row moves
 * by ten points.
 *
 * Casual has nothing to say at all. There every arm wins all 200 seeds in every cell, over all eight
 * origins and three pathogens (`--difficulty=casual`, 4,800 runs an arm, zero discordant pairs), so no
 * arm can be told from another, the gap is identically 0.0, and no level can be read: not because the
 * lapse pays, but because nothing in that column can lose. `TABLE` and `PLAY` agree by having no casual
 * row.
 *
 * On brutal the cadence alone beats the reference on two of the three columns and the lapse buys more
 * there; only fungus pays for it. A gap quoted without the lapse is therefore still not a design
 * finding, but on brutal bacteria and virus it is not a measurement of this guess either — no value of
 * this number makes the profile a handicap there, because the one-purchase-a-day rule is what breaks
 * it. The invariant stands (a handicap profile may not beat the reference) and this number does not
 * control it. What is left to the game is the *shape*: normal virus -5.8 (`MEASURED` in `./table.mjs`,
 * the two-origin pool) and brutal fungus -8.1 (the pool above) pay for a missed sitting, while the two
 * brutal columns reward a late build by 2–3 points. Every command cited here is self-contained: a sweep's
 * default difficulty is brutal, so a normal figure names `--difficulty=normal`. Quote a gap with its
 * lapse and its origins, never against a fixed band, and see `evolution.ts` for what each candidate fix
 * for it cost.
 */
export const HUMAN_LIMITS = {
  /** Chance that a sitting is missed entirely: the panel is not looked at, so nothing is bought. */
  lapse: 0.25,
};

/**
 * A policy is a *name* for one rule pair, resolved in one place. It used to be two flags derived at the
 * call site — `policy !== "precise"` for the cadence and `policy === "human-limited"` for the lapse —
 * which failed silently in exactly the two ways this guard now refuses. A caller that passed `"human"`
 * matched neither test and played the cadence arm while its column header said human (that happened,
 * and printed a human−cadence gap of identically 0.0 as if it were a finding). And a `human-limited`
 * run with the lapse at 0 is the cadence arm under a second name, because nothing else distinguishes
 * the two. Both are errors here: an unknown label has no profile to measure, and a human arm that
 * misses nothing is already the `cadence` column.
 *
 * The lapse is read when the function is called, not when it is defined, because both sweeps override
 * `HUMAN_LIMITS.lapse` before playing and the guard has to see the value the run will use.
 */
export function policyRules(policy, lapse = HUMAN_LIMITS.lapse) {
  if (policy === "precise") return { oneADay: false, lapse: 0 };
  if (policy === CADENCE) return { oneADay: true, lapse: 0 };
  if (policy === "human-limited") {
    if (!(lapse > 0)) {
      throw new Error(
        `human-limited at lapse ${lapse} is the cadence arm: set HUMAN_LIMITS.lapse above 0, or play "${CADENCE}"`,
      );
    }
    return { oneADay: true, lapse };
  }
  throw new Error(
    `unknown policy "${policy}": use "precise", "${CADENCE}" or "human-limited" (there is no "human" policy)`,
  );
}

/**
 * How many days a run may take before the harness gives up. The game itself has no limit — it steps
 * while the phase is `playing` — so this must never be small enough to decide a run. It used to be
 * 700, which quietly turned every slow pathogen's unfinished outbreak into a loss: normal fungus sat
 * at 94.4% dead with the cure below 100% when the window closed, was scored as beaten, and the
 * "losses end at the wire" diagnosis that justified two balance rules was really "the window ran
 * out". A run that still hits this limit is returned with `timeout: true` so a sweep can show it
 * instead of hiding it.
 */
export const DAY_LIMIT = 2000;

/** Policy-only random stream, so a human decision never consumes the outbreak's own RNG. */
function policyRng(seed) {
  let s = (seed ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * plan: "none" never buys a culture, "fill" buys one with DNA the build cannot use,
 * "first" buys the bench before the build, "free" gets all three for nothing — the pure effect
 * of the cultures, with the price taken out.
 */
export function play({
  sim,
  evo,
  totalPop,
  difficulty,
  pathogen,
  seed,
  plan = "none",
  origin,
  policy = "precise",
  onDay,
  /** The plan to play. `trait-sweep` uses it to play the build without one trait. */
  build = GOOD_BUILD,
  /** Fire a spore the moment one is ready. Only meaningful with `a_fungal_spores` in the build. */
  fireSpores = false,
  /**
   * The gene loadout the run starts with, exactly as the start screen passes it. Default empty, which
   * is what every table in `table.mjs` was measured at; a sweep that wants the shipped game has to say
   * so, because a run with five genes is a different game from one with none.
   */
  genes = [],
  /**
   * Which purchases the complexity surcharge counts, `global` (shipped) or `section` (Plague Inc.'s
   * geometry). A run is priced under one rule from its first purchase, so the arms are two games,
   * not two ways of scoring one.
   */
  taxScope = "global",
  /**
   * `priority` (shipped) or `global`: whether each region's own outbreak drives its research effort.
   * The harness follows `startGame`'s default, so a sweep that says nothing measures the game; the flat
   * stock every row in this project's earlier notes was measured under is `--cure=global`.
   */
  cureMode = "priority",
}) {
  // Resolved before the game starts, so a mislabelled arm fails instead of measuring: see
  // `policyRules`. The cadence belongs to both human arms; only human-limited also misses sittings, and
  // only it reads the policy stream.
  const { oneADay, lapse } = policyRules(policy);
  // `startGame` throws on an origin id it does not know, so a typo'd `--origin` cannot measure a
  // different map than the row claims.
  const st = sim.startGame({ diseaseName: "Sweep", pathogen, difficulty, origin, genes, taxScope, cureMode });
  st.rng = seed;
  const pick = policyRng(seed);
  // Ready means "the game would take it": the same closure rule `canBuy` uses, so a closed bench
  // never stalls a day, plus the price, the fork rule and the pathogen restriction.
  const ready = (id) => {
    const node = evo.NODE_BY_ID[id];
    if (!node) return false;
    if (node.only && node.only !== st.pathogen) return false;
    return (
      !st.purchased[id] &&
      !evo.isClosedOn(node, difficulty) &&
      evo.nodeCost(node, st.pathogen, st.purchased, st.taxScope) <= st.dna &&
      evo.blockedBy(node, st.purchased).length === 0
    );
  };

  if (plan === "free") {
    const held = st.dna;
    st.dna = 400;
    for (const id of CLONES) sim.buyNode(st, id);
    st.dna = held;
  }

  while (st.phase === "playing" && st.day < DAY_LIMIT) {
    // One purchase per pass, then look again: every trait bought makes the next one dearer, so a
    // price checked before a purchase is stale after it. "first" front-loads the bench, every other
    // plan finishes the build and spends what is left on cultures — that is the "fill" case.
    const clone = plan === "none" ? undefined : CLONES.find(ready);
    let next = (plan === "first" ? clone : undefined) ?? build.find(ready) ?? clone;

    // Attention lapse: the player is watching the map and misses this sitting altogether. It is
    // deliberately not modelled as "buys a different trait": that is incompetence rather than
    // inattention, and because every extra trait raises the complexity surcharge for all the rest,
    // a 15% random-trait lapse took fungus on normal from 55% to 5% on 20 seeds — a harness defect
    // that reads like a difficulty finding. Missing a sitting costs tempo and nothing else.
    if (next && lapse && pick() < lapse) next = undefined;

    const bought = next ? sim.buyNode(st, next) : false;
    // One purchase per sitting for both human arms: the same day does not spend three traits.
    if (!bought || oneADay) {
      // Spores are charges, not DNA: one burst per sitting, and `fireSpore` self-gates on the
      // cooldown and on there being a clean region left.
      if (fireSpores) sim.fireSpore(st);
      sim.stepDay(st);
      // Diagnostics only (`npm run balance:probe`): the run's clock, day by day, for a caller that
      // wants to see where two profiles diverge instead of inferring it from the end state.
      if (onDay) onDay(st);
    }
  }

  const totals = sim.totals(st);
  return {
    win: st.phase === "won",
    timeout: st.phase === "playing",
    profile: policy,
    day: st.day,
    dead: (totals.dead / totalPop) * 100,
    ever: (totals.ever / totalPop) * 100,
    cure: st.cure,
    dna: st.dnaEarned,
    detectedDay: st.detectedDay,
    severity: st.stats.severity,
    clones: CLONES.filter((id) => st.purchased[id]).length,
  };
}

export const mean = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

/** Two-sided normal p for |z|: Abramowitz & Stegun 26.2.17, good to about 7e-8. */
export function twoSidedP(z) {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-x * x);
  return 1 - erf;
}

const LOG_FACTORIAL = [0, 0];
function logFactorial(n) {
  for (let i = LOG_FACTORIAL.length; i <= n; i++) LOG_FACTORIAL[i] = LOG_FACTORIAL[i - 1] + Math.log(i);
  return LOG_FACTORIAL[n];
}

/**
 * Two-sided exact McNemar p: with the seeds held fixed, only the pairs where the two arms disagree
 * carry information, and under the null those are coin flips. The exact binomial is used rather than
 * a normal approximation because a discordant pair count of 10-40 is normal here and the
 * approximation is poor in exactly that range.
 */
export function mcnemarExact(baseOnly, planOnly) {
  const m = baseOnly + planOnly;
  if (m === 0) return 1;
  const k = Math.min(baseOnly, planOnly);
  let tail = 0;
  for (let i = 0; i <= k; i++) {
    tail += Math.exp(logFactorial(m) - logFactorial(i) - logFactorial(m - i) - m * Math.LN2);
  }
  return Math.min(1, 2 * tail);
}

/**
 * The same comparison as `compare`, but paired seed by seed. Both arms are played on the same seeds
 * with the same policy stream, so the seed-to-seed spread is shared and cancels: a difference that is
 * invisible in two independent proportions can be visible here, and a difference that only exists
 * because one arm drew easier seeds disappears. This is the test the sweeps should use; the unpaired
 * version below is kept for rows that only carry counts (a table copied from a log, a pooled
 * two-origin figure).
 */
export function comparePaired(baseOutcomes, planOutcomes) {
  const n = Math.min(baseOutcomes.length, planOutcomes.length);
  let baseOnly = 0;
  let planOnly = 0;
  for (let i = 0; i < n; i++) {
    if (baseOutcomes[i] && !planOutcomes[i]) baseOnly += 1;
    else if (!baseOutcomes[i] && planOutcomes[i]) planOnly += 1;
  }
  const delta = ((planOnly - baseOnly) / n) * 100;
  // Normal interval for a paired difference of proportions: the per-seed difference is in {-1, 0, 1},
  // so its variance is (discordant - net^2 / n) / n^2 and only discordant seeds contribute.
  const variance = baseOnly + planOnly - (planOnly - baseOnly) ** 2 / n;
  const half = 1.96 * (Math.sqrt(Math.max(0, variance)) / n) * 100;
  return {
    delta,
    lo: delta - half,
    hi: delta + half,
    p: mcnemarExact(baseOnly, planOnly),
    paired: true,
    discordant: { baseOnly, planOnly },
  };
}

/**
 * Is the difference between two win shares real, or the same noise twice? Uses the paired test when
 * both rows carry their per-seed `outcomes` (every sweep built on `play()` should), and falls back to
 * a pooled two-proportion test when they only carry { won, n }.
 */
export function compare(base, plan) {
  if (Array.isArray(base.outcomes) && Array.isArray(plan.outcomes)) {
    return comparePaired(base.outcomes, plan.outcomes);
  }
  const p1 = base.won / base.n;
  const p2 = plan.won / plan.n;
  const pooled = (base.won + plan.won) / (base.n + plan.n);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / base.n + 1 / plan.n));
  const delta = (p2 - p1) * 100;
  const half = 1.96 * se * 100;
  return {
    delta,
    lo: delta - half,
    hi: delta + half,
    p: se === 0 ? 1 : Math.min(1, twoSidedP((p2 - p1) / se)),
    paired: false,
  };
}

export const sign = (v) => `${v < 0 ? "-" : "+"}${Math.abs(v).toFixed(1)}`;
export const fmtP = (p) => (p < 0.001 ? "<0.001" : p < 0.01 ? p.toFixed(3) : p.toFixed(2));

/**
 * What a paired human-limited-minus-cadence comparison says about the lapse in that cell: only a lapse
 * that still costs leaves the human row describing the level rather than the one-purchase-a-day rule.
 * The significance gate keeps a small negative at 200 seeds from reading as a verdict. Both sweeps
 * print this, so the two studies use one vocabulary.
 */
export const verdict = (r) => (r.p >= 0.05 ? "noise" : r.delta < 0 ? "handicap" : "pays");

/** The legend both sweeps print beside `verdict`, so the three words mean the same in each. */
export const VERDICT_LEGEND =
  "VERDICT reads human−cadence: handicap = the lapse costs (paired p<0.05), so the row is this cell's\n" +
  "level verdict; pays = the lapse gains; noise = not established on these seeds.";
