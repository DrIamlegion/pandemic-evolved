import { DIFFICULTIES, PATHOGENS } from "../game/evolution";
import { fmtCount } from "../game/format";
import { detectionRisk, travelFactor } from "../game/sim";
import { REGION_BY_ID, TOTAL_POP } from "../game/regions";
import { CURE_ACTIONS, CURE_ORDER, cureBlocked } from "../game/cure";
import type { CureActionId } from "../game/cure";
import { CURE_COPY, money } from "./cureCopy";
import type { Totals } from "../game/sim";
import type { GameState } from "../game/types";
import { DnaHelix } from "./DnaHelix";
import { labDoorLabel, labDoorStatus } from "./labDoorStatus";
import { HelpTip } from "./HelpTip";
import { READOUT_HELP } from "./readoutHelp";
import type { IntelReport } from "../news/intel";

interface Props {
  st: GameState;
  totals: Totals;
  /** Mean of every region's alert, already summed by the app for both layouts. */
  alertAvg: number;
  /** Same threat word the classic bar prints, so both layouts report one verdict. */
  threat: string;
  speed: number;
  onSpeed: (speed: number) => void;
  /** Absent on the world's chair: there is no laboratory to open from a cure run. */
  onOpenLab?: () => void;
  /**
   * The world's levers. The theatre has no rail, so the same actions the classic rail prints
   * (`CURE_ACTIONS`, `cureBlocked`) are repeated as a strip here; absent means no strip, which is
   * what the pathogen's chair passes.
   */
  onCure?: (id: CureActionId, region: string | null) => void;
  /** The country the two region-bound levers act on, named in the strip. */
  pickedRegion?: string | null;
  /** The live desk's headline for the current bulletin; the intel pill prints it when it exists. */
  intel?: IntelReport | null;
}

