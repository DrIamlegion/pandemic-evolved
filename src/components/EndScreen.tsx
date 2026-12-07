import { useEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { PATHOGENS } from "../game/evolution";
import { fmtCount, fmtPct, gameDate } from "../game/format";
import { REAL_OUTBREAKS } from "../game/history";
import { REGIONS, TOTAL_POP } from "../game/regions";
import { everInfected } from "../game/sim";
import type { Totals } from "../game/sim";
import type { GameState } from "../game/types";
import { Sparklines } from "./Sparklines";
import { BrandLogo } from "./BrandLogo";
import { caseFile } from "../game/casefile";
import { worldEpilogue } from "../game/finalAct";
import { titanDebrief } from "../game/titanBrief";
import { runSummaryLine } from "../game/storage";
import { DISCORD_BUG_CHANNEL } from "../config";
import { runSummaryMarkdown } from "../bugReport";

interface Props {
  st: GameState;
  totals: Totals;
  onRestart: () => void;
  onReplay?: () => void;
  /** A link that rebuilds this run, for bug reports and bragging. */
  shareUrl?: string;
  /** A link that hands a friend the same world with this result to beat. */
  challengeUrl?: string;
  /** Where the game lives, for the community post; the app passes its own base. */
  gameUrl?: string;
  unlocked?: string[];
}

/**
 * The run's result card. It portals to `document.body`: it is a full-viewport
 * `position: fixed` scrim at the top of the stack, so it must not be sized or
 * clipped by an ancestor that gains `transform`, `filter` or `contain`, and its
 * `z-index` has to be compared in the root stacking order against the portalled
 * news desk and replay banner.
 */
export function EndScreen({
  st,
  totals,
  onRestart,
  onReplay,
  shareUrl,
  challengeUrl,
  gameUrl = "",
  unlocked = [],
}: Props) {
  const [copied, setCopied] = useState<"share" | "challenge" | "seed" | "discord" | null>(null);
  const copiedTimer = useRef<number | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(
    () => () => {
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    },
    [],
  );

  // The card is modal: it takes focus on open, so keyboard and screen-reader
  // users start on the result rather than on the world behind it.
  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  // Tab loops inside the card: forward off the last stop, backward off the first
  // or off anything that is not a stop (the heading). The world behind is inert.
  const trapTab = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab") return;
    const stops = [
      ...e.currentTarget.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      ),
    ];
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (!first || !last) return;
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !stops.includes(active as HTMLElement))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };

  // The same ending reads the other way round from the world's chair: the cure finishing is the
  // world's win, and a collapse is the pathogen's.
  const cureSide = st.mode === "cure";
  const won = cureSide ? st.phase === "lost" : st.phase === "won";
  // Two ways the world's chair ends a run, and they are not the same card: the cure finishing is a
  // programme that got there, an eradication is an outbreak that ran out of people to infect.
  const eradicated = cureSide && st.ending === "eradication";
  // A third way the world's chair ends: nobody funded anything and the wave buried a quarter of the
  // world before it went quiet. It is a failure, but the pathogen's collapse card would be a lie.
  const burntOut = cureSide && st.ending === "burnout";
  const pathogen = PATHOGENS[st.pathogen];
  const title = won
    ? cureSide
      ? eradicated
        ? "The outbreak is over"
        : "The cure holds"
      : pathogen.winTitle
    : cureSide
      ? burntOut
        ? "Nobody answered"
        : pathogen.winTitle
      : "Humanity survives";
  const hit = REGIONS.filter((d) => everInfected(st.regions[d.id]) > 0).length;
  const deadShare = totals.dead / TOTAL_POP;
  const survivors = Math.max(0, TOTAL_POP - totals.dead);
  const immuneShare = totals.immune / Math.max(1, survivors);
  const covid = REAL_OUTBREAKS[0];
  const ratio = totals.dead / covid.deaths;
  const multiple =
    ratio >= 10 ? Math.round(ratio).toLocaleString("en-US") : ratio.toFixed(1);

  // The casefile in one line: the same pure read of the run the drawer makes, so a finished run
  // reports exactly the evidence the player gathered. The world's chair has no casefile.
  const caseInfo = caseFile(st);
  const epilogue = worldEpilogue(st, totals);
  const aiDebrief = titanDebrief(st);
  // The highest rung the institutions reached, so the post-mortem can name how far the file escalated.
  const ciLevel = caseInfo.countermeasures.some((c) => c.level === "LOCKDOWN")
    ? "LOCKDOWN"
    : caseInfo.countermeasures.some((c) => c.level === "HEIGHTENED")
      ? "HEIGHTENED"
      : null;

  const copy = async (url: string, which: "share" | "challenge") => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      window.prompt("Copy this link", url);
    }
    setCopied(which);
  };

  // The seed line: the same numbers the setup screen shows, in one paste-ready sentence. The
  // confirmation is inline and clears itself, so the card does not keep a state that is only a word.
  const seedLine = runSummaryLine(st);
  const copySeed = async () => {
    try {
      await navigator.clipboard.writeText(seedLine);
    } catch {
      window.prompt("Copy this run", seedLine);
    }
    setCopied("seed");
    if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    copiedTimer.current = window.setTimeout(() => {
      setCopied((current) => (current === "seed" ? null : current));
    }, 1800);
  };

  // The community post: the run's outcome in one paste-ready block, built from the same casefile the
  // card prints so the synergies named here are the ones the dossier recorded.
  // The challenge link is what a pasted score needs: it rebuilds the seed, the chair and the
  // difficulty, so someone who never saw the run can play it. The replay link is the fallback when
  // the card was opened without a challenge of its own.
  const runUrl = challengeUrl ?? shareUrl ?? gameUrl;
  const discordLine = runSummaryMarkdown({
    st,
    runUrl,
    synergies: caseInfo.synergies.map((s) => s.name),
  });
  const copyForDiscord = async () => {
    try {
      await navigator.clipboard.writeText(discordLine);
    } catch {
      window.prompt("Copy this report", discordLine);
    }
    setCopied("discord");
    if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    copiedTimer.current = window.setTimeout(() => {
      setCopied((current) => (current === "discord" ? null : current));
    }, 2600);
  };

  const screen = (
    <div
      className="end-screen"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onKeyDown={trapTab}
    >
      <div className={`end-card ${won ? "won" : "lost"}`} style={{ "--pc": pathogen.color } as CSSProperties}>
        <div className="end-kicker">
          {won
            ? cureSide
              ? eradicated
                ? "OUTBREAK ERADICATED"
                : "WORLD SAVED"
              : "OUTBREAK COMPLETE"
            : cureSide
              ? "THE PROGRAMME FAILED"
              : "CURE COMPLETED"}
        </div>
        {/* The badge in the report's head, small enough to sit with the outcome rather than crown
            it: 28px lines up with the 27px headline beside it. */}
        <div className="end-head">
          <BrandLogo size={28} />
          <h2 className="end-title" ref={titleRef} tabIndex={-1}>
            {title}
          </h2>
        </div>
        <p className="end-sub">
          {cureSide
            ? won
              ? eradicated
                ? `${st.diseaseName} is gone on ${gameDate(
                    st.day,
                  )}: no active cases remain and ${fmtPct(immuneShare)} of the living are immune. ${fmtCount(
                    totals.dead,
                  )} died before it burned out.`
                : `${st.diseaseName} was cured on ${gameDate(st.day)}; ${fmtCount(
                    totals.dead,
                  )} died before the doses arrived.`
              : burntOut
                ? `${st.diseaseName} has killed ${fmtPct(
                    deadShare,
                  )} of humanity. The response was never funded, and a wave nobody answered is not a world saved.`
                : `${st.diseaseName} won. The programme folded with ${fmtCount(
                    survivors,
                  )} people still alive and no cure.`
            : won
              ? `${st.diseaseName} has killed ${fmtPct(deadShare)} of humanity. ${fmtCount(
                  survivors,
                )} survivors remain — too few to rebuild.`
              : `${st.diseaseName} was cured on ${gameDate(st.day)}. The world remembers, and rebuilds.`}
        </p>

        <section className={`end-epilogue is-${epilogue.tone}`} aria-label="World epilogue">
          <div className="ee-head">
            <span className="ee-kicker">WORLD EPILOGUE</span>
            <span className={`ee-verdict is-${epilogue.tone}`}>{epilogue.verdict}</span>
          </div>
          <p className="ee-narrative">{epilogue.narrative}</p>
        </section>

        <div className="end-stats">
          <div>
            <span>Days survived</span>
            <b>{st.day}</b>
          </div>
          <div>
            <span>Total dead</span>
            <b>{fmtCount(totals.dead)}</b>
          </div>
          <div>
            <span>Of humanity</span>
            <b>{fmtPct(deadShare)}</b>
          </div>
          <div>
            <span>Regions hit</span>
            <b>
              {hit}/{REGIONS.length}
            </b>
          </div>
          <div>
            <span>DNA evolved</span>
            <b>{Math.round(st.dnaEarned)}</b>
          </div>
          <div>
            <span>Cure progress</span>
            <b>{st.cure.toFixed(0)}%</b>
          </div>
        </div>

        <Sparklines history={st.history} population={TOTAL_POP} />

        {/* The casefile's last page: the run's proof, counted, on both endings of a pathogen run.
            It reads the same `caseFile(st)` the drawer does, so the card cannot summarise a run the
            laboratory was showing differently. */}
        {st.mode === "pathogen" && (
          <section className="end-post" aria-label="Strain dossier run summary">
            <div className="ep-head">
              <span className="ep-kicker">STRAIN DOSSIER</span>
              <span className="ep-slash" aria-hidden="true">
                //
              </span>
              <span className="ep-title">RUN SUMMARY</span>
              {ciLevel && <span className={`ep-ci is-${ciLevel.toLowerCase()}`}>CI {ciLevel}</span>}
            </div>
            <div className="ep-cells">
              <div>
                <span>Mutations</span>
                <b>{caseInfo.cultured}</b>
                <i>{caseInfo.growing > 0 ? `+${caseInfo.growing} in culture` : "grown in the dish"}</i>
              </div>
              <div>
                <span>Synergies</span>
                <b>{caseInfo.synergies.length}</b>
                <i title={caseInfo.synergies.map((s) => s.name).join(", ")}>
                  {caseInfo.synergies[0]?.name ?? "no pair linked"}
                </i>
              </div>
              <div>
                <span>Countermeasures</span>
                <b>{caseInfo.countermeasures.length}</b>
                <i title={caseInfo.countermeasures.map((c) => c.name).join(", ")}>
                  {caseInfo.countermeasures[0]?.name ?? "institutions nominal"}
                </i>
              </div>
            </div>
          </section>
        )}

        {aiDebrief && (
          <section className="end-titan" aria-label="Titan AI debrief">
            <div className="et-head">
              <span className="et-kicker">RIVAL DEBRIEF // {aiDebrief.rival.toUpperCase()}</span>
              <span className="et-pattern">
                PROFILE: <b>{aiDebrief.patternLabel.toUpperCase()}</b>
                {aiDebrief.confidencePct > 0 && ` (${aiDebrief.confidencePct}%)`}
              </span>
            </div>
            <p className="et-summary">{aiDebrief.summary}</p>
            <div className="et-move">
              LAST COUNTER-PLAY: <b>{aiDebrief.lastMove}</b>
            </div>
          </section>
        )}

        {st.challenge && (
          <div className={`end-challenge${deadShare * 100 > st.challenge.deadPct ? " beat" : ""}`}>
            <span>CHALLENGE</span>
            <b>
              {fmtPct(deadShare)} vs {st.challenge.deadPct.toFixed(1)}%
            </b>
            <i>
              {deadShare * 100 > st.challenge.deadPct
                ? `You took ${st.challenge.deadPct.toFixed(1)}% in ${st.challenge.day} days — this run goes further.`
                : `The mark was ${st.challenge.deadPct.toFixed(1)}% in ${st.challenge.day} days.`}
            </i>
          </div>
        )}

        {unlocked.length > 0 && (
          <div className="end-unlock">
            <span>UNLOCKED</span> {unlocked.join(" · ")}
          </div>
        )}

        <div className="end-actions">
          {onReplay && (
            <button type="button" className="end-btn" onClick={onReplay}>
              Watch replay
            </button>
          )}
          {shareUrl && (
            <button type="button" className="end-btn" onClick={() => copy(shareUrl, "share")}>
              {copied === "share" ? "Link copied" : "Copy replay link"}
            </button>
          )}
          {challengeUrl && (
            <button type="button" className="end-btn" onClick={() => copy(challengeUrl, "challenge")}>
              {copied === "challenge" ? "Link copied" : "Challenge a friend"}
            </button>
          )}
          <button
            type="button"
            className={`end-btn end-btn-seed${copied === "seed" ? " is-copied" : ""}`}
            onClick={copySeed}
            title={seedLine}
          >
            {copied === "seed" ? "COPIED" : "COPY RUN SEED"}
          </button>
          <button
            type="button"
            className={`end-btn end-btn-seed${copied === "discord" ? " is-copied" : ""}`}
            onClick={copyForDiscord}
            title={discordLine}
          >
            {copied === "discord"
              ? `COPIED — PASTE IN ${DISCORD_BUG_CHANNEL}`
              : "COPY RUN SUMMARY FOR DISCORD"}
          </button>
        </div>

        <div className="end-compare">
          <div className="end-compare-title">REAL OUTBREAKS, FOR SCALE</div>
          {REAL_OUTBREAKS.map((o) => (
            <div key={o.name} className="end-compare-row" title={o.note}>
              <span>
                {o.name} <i>{o.span}</i>
              </span>
              <b>{fmtCount(o.deaths)} deaths</b>
            </div>
          ))}
          <p className="end-compare-note">
            {ratio >= 1
              ? `${st.diseaseName} killed ${fmtCount(
                  totals.dead,
                )} in ${st.day} days — ${multiple}× the ${fmtCount(
                  covid.deaths,
                )} deaths reported for COVID-19.`
              : ratio > 0
                ? `${st.diseaseName} killed ${fmtCount(
                    totals.dead,
                  )} in ${st.day} days. COVID-19's reported toll of ${fmtCount(
                    covid.deaths,
                  )} was ${Math.round(1 / ratio).toLocaleString("en-US")}× larger.`
                : `The cure arrived before ${st.diseaseName} killed anyone.`}
          </p>
        </div>

        {/* The card scrolls on a short window; its foot does not. The opaque bar carries the
            card's own bottom air, so the last plate scrolls under it instead of peeking past. */}
        <div className="end-foot">
          <button type="button" className="begin-btn end-restart" onClick={onRestart}>
            New outbreak
          </button>
        </div>
      </div>
    </div>
  );

  // A portal needs a document. Server-rendered markup (the test harness) has
  // none, and the screen is only ever laid out in a browser anyway.
  return typeof document === "undefined" ? screen : createPortal(screen, document.body);
}
