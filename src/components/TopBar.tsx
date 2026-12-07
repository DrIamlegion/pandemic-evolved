import { DIFFICULTIES, PATHOGENS } from "../game/evolution";
import { gameDate, fmtCount } from "../game/format";
import type { GameState } from "../game/types";
import { detectionRisk } from "../game/sim";
import { DISCORD_INVITE_URL } from "../config";
import { sitrep } from "../game/sitrep";
import { finalActStatus } from "../game/finalAct";
import { AudioToggle } from "./AudioToggle";
import { BrandLogo } from "./BrandLogo";
import { DnaHelix } from "./DnaHelix";
import { HelpTip } from "./HelpTip";
import { READOUT_HELP } from "./readoutHelp";
import type { Totals } from "../game/sim";

interface Props {
  st: GameState;
  totals: Totals;
  speed: number;
  onSpeed: (speed: number) => void;
  layout: "classic" | "open";
  onToggleLayout: () => void;
  /** The field manual, the same card the `?` key opens. */
  onFieldManual?: () => void;
  /** Replay the first-run briefing from step one. */
  onTutorial?: () => void;
  /** The field report, the card the chrome's REPORT BUG chip opens. */
  onBugReport?: () => void;
  /** Collect all pending map DNA awards and field samples in one click. */
  onBankAllDna?: () => void;
}

const SPEED_TITLES = ["Pause (space)", "Normal speed", "Fast", "Fastest"];

/**
 * The instrument bar. Two economies (DNA for what the strain is, money for what the world does), one
 * clock, the toll, the programme — each as a label over a big tabular figure, so a number can be read
 * from across the room. The two switches on the right are segmented groups rather than toggles: the
 * setting that is on is visible next to the one that is not.
 */
