import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { DIFFICULTIES, PATHOGENS } from "../game/evolution";
import { GENE_CATEGORY_LABEL, GENE_ORDER, GENE_SLOTS, GENES, toggleGene } from "../game/genes";
import { SCENARIOS, SCENARIO_ORDER } from "../game/scenarios";
import {
  MANIFESTO_BLAMES,
  MANIFESTO_MOTIVES,
  MANIFESTO_TOPICS,
  defaultManifesto,
  manifestoFx,
} from "../game/manifesto";
import { REGIONS, REGION_BY_ID } from "../game/regions";
import { dailyLabel, dailyPlan } from "../game/daily";
import type { DailyPlan } from "../game/daily";
import {
  TOTAL_MEDALS,
  difficultyUnlocked,
  loadProgress,
  medalCount,
  medalKey,
  pathogenUnlocked,
  scenarioUnlocked,
} from "../game/progress";
import { BrandLogo } from "./BrandLogo";
import { APP_VERSION, DISCORD_INVITE_URL } from "../config";
import { UpdateBanner } from "./UpdateBanner";
import { AudioToggle } from "./AudioToggle";
import { MapView } from "./MapView";
import { clearRun, loadCareer, loadRun, parseSeed } from "../game/storage";
import type { StartConfig } from "../game/sim";
import type {
  DifficultyId,
  GameMode,
  GameState,
  GeneId,
  Manifesto,
  PathogenId,
  ScenarioId,
} from "../game/types";

const PATHOGEN_ORDER: PathogenId[] = ["bacteria", "virus", "fungus"];
const DIFFICULTY_ORDER: DifficultyId[] = ["casual", "normal", "brutal"];
const QUICK_ORIGINS: Array<{ id: string; label: string }> = [
  { id: "india", label: "India" },
  { id: "china", label: "China" },
  { id: "northafrica", label: "N. Africa" },
  { id: "usa", label: "USA" },
  { id: "brazil", label: "Brazil" },
];
const DEFAULT_QUICK_ORIGIN = "india";
// The list beside the map answers the same question the map does. It is the only picker that
// survives a tab where MapLibre never starts (no WebGL, a blocked worker, a cold tile server),
// so a run can always be begun instead of the start button staying disabled forever.
const CONTINENT_ORDER = [...new Set(REGIONS.map((region) => region.continent))];

/**
 * The setup the begin button hands the app. It lives outside the button so the suite can start a
 * run from the same values the button would, instead of a second copy of this shape that drifts
 * from it — the origin list has to be a real way into a run, not only a way into a form.
 */
export function beginConfig(setup: {
  name: string;
  pathogen: PathogenId;
  difficulty: DifficultyId;
  origin: string;
  genes: GeneId[];
  scenario: ScenarioId;
  seed: number | undefined;
  mode: GameMode;
  manifesto: Manifesto;
}): StartConfig {
  return {
    diseaseName: setup.name,
    pathogen: setup.pathogen,
    difficulty: setup.difficulty,
    origin: setup.origin,
    genes: setup.genes,
    scenario: setup.scenario,
    seed: setup.seed,
    mode: setup.mode,
    manifesto: setup.scenario === "fakenews" ? setup.manifesto : undefined,
  };
}

