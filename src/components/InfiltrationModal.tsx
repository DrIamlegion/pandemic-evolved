import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import {
  FREQUENCIES,
  INFILTRATION,
  INSTITUTIONS,
  PROTOCOL_FOR,
  bandFor,
} from "../game/institutions";
import type { Frequency, InfiltrationChallenge } from "../game/institutions";
import { OPERATIONS, opCost } from "../game/ops";
import type { OperId } from "../game/ops";
import type { GameState } from "../game/types";

/**
 * The COVERT OPS terminal: the interactive half of an operation against a body.
 *
 * `runOperation` stays the direct order — the clock and every sweep use it — so this console never
 * invents an effect of its own. It only decides whether the order goes through clean (the operation
 * plus its 25% bonus and a suppressed alert) or is bypassed / wired wrong (the same operation, plus the
 * body's trace). Three protocols, one per institution, all generated from the run in
 * `infiltrationChallenge`: `seed`, `day`, body and operation, no clock and no RNG.
 *
 * The terminal is a dialog because the world keeps moving behind it: the app stops the clock while it
 * is mounted, `Esc` is the bypass, and every control is a real button so Tab and Enter do the work.
 */

interface Props {
  st: GameState;
  op: OperId;
  challenge: InfiltrationChallenge;
  /** Run the order with the console's answer; returns whether it was a clean execution. */
  onCommit: (answer: string[]) => boolean;
  onClose: () => void;
}

const mhz = (value: number) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

const percent = (deaths: number, enrolled: number) => `${((deaths / enrolled) * 100).toFixed(1)}%`;