/** Chrome for the open layout: four corner readouts, one news line, nothing else. */
export function TheatreChrome({
  st,
  totals,
  alertAvg,
  threat,
  speed,
  onSpeed,
  onOpenLab,
  onCure,
  pickedRegion,
  intel = null,
}: Props) {
  const pathogen = PATHOGENS[st.pathogen];
  const difficulty = DIFFICULTIES[st.difficulty];
  const picked = pickedRegion ? REGION_BY_ID[pickedRegion] ?? null : null;
  const detected = st.detectedDay !== null;
  const risk = detectionRisk(totals.ever, st.stats.severity, difficulty.detection);
  const travel = travelFactor(totals.dead / TOTAL_POP);
  // st.news is newest-first, so the head of the list is the latest intel.
  const latest = st.news.find((n) => n.kind !== "archive");
  // The DNA card is the lab's door on this layout, so it carries the same reason as the rail's.
  const door = onOpenLab ? labDoorStatus(st) : null;

  return (
    <div className="theatre-chrome">
      <div className="tc tc-tl">
        <div className="tc-card tc-strain">
          <span className="tc-strain-name" style={{ color: pathogen.color }}>
            {st.diseaseName}
          </span>
          <span className="tc-strain-meta">
            {pathogen.name} · {difficulty.name} · Day {st.day}
          </span>
        </div>
        {/* Percentages without a scale mean nothing on their own. Each row is a
            tab stop so the explanation opens on focus, not just on hover. */}
        <div className="tc-card tc-world">
          <HelpTip className="tc-world-row" text={READOUT_HELP.travel}>
            <span className="tc-label">TRAVEL</span>
            <span className={`tc-small${travel < 0.5 ? " low" : ""}`}>{Math.round(travel * 100)}%</span>
          </HelpTip>
          <HelpTip className="tc-world-row" text={READOUT_HELP.alert}>
            <span className="tc-label">ALERT</span>
            <span className={`tc-small${alertAvg >= 55 ? " low" : ""}`}>{Math.round(alertAvg)}%</span>
          </HelpTip>
          <HelpTip className="tc-world-row" text={READOUT_HELP.threat}>
            <span className="tc-label">THREAT</span>
            <span className={`tc-small${threat === "LOW" ? "" : " low"}`}>{threat}</span>
          </HelpTip>
        </div>
        {/* The card that shows your DNA is the door to where you spend it. The world has no DNA,
            so on that chair the same card shows the money the response is funded from. */}
        {onOpenLab ? (
          <button
            type="button"
            className="tc-card tc-dna-door"
            data-lab-door="card"
            onClick={onOpenLab}
            title={
              door === "mutation"
                ? "A culture just landed: open the laboratory to read the new trait (L)"
                : door === "ready"
                  ? "Open the laboratory: enough DNA for a new mutation (L)"
                  : "Open the laboratory page (L)"
            }
          >
            <span className="tc-dna-row">
              <DnaHelix dna={st.dna} compact />
              <span className="tc-stack">
                <span className="tc-label">DNA</span>
                <span className="tc-value">{Math.floor(st.dna)}</span>
              </span>
            </span>
            <span className="tc-door-label">LABORATORY →</span>
            {door && <span className="tc-door-flag">{labDoorLabel(door)}</span>}
          </button>
        ) : (
          <div className="tc-card" title="Millions available for the response">
            <span className="tc-stack">
              <span className="tc-label">FUNDS</span>
              <span className="tc-value">${Math.floor(st.budget)}m</span>
            </span>
          </div>
        )}
      </div>

      <div className="tc tc-tr">
        <div className="tc-card tc-cure">
          <div className="tc-cure-head">
            <span className="tc-label">{detected ? "GLOBAL CURE" : "DETECTION"}</span>
            <span className={`tc-value tc-cure-val${detected ? " live" : " risk"}`}>
              {detected ? `${st.cure.toFixed(1)}%` : `${Math.round(risk * 100)}%`}
            </span>
          </div>
          <div className="cure-bar">
            <div
              className={`cure-fill${detected ? "" : " risk"}`}
              style={{ width: `${detected ? st.cure : risk * 100}%` }}
            />
          </div>
          <HelpTip className="tc-cure-sub" text={READOUT_HELP.capacity} align="right">
            <span className="tc-label">RESEARCH CAPACITY</span>
            <span className={`tc-small${st.researchCapacity < 35 ? " low" : ""}`}>
              {Math.round(st.researchCapacity)}%
            </span>
          </HelpTip>
        </div>
      </div>

      <div className="tc tc-bl">
        <div className="speed-group" role="group" aria-label="Game speed">
          {[0, 1, 2, 3].map((s) => (
            <button
              key={s}
              type="button"
              className={`speed-btn${speed === s ? " active" : ""}`}
              onClick={() => onSpeed(s)}
              aria-pressed={speed === s}
            >
              {s === 0 ? "❚❚" : `×${s}`}
            </button>
          ))}
        </div>
      </div>

      <div className="tc tc-br">
        {/* Always present: the classic bar always shows DEAD, so the theatre must
            not quietly grow a readout the moment someone dies. */}
        <div className={`tc-card tc-dead-card${totals.dead > 0 ? "" : " is-empty"}`}>
          <span className="tc-label">DEAD</span>
          <span className="tc-value tc-dead">{fmtCount(totals.dead)}</span>
        </div>
      </div>

      {/* The world's chair has no rail in this layout, so the three levers live on one card above
          the intel line: the bottom centre is the band the theatre keeps free, and the pill below
          keeps its own 20px inset. Every state and every reason comes from `cureBlocked`, exactly
          as the classic rail prints them. */}
      {st.mode === "cure" && onCure && (
        <div className="tc-card tc-cure-bar" role="group" aria-label="Response actions">
          <div className="tc-cure-bar-head">
            <span className="tc-label">RESPONSE</span>
            <span className="tc-cure-bar-budget">${Math.floor(st.budget)}m</span>
            {picked && (
              <span
                className="tc-cure-bar-target"
                title={`Vaccinate and Close the borders act on ${picked.name}`}
              >
                TARGET <b>{picked.name}</b>
              </span>
            )}
          </div>
          <div className="tc-cure-actions">
            {CURE_ORDER.map((id) => {
              const def = CURE_ACTIONS[id];
              const copy = CURE_COPY[id];
              const blocked = cureBlocked(st, id, pickedRegion ?? null);
              return (
                <button
                  key={id}
                  type="button"
                  className={`tc-cure-btn${blocked ? "" : " ready"}`}
                  disabled={Boolean(blocked)}
                  title={
                    blocked
                      ? `${copy.verb} · ${def.desc} — ${blocked}`
                      : `${copy.verb} · ${def.desc}${def.needsRegion && picked ? ` — ${picked.name}` : ""}`
                  }
                  onClick={() => onCure(id, pickedRegion ?? null)}
                >
                  <span className="tc-cure-btn-name">{copy.name}</span>
                  <span className="tc-cure-btn-cost">{money(def.cost)}</span>
                  {blocked && <i className="tc-cure-btn-note">{blocked}</i>}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {latest && (
        <div className="tc tc-news">
          <span className="tc-label">{intel?.isBreaking ? "BREAKING" : "INTEL"}</span>
          <span className={`tc-news-text ${intel ? "good" : latest.kind}`}>
            {intel?.headline ?? latest.text}
          </span>
        </div>
      )}
    </div>
  );
}