export function StartScreen({
  onStart,
  onContinue,
  onFieldManual,
  onBugReport,
  focusTitle = false,
}: {
  onStart: (cfg: StartConfig) => void;
  /** Resume the run the last session left behind; it is paused on arrival. */
  onContinue?: (saved: GameState) => void;
  /** The header's field manual trigger; the `?` key is handled by the app. */
  onFieldManual?: () => void;
  /** The field report, opened from the sticky foot so the header keeps its one line. */
  onBugReport?: () => void;
  /** Set when a finished run restarts, so the keyboard lands on the setup. */
  focusTitle?: boolean;
}) {
  const progress = loadProgress();
  // Read once on arrival: this screen is the only place that offers a resume, and the run it names is
  // exactly the one the tab last wrote. The career record is read with it for the service strip.
  const [saved, setSaved] = useState<GameState | null>(() => loadRun());
  const [career] = useState(() => loadCareer());
  const [masteryOpen, setMasteryOpen] = useState(false);
  const earnedMedals = medalCount(progress);
  const titleRef = useRef<HTMLHeadingElement>(null);

  // Arriving here from "New outbreak" would otherwise drop focus on the body;
  // the setup screen takes it, the same way the laboratory and the result card do.
  useEffect(() => {
    if (focusTitle) titleRef.current?.focus();
  }, [focusTitle]);
  const [pathogen, setPathogen] = useState<PathogenId>("bacteria");
  const [difficulty, setDifficulty] = useState<DifficultyId>("normal");
  const [mode, setMode] = useState<GameMode>("pathogen");
  const [name, setName] = useState("Novel Pathogen");
  const [origin, setOrigin] = useState<string | null>(null);
  const [scenario, setScenario] = useState<ScenarioId>("standard");
  const [manifesto, setManifesto] = useState<Manifesto>(defaultManifesto);
  const [genes, setGenes] = useState<GeneId[]>([]);
  // The world can be random, today's shared seed, or a whole number the player types. `daily` is the
  // mode; the input is the custom seed. A typed seed that is not a number disables the start instead
  // of quietly falling back to a random world.
  const [daily, setDaily] = useState(false);
  const [seedInput, setSeedInput] = useState("");
  // Today's community run comes from the bot's own formula, and a digest is async: the plan lands
  // once on arrival and the quick-select button waits for it instead of inventing a local seed.
  const [plan, setPlan] = useState<DailyPlan | null>(null);
  useEffect(() => {
    let live = true;
    dailyPlan()
      .then((next) => {
        if (live) setPlan(next);
      })
      .catch(() => {
        // Keep the daily button disabled rather than surfacing an unhandled rejection.
      });
    return () => {
      live = false;
    };
  }, []);
  const customSeed = parseSeed(seedInput);
  const badSeed = seedInput.trim() !== "" && customSeed === null;
  const seed = customSeed ?? (daily ? plan?.seed : undefined);
  const story = manifestoFx(manifesto);

  const slotsLeft = GENE_SLOTS - genes.length;

  return (
    <div className="start">
      {/* The run the last session left behind. It is the first thing on the page because losing it is
          the one mistake the setup screen cannot undo: continuing is one click, starting over is the
          second button, and the autosave is cleared either way. */}
      {saved && (
        <div className="save-banner" role="region" aria-label="Saved run">
          <div className="sb-copy">
            <span className="sb-kicker">AUTOSAVE // RUN IN PROGRESS</span>
            <span className="sb-line">
              <b>{saved.diseaseName}</b>
              <span className="sb-sep" aria-hidden="true">
                ·
              </span>
              {PATHOGENS[saved.pathogen].name}
              <span className="sb-sep" aria-hidden="true">
                ·
              </span>
              {saved.mode === "cure" ? "CURE" : "PATHOGEN"} SEAT
              <span className="sb-sep" aria-hidden="true">
                ·
              </span>
              DAY {saved.day}
              <span className="sb-sep" aria-hidden="true">
                ·
              </span>
              {REGION_BY_ID[saved.origin]?.name ?? saved.origin}
            </span>
          </div>
          <div className="sb-actions">
            <button
              type="button"
              className="sb-continue"
              onClick={() => onContinue?.(saved)}
              disabled={!onContinue}
            >
              CONTINUE SAVED RUN
            </button>
            <button
              type="button"
              className="sb-new"
              onClick={() => {
                clearRun();
                setSaved(null);
                titleRef.current?.focus();
              }}
            >
              NEW OUTBREAK
            </button>
          </div>
        </div>
      )}
      <div className="start-stage">
        <div className="setup-panel">
          <div className="start-head">
            <div className="start-top">
              {/* The kicker keeps the row to itself: the mark now rides in the lockup below, at
                  38px, where it stamps the wordmark instead of hovering as a 15px dot. */}
              <div className="start-kicker">OUTBREAK COMMAND</div>
              <div className="start-tools">
                <AudioToggle variant="start" />
                {onFieldManual && (
                  <button
                    type="button"
                    className="start-manual"
                    aria-haspopup="dialog"
                    title="Field manual (?)"
                    onClick={onFieldManual}
                  >
                    FIELD MANUAL <b>?</b>
                  </button>
                )}
              </div>
            </div>
            {/* One lockup: the badge left of the wordmark. 38px is the size at which the hexagon
                still reads as a hexagon, and the 424px panel has the width beside the title. */}
            <div className="start-lockup">
              <BrandLogo size={38} />
              <h1 className="start-title" tabIndex={-1} ref={titleRef}>
                PANDEMIC<span>EVOLVED</span>
              </h1>
            </div>
            <p className="start-tag">
              {mode === "cure"
                ? "You are the world. Fund the response, vaccinate the living and hold the line."
                : "You are the disease. Evolve, spread, and outlast the cure."}
            </p>
          </div>

          {/* One-click entry: new players can jump straight in with Quick Start, or join today's
              shared community run via Daily Seed, without filling out every form field first. */}
          <div className="quick-launch">
            <button
              type="button"
              className={`quick-start-btn${mode === "cure" ? " is-cure" : ""}`}
              disabled={badSeed}
              onClick={() =>
                onStart(
                  beginConfig({
                    name,
                    pathogen,
                    difficulty,
                    origin: origin ?? DEFAULT_QUICK_ORIGIN,
                    genes,
                    scenario,
                    seed,
                    mode,
                    manifesto,
                  }),
                )
              }
              title={`Launch immediately in ${REGION_BY_ID[origin ?? DEFAULT_QUICK_ORIGIN].name}`}
            >
              <span className="quick-start-play" aria-hidden="true">
                ▶
              </span>
              {mode === "cure" ? "QUICK RESPONSE" : "QUICK START"}
              <span className="quick-start-sub">
                {REGION_BY_ID[origin ?? DEFAULT_QUICK_ORIGIN].name}
              </span>
            </button>
          </div>

          {/* One click on the bot's own run: the seed, pathogen, difficulty and patient zero the
              `#📅-daily-seed` post names, so the community plays the same world instead of a
              nearby one. It starts as an outbreak because that is the chair the bot's link opens. */}
          <div className="daily-run">
            <button
              type="button"
              className="daily-run-btn"
              disabled={!plan}
              onClick={() =>
                plan &&
                onStart(
                  beginConfig({
                    name,
                    pathogen: plan.pathogen,
                    difficulty: plan.difficulty,
                    origin: plan.origin,
                    genes,
                    scenario,
                    seed: plan.seed,
                    mode: "pathogen",
                    manifesto,
                  }),
                )
              }
              title={
                plan
                  ? `Today's run: seed ${plan.seed}, ${PATHOGENS[plan.pathogen].name} in ${REGION_BY_ID[plan.origin].name}`
                  : "Today's seed is being derived"
              }
            >
              <span className="daily-run-play" aria-hidden="true">
                ▶
              </span>
              DAILY SEED
            </button>
            <span className="daily-run-meta">
              {plan
                ? `#${plan.seed} · ${PATHOGENS[plan.pathogen].name} · ${
                    DIFFICULTIES[plan.difficulty].name
                  } · ${REGION_BY_ID[plan.origin].name}`
                : "TODAY'S WORLD · SYNCING"}
            </span>
          </div>

          {/* The record is for returning players: hiding an all-zero strip on arrival keeps the
              first impression focused on launching a run instead of reading empty stats. */}
          {career.runs > 0 && (
            <div className="sr-strip" aria-label="Service record">
              <span className="sr-tag">SERVICE RECORD</span>
              <span className="sr-cell">
                <b>{career.runs}</b> RUNS
              </span>
              <span className="sr-cell">
                <b>{career.wins}</b> WINS
              </span>
              <span className="sr-cell">
                <b>{career.losses}</b> LOST
              </span>
              <span className="sr-cell">
                <b>{career.bestDay === null ? "—" : career.bestDay}</b> BEST DAY
              </span>
              <span className="sr-seats">
                OUTBREAK {career.seats.pathogen.wins}/{career.seats.pathogen.runs} · RESPONSE{" "}
                {career.seats.cure.wins}/{career.seats.cure.runs}
              </span>
            </div>
          )}

          {/* BSL-4 Mastery Dossier: gives every player a concrete 18-medal finish line across
              both chairs (Pathogen & Cure), all three pathogens, and all three difficulties. */}
          <div className="mastery-box">
            <button
              type="button"
              className="mastery-toggle"
              aria-expanded={masteryOpen}
              onClick={() => setMasteryOpen((open) => !open)}
            >
              <span className="mastery-kicker">BSL-4 MASTERY</span>
              <span className="mastery-count">
                <b>{earnedMedals}</b> / {TOTAL_MEDALS} MEDALS
              </span>
              <span className="mastery-caret" aria-hidden="true">
                {masteryOpen ? "▴" : "▾"}
              </span>
            </button>
            {masteryOpen && (
              <div className="mastery-grid" role="region" aria-label="Mastery completion grid">
                {(["pathogen", "cure"] as GameMode[]).map((chair) => (
                  <div key={chair} className="mastery-chair">
                    <div className={`mastery-chair-title is-${chair}`}>
                      {chair === "pathogen" ? "OUTBREAK CHAIR" : "RESPONSE CHAIR"}
                    </div>
                    <div className="mastery-table">
                      <span className="mt-head" />
                      {DIFFICULTY_ORDER.map((d) => (
                        <span key={d} className="mt-head">
                          {DIFFICULTIES[d].name.slice(0, 3).toUpperCase()}
                        </span>
                      ))}
                      {PATHOGEN_ORDER.map((p) => (
                        <div key={p} className="mt-row">
                          <span className="mt-label">{PATHOGENS[p].name}</span>
                          {DIFFICULTY_ORDER.map((d) => {
                            const has = Boolean(progress.medals[medalKey(chair, p, d)]);
                            return (
                              <span
                                key={d}
                                className={`mt-cell${has ? ` is-earned is-${chair}` : ""}`}
                                title={`${chair === "pathogen" ? "Pathogen" : "Cure"} · ${PATHOGENS[p].name} · ${DIFFICULTIES[d].name}: ${has ? "Completed" : "Not completed"}`}
                              >
                                {has ? "★" : "·"}
                              </span>
                            );
                          })}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="strain">
              Strain designation
            </label>
            <input
              id="strain"
              className="field-input"
              value={name}
              maxLength={22}
              spellCheck={false}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          {/* The chair comes first: what you are is the one choice that changes every rule below it,
              and it is the only choice with its own accent (copper for the strain, steel for the
              world). Wording is the interface's own; nothing here reads the simulation's prose. */}
          <div className="field">
            <span className="field-label">Side</span>
            <div className="side-pick">
              <button
                type="button"
                className={`side-option${mode === "pathogen" ? " active" : ""}`}
                style={{ "--side": "var(--dna)" } as CSSProperties}
                onClick={() => setMode("pathogen")}
                aria-pressed={mode === "pathogen"}
              >
                <span className="side-role">Outbreak</span>
                <span className="side-name">The pathogen</span>
                <span className="side-desc">Evolve the strain and outrun the programme.</span>
              </button>
              <button
                type="button"
                className={`side-option${mode === "cure" ? " active" : ""}`}
                style={{ "--side": "var(--holo)" } as CSSProperties}
                onClick={() => setMode("cure")}
                aria-pressed={mode === "cure"}
              >
                <span className="side-role">Response</span>
                <span className="side-name">The world</span>
                <span className="side-desc">Fund the labs, vaccinate and close the borders.</span>
              </button>
            </div>
            <p className="field-note">
              {mode === "cure"
                ? "Same outbreak, same seed, other chair: fund the labs, vaccinate countries and close borders while the pathogen evolves on its own."
                : "Evolve the outbreak and outrun the cure programme."}
            </p>
          </div>

          <div className="field">
            <span className="field-label">Pathogen</span>
            <div className="pathogen-list">
              {PATHOGEN_ORDER.map((id) => {
                const p = PATHOGENS[id];
                const active = pathogen === id;
                const unlocked = pathogenUnlocked(progress, id);
                return (
                  <button
                    key={id}
                    type="button"
                    className={`pathogen${active ? " active" : ""}${unlocked ? "" : " locked"}`}
                    style={{ "--pc": p.color } as CSSProperties}
                    onClick={() => unlocked && setPathogen(id)}
                    disabled={!unlocked}
                    title={unlocked ? p.tagline : "Win with the previous pathogen to unlock"}
                  >
                    <span className="pathogen-dot" />
                    <span className="pathogen-body">
                      <span className="pathogen-top">
                        <b>{p.name}</b>
                        <i>{unlocked ? p.tagline : "LOCKED"}</i>
                      </span>
                      <span className="pathogen-desc">
                        {unlocked ? p.description : `Win a run as ${PATHOGEN_ORDER[PATHOGEN_ORDER.indexOf(id) - 1]} to unlock.`}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="field">
            <span className="field-label">Difficulty</span>
            <div className="choice-row">
              {DIFFICULTY_ORDER.map((id) => {
                const unlocked = difficultyUnlocked(progress, id);
                return (
                  <button
                    key={id}
                    type="button"
                    className={`choice-card${difficulty === id ? " active" : ""}${unlocked ? "" : " locked"}`}
                    onClick={() => unlocked && setDifficulty(id)}
                    disabled={!unlocked}
                    title={unlocked ? undefined : "Win a run above Casual to unlock Brutal"}
                  >
                    <span className="choice-name">{DIFFICULTIES[id].name}</span>
                  </button>
                );
              })}
            </div>
            <p className="field-note">
              {mode === "cure" ? DIFFICULTIES[difficulty].cureBlurb : DIFFICULTIES[difficulty].blurb}
            </p>
          </div>

          <div className="field">
            <span className="field-label">Scenario</span>
            <div className="scenario-row">
              {SCENARIO_ORDER.map((id) => {
                const unlocked = scenarioUnlocked(progress, id);
                return (
                  <button
                    key={id}
                    type="button"
                    className={`scenario-pill${scenario === id ? " active" : ""}${unlocked ? "" : " locked"}`}
                    onClick={() => unlocked && setScenario(id)}
                    disabled={!unlocked}
                    title={unlocked ? SCENARIOS[id].blurb : "Win a run to unlock scenarios"}
                  >
                    {SCENARIOS[id].name}
                  </button>
                );
              })}
            </div>
            <p className="field-note">{SCENARIOS[scenario].blurb}</p>
          </div>

          {scenario === "fakenews" && (
            <div className="field">
              <span className="field-label">
                The story <i className="gene-slots">spread {story.virality} · belief {story.plausibility}</i>
              </span>
              <div className="scenario-row">
                {MANIFESTO_TOPICS.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={`scenario-pill${manifesto.topic === o.id ? " active" : ""}`}
                    title={o.blurb}
                    onClick={() => setManifesto({ ...manifesto, topic: o.id })}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              <div className="scenario-row">
                {MANIFESTO_MOTIVES.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={`scenario-pill${manifesto.motive === o.id ? " active" : ""}`}
                    title={o.blurb}
                    onClick={() => setManifesto({ ...manifesto, motive: o.id })}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              <div className="scenario-row">
                {MANIFESTO_BLAMES.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className={`scenario-pill${manifesto.blame === o.id ? " active" : ""}`}
                    title={o.blurb}
                    onClick={() => setManifesto({ ...manifesto, blame: o.id })}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              <p className="field-note">
                The world notices the outbreak {story.detection}× later and the cure runs{" "}
                {story.cureSpeed}× its normal speed. The story stays in the link if you share it.
              </p>
            </div>
          )}

          <div className="field">
            <span className="field-label">
              Genes <i className="gene-slots">{slotsLeft} of {GENE_SLOTS} slots free</i>
            </span>
            <div className="gene-grid">
              {GENE_ORDER.map((id) => {
                const g = GENES[id];
                const active = genes.includes(id);
                const full = slotsLeft === 0 && !active;
                return (
                  <button
                    key={id}
                    type="button"
                    className={`gene${active ? " active" : ""}`}
                    onClick={() => setGenes((cur) => toggleGene(cur, id))}
                    disabled={full}
                    title={g.desc}
                    aria-pressed={active}
                  >
                    <span className="gene-cat">{GENE_CATEGORY_LABEL[g.category]}</span>
                    <span className="gene-name">{g.name}</span>
                  </button>
                );
              })}
            </div>
            <p className="field-note">
              Genes are carried for the whole run and stay in the link if you share it.
            </p>
          </div>

          <div className="field">
            <span className="field-label">World seed</span>
            <div className="diff-row seed-row">
              <button
                type="button"
                className={`diff-pill${!daily && customSeed === null ? " active" : ""}`}
                onClick={() => {
                  setDaily(false);
                  setSeedInput("");
                }}
              >
                Random
              </button>
              <button
                type="button"
                className={`diff-pill${daily ? " active" : ""}`}
                onClick={() => {
                  setDaily(true);
                  setSeedInput("");
                }}
                title="The same world for everyone who starts today; a shared link reproduces it."
              >
                Daily · {dailyLabel()}
              </button>
              <input
                className={`field-input seed-input${badSeed ? " is-bad" : ""}`}
                inputMode="numeric"
                autoComplete="off"
                spellCheck={false}
                maxLength={9}
                placeholder="Custom seed"
                aria-label="Custom seed (optional)"
                aria-invalid={badSeed}
                value={seedInput}
                onChange={(e) => {
                  setSeedInput(e.target.value);
                  setDaily(false);
                }}
              />
            </div>
            <p className="field-note">
              {badSeed
                ? "A seed is a whole number from 1 to 999,999,999."
                : seed === undefined
                  ? "Every outbreak draws its own world, or type a seed to replay a known one."
                  : `Seed ${seed} — the link carries it, so the same world can be replayed.`}
            </p>
          </div>

          <div className="setup-actions">
            {/* The list sits in the sticky footer with the begin button: it is the origin picker
                that still works when the map cannot start, so it must never be scrolled away. */}
            <div className="field origin-field">
              <span className="field-label">Origin country</span>
              <div className="origin-chips" role="group" aria-label="Suggested origins">
                {QUICK_ORIGINS.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    className={`origin-chip${origin === id ? " active" : ""}`}
                    aria-pressed={origin === id}
                    title={REGION_BY_ID[id].name}
                    onClick={() => setOrigin(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <select
                className="field-input origin-select"
                aria-label="Origin country"
                value={origin ?? ""}
                onChange={(event) => setOrigin(event.target.value || null)}
              >
                <option value="">Choose a country…</option>
                {CONTINENT_ORDER.map((continent) => (
                  <optgroup key={continent} label={continent}>
                    {REGIONS.filter((region) => region.continent === continent).map((region) => (
                      <option key={region.id} value={region.id}>
                        {region.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <p className="field-note">
                {origin
                  ? `${REGION_BY_ID[origin].name} is patient zero. Day 1 begins here.`
                  : "Pick the country the outbreak starts in — on the map, or from this list."}
              </p>
            </div>
            <button
              type="button"
              className={`begin-btn${mode === "cure" ? " is-cure" : ""}`}
              disabled={!origin || badSeed}
              onClick={() =>
                origin &&
                onStart(
                  beginConfig({ name, pathogen, difficulty, origin, genes, scenario, seed, mode, manifesto }),
                )
              }
            >
              {origin
                ? `${mode === "cure" ? "Launch Response" : "Begin Outbreak"} in ${
                    REGION_BY_ID[origin].name
                  }`
                : "Select an origin country"}
            </button>
            <p className="field-note">
              Space pauses the clock · keys 1, 2 and 3 change speed mid-game.
            </p>
            {/* The community pair lives in the sticky foot, not the header: the kicker row is
                already full at 424px, and this is where a player lands when something is wrong. */}
            <div className="start-community">
              <a
                className="start-manual is-link"
                href={DISCORD_INVITE_URL}
                target="_blank"
                rel="noreferrer noopener"
                title="Join the Discord community"
              >
                DISCORD ↗
              </a>
              {onBugReport && (
                <button
                  type="button"
                  className="start-manual"
                  onClick={onBugReport}
                  title="Report a bug"
                  aria-haspopup="dialog"
                >
                  REPORT BUG
                </button>
              )}
              <span className="start-version" title="Build">
                {APP_VERSION}
              </span>
              <UpdateBanner />
              <span className="mobile-beta" title="The touch HUD and full-screen PWA are in public beta">
                MOBILE BETA
              </span>
            </div>
          </div>
        </div>

        <div className="setup-map">
          {/* The list and the plate are one choice: the country picked below is handed to the map
              as its preview, so it rings and the camera walks there instead of the list being a
              form field beside a map that only answers a pointer. */}
          <MapView
            states={null}
            selected={null}
            origin={origin}
            preview={origin}
            mode="setup"
            onSelect={setOrigin}
          />
          <div className={`origin-hint${origin ? " is-picked" : " is-prompt"}`}>
            {origin ? (
              <>
                <span>
                  Origin: <b>{REGION_BY_ID[origin].name}</b>
                </span>
                <button
                  type="button"
                  className={`origin-go-btn${mode === "cure" ? " is-cure" : ""}`}
                  disabled={badSeed}
                  onClick={() =>
                    onStart(
                      beginConfig({ name, pathogen, difficulty, origin, genes, scenario, seed, mode, manifesto }),
                    )
                  }
                >
                  ▶ {mode === "cure" ? "LAUNCH RESPONSE" : "BEGIN OUTBREAK"}
                </button>
              </>
            ) : (
              <>
                <b>STEP 1</b> · Click any country on the map — or press <b>Quick Start</b>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