export function TopBar({
  st,
  totals,
  speed,
  onSpeed,
  layout,
  onToggleLayout,
  onFieldManual,
  onTutorial,
  onBugReport,
  onBankAllDna,
}: Props) {
  const pathogen = PATHOGENS[st.pathogen];
  const difficulty = DIFFICULTIES[st.difficulty];
  const detected = st.detectedDay !== null;
  const risk = detectionRisk(totals.ever, st.stats.severity, difficulty.detection);
  const curePct = detected ? Math.min(100, st.cure) : Math.min(100, risk * 100);
  const cureText = detected ? `${st.cure.toFixed(1)}%` : `${Math.round(risk * 100)}%`;
  const rep = sitrep(st, totals);
  const finalAct = finalActStatus(st, totals);
  const pendingDna =
    st.mode === "pathogen"
      ? st.bubbles.reduce((s, b) => s + b.amount, 0) +
        st.fieldSamples.reduce((s, f) => s + f.dna, 0)
      : 0;

  return (
    <header className="hud">
      <div className="hud-brand">
        <span className="hud-title">
          <BrandLogo size={20} />
          PANDEMIC EVOLVED
        </span>
        {/* The mode is a status line under the title, not a badge beside it: one dot that breathes,
            one short phrase, and the hairline after the block is the only box it needs. */}
        <span className={`hud-mode ${st.mode === "cure" ? "cure" : "pathogen"}`}>
          <i className="hud-mode-dot" aria-hidden="true" />
          {st.mode === "cure" ? "RESPONSE ACTIVE" : "OUTBREAK ACTIVE"}
        </span>
        {/* The switch lives with the identity, not in the readout row: at 1024 the bar's right-hand
            cluster is already tight, and the brand column has the room under the mode line. The
            community pair rides on that same line — the readout cluster has no room to give, and
            this is the quiet corner the brand block already owns. */}
        <div className="hud-brand-row">
          <AudioToggle variant="hud" />
          {/* The manual moves here from the readout cluster: three quiet links the bar can afford,
              where a fourth chip in the telemetry row squeezed the cure card under the speed keys. */}
          {onFieldManual && (
            <button
              type="button"
              className="hud-brand-link"
              onClick={onFieldManual}
              title="Field manual (?)"
              aria-haspopup="dialog"
            >
              MANUAL
            </button>
          )}
          {onTutorial && (
            <button
              type="button"
              className="hud-brand-link hud-brand-tutorial"
              onClick={onTutorial}
              title="Replay the field briefing"
              aria-haspopup="dialog"
            >
              <span className="hud-tutorial-long">TUTORIAL</span>
              <span className="hud-tutorial-short" aria-hidden="true">
                GUIDE
              </span>
            </button>
          )}
          <a
            className="hud-brand-link"
            href={DISCORD_INVITE_URL}
            target="_blank"
            rel="noreferrer noopener"
            title="Join the Discord community"
          >
            DISCORD
          </a>
          {onBugReport && (
            <button
              type="button"
              className="hud-brand-link"
              onClick={onBugReport}
              title="Report a bug"
              aria-haspopup="dialog"
            >
              BUG
            </button>
          )}
        </div>
      </div>

      <div className="hud-strain">
        <span className="hud-strain-name" style={{ color: pathogen.color }}>
          {st.diseaseName}
        </span>
        <span className="hud-strain-meta">
          {pathogen.name} · {difficulty.name}
          {st.variant.gen > 0 && ` · wave ${st.variant.gen + 1}`}
        </span>
      </div>

      {/* The world's chair spends money instead of DNA, so the currency readout follows the side. */}
      <div className="hud-stats">
        <HelpTip
          className="hud-stat hud-stat-currency"
          text={st.mode === "cure" ? READOUT_HELP.funds : READOUT_HELP.dna}
        >
          {/* The helix is the label. A `DNA` heading over a helix and its number names the resource
              twice in a cell that has room for one; money keeps a heading because it has no glyph. */}
          {st.mode === "cure" && <span className="hud-label">WORLD FUNDS</span>}
          <span
            className="hud-value hud-dna"
            aria-label={st.mode === "cure" ? undefined : `${Math.floor(st.dna)} DNA strands`}
          >
            {st.mode === "cure" ? (
              `$${Math.floor(st.budget)}m`
            ) : (
              <>
                <DnaHelix dna={st.dna} compact />
                {Math.floor(st.dna)}
              </>
            )}
          </span>
        </HelpTip>

        <div className="hud-stat">
          <span className="hud-label">DAY</span>
          {/* The date rides on the number's baseline: metadata on the cell, not a second row. */}
          <span className="hud-day">
            <span className="hud-value">{st.day}</span>
            <span className="hud-sub">{gameDate(st.day)}</span>
          </span>
        </div>

        <HelpTip className="hud-stat" text={READOUT_HELP.infected}>
          <span className="hud-label">INFECTED</span>
          <span className="hud-value hud-infected">{fmtCount(totals.infected)}</span>
        </HelpTip>

        <HelpTip className="hud-stat" text={READOUT_HELP.dead}>
          <span className="hud-label">DEAD</span>
          <span className="hud-value hud-dead">{fmtCount(totals.dead)}</span>
        </HelpTip>

        <HelpTip
          className="hud-stat hud-stat-cure"
          align="right"
          text={detected ? READOUT_HELP.cure : READOUT_HELP.detection}
        >
          <span className="hud-label">{detected ? "CURE PROGRESS" : "DETECTION"}</span>
          <span className={`hud-value${detected ? "" : " risk"}`}>{cureText}</span>
          <span className="hud-cure-track">
            <span
              className={`hud-cure-fill${detected ? "" : " risk"}`}
              style={{ width: `${curePct}%` }}
            />
          </span>
        </HelpTip>
      </div>

      <div className="hud-groups">
        <div className="hud-group" role="group" aria-label="Game speed">
          <span className="hud-group-label">GAME SPEED</span>
          <div className="hud-seg">
            {[0, 1, 2, 3].map((s) => (
              <button
                key={s}
                type="button"
                className={`hud-chip speed-btn${speed === s ? " active" : ""}`}
                onClick={() => onSpeed(s)}
                title={SPEED_TITLES[s]}
                aria-label={SPEED_TITLES[s]}
                aria-pressed={speed === s}
              >
                {s === 0 ? "❚❚" : `×${s}`}
              </button>
            ))}
          </div>
        </div>


        <div className="hud-group" role="group" aria-label="Layout">
          <span className="hud-group-label">LAYOUT</span>
          <div className="hud-seg">
            <button
              type="button"
              className={`hud-chip${layout === "classic" ? " active" : ""}`}
              onClick={() => layout !== "classic" && onToggleLayout()}
              aria-pressed={layout === "classic"}
              title="Panelled layout (Shift+L)"
            >
              CLASSIC
            </button>
            <button
              type="button"
              className={`hud-chip${layout === "open" ? " active" : ""}`}
              onClick={() => layout !== "open" && onToggleLayout()}
              aria-pressed={layout === "open"}
              title="Theatre layout (Shift+L)"
            >
              THEATRE
            </button>
          </div>
        </div>


      </div>

      {/* One line, both chairs: where it is worst and what to do next. It sits under the readouts
          rather than in them, so the bar keeps one row of numbers and one row of direction. */}
      <div className={`hud-sitrep is-${rep.chair}${finalAct ? ` is-final-${finalAct.tone}` : ""}`} role="status" title={`${rep.line} — ${rep.objective}`}>
        {finalAct ? (
          <HelpTip className={`final-act-chip is-${finalAct.tone}`} text={finalAct.detail}>
            {finalAct.phaseLabel}
          </HelpTip>
        ) : (
          <span className="hud-sitrep-tag">SITREP</span>
        )}
        <span className="hud-sitrep-line">{finalAct ? `${finalAct.headline} · ${rep.line}` : rep.line}</span>
        {pendingDna > 0 && onBankAllDna ? (
          <button
            type="button"
            className="bank-all-btn"
            onClick={onBankAllDna}
            title="Collect every DNA award and field sample on the map (B)"
          >
            BANK ALL +{pendingDna} DNA [B]
          </button>
        ) : (
          <span className="hud-sitrep-next">{rep.objective}</span>
        )}
      </div>
    </header>
  );
}