export function InfiltrationModal({ st, op, challenge, onCommit, onClose }: Props) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [result, setResult] = useState<{ clean: boolean } | null>(null);
  const [bands, setBands] = useState<Frequency[]>(() =>
    challenge.protocol === "signal" ? challenge.nodes.map((node) => node.start) : [],
  );
  const [marks, setMarks] = useState<string[]>([]);
  const institution = challenge.institution;
  const body = INSTITUTIONS[institution];
  const protocol = PROTOCOL_FOR[institution];
  const def = OPERATIONS[op];

  // The terminal takes the keyboard when it opens: focus lands on the dialog itself, and Tab walks the
  // controls inside it from there.
  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  const commit = (answer: string[]) => {
    if (result) return;
    setResult({ clean: onCommit(answer) });
  };

  const required = challenge.protocol === "signal" ? challenge.nodes.length : challenge.marks;
  const answer = challenge.protocol === "signal" ? bands : marks;
  const ready = answer.length === required;

  const toggle = (id: string) => {
    if (result) return;
    setMarks((current) => {
      if (current.includes(id)) return current.filter((entry) => entry !== id);
      // The protocol asks for exactly `INFILTRATION.marks`; a third pick replaces nothing, so the
      // player has to unmark first and can never fail on count alone.
      if (current.length >= INFILTRATION.marks) return current;
      return [...current, id];
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (result) onClose();
      else commit([]);
      return;
    }
    if (event.key !== "Tab") return;
    const nodes = dialogRef.current?.querySelectorAll<HTMLElement>(
      'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
    );
    const list = Array.from(nodes ?? []).filter((node) => node.offsetParent !== null);
    if (!list.length) return;
    const first = list[0];
    const last = list[list.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const bodyView = (() => {
    if (challenge.protocol === "signal") {
      return (
        <div className="cv-nodes">
          {challenge.nodes.map((node, index) => (
            <div className="cv-node" key={node.id}>
              <div className="cv-node-head">
                <span className="cv-node-label">{node.label}</span>
                <span className="cv-node-target">
                  TARGET {mhz(node.mhz)} MHz <b>{bandFor(node.mhz)}</b>
                </span>
              </div>
              <div className="cv-seg" role="group" aria-label={`${node.label} frequency`}>
                {FREQUENCIES.map((band) => (
                  <button
                    key={band}
                    type="button"
                    className={`cv-band${bands[index] === band ? " is-on" : ""}`}
                    aria-pressed={bands[index] === band}
                    aria-label={`${node.label}: ${band}`}
                    disabled={Boolean(result)}
                    onClick={() => setBands((current) => current.map((value, i) => (i === index ? band : value)))}
                  >
                    {band}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      );
    }

    if (challenge.protocol === "redaction") {
      return (
        <div className="cv-log">
          {challenge.lines.map((line) => (
            <button
              key={line.id}
              type="button"
              className={`cv-line${marks.includes(line.id) ? " is-marked" : ""}`}
              aria-pressed={marks.includes(line.id)}
              aria-label={`Redact ${line.stamp} ${line.operator}: ${line.text}`}
              disabled={Boolean(result)}
              onClick={() => toggle(line.id)}
            >
              <span className="cv-stamp">{line.stamp}</span>
              <span className="cv-operator">{line.operator}</span>
              <span className="cv-text">{line.text}</span>
            </button>
          ))}
        </div>
      );
    }

    return (
      <div className="cv-table">
        <div className="cv-tr is-head" aria-hidden="true">
          <span>ARM</span>
          <span>ENROLLED</span>
          <span>DEATHS</span>
          <span>RATE</span>
        </div>
        {challenge.rows.map((row) => (
          <button
            key={row.id}
            type="button"
            className={`cv-tr cv-scrub${marks.includes(row.id) ? " is-marked" : ""}`}
            aria-pressed={marks.includes(row.id)}
            aria-label={`Mask ${row.arm}: ${row.deaths} deaths of ${row.enrolled}`}
            disabled={Boolean(result)}
            onClick={() => toggle(row.id)}
          >
            <span className="cv-arm">{row.arm}</span>
            <span className="cv-num">{row.enrolled}</span>
            <span className="cv-num">{row.deaths}</span>
            <span className="cv-num">{percent(row.deaths, row.enrolled)}</span>
          </button>
        ))}
      </div>
    );
  })();

  return createPortal(
    <div className="covert-scrim">
      <div
        className="covert"
        role="dialog"
        aria-modal="true"
        aria-labelledby="covert-title"
        aria-describedby="covert-brief"
        tabIndex={-1}
        ref={dialogRef}
        onKeyDown={onKeyDown}
        data-protocol={challenge.protocol}
      >
        <header className="cv-head">
          <span className="cv-kicker">COVERT OPS TERMINAL // {body.short}</span>
          <h2 className="cv-title" id="covert-title">
            {challenge.title}
          </h2>
          <span className="cv-meta">
            {def.name.toUpperCase()} · DAY {st.day} · {opCost(st, op)}c · {protocol.protocol === "signal" ? "AIR-GAPPED" : "NO NETWORK"}
          </span>
        </header>

        {result ? (
          <div className={`cv-result${result.clean ? " is-clean" : " is-traced"}`} role="status">
            <span className="cv-verdict">{result.clean ? "CLEAN EXECUTION" : "TRACE DETECTED"}</span>
            <span className="cv-result-line">
              {result.clean
                ? "UNDETECTED BREACH // ALERT SUPPRESSED"
                : `TRACE DETECTED // ESCALATION +${INFILTRATION.traceAlert}`}
            </span>
            <p className="cv-result-note">
              {result.clean
                ? `${body.name} was played without a trace: the order lands 25% harder and takes ${INFILTRATION.suppressAlert} less alert.`
                : `${body.name} logged the attempt: the order lands at its standard effect and adds ${INFILTRATION.traceAlert} alert.`}
            </p>
          </div>
        ) : (
          <>
            <p className="cv-brief" id="covert-brief">
              {challenge.brief}
            </p>
            {bodyView}
          </>
        )}

        <footer className="cv-foot">
          {result ? (
            <button type="button" className="cv-btn is-primary" onClick={onClose}>
              CLOSE TERMINAL
            </button>
          ) : (
            <>
              <span className="cv-progress" aria-live="polite">
                {challenge.protocol === "signal"
                  ? `${challenge.nodes.length} NODES TO ALIGN`
                  : `${marks.length} OF ${challenge.marks} MARKED`}
              </span>
              <button type="button" className="cv-btn" onClick={() => commit([])}>
                BYPASS // STANDARD
              </button>
              <button
                type="button"
                className="cv-btn is-primary"
                disabled={!ready}
                onClick={() => commit(answer)}
              >
                EXECUTE ORDER
              </button>
            </>
          )}
        </footer>
      </div>
    </div>,
    document.body,
  );
}
