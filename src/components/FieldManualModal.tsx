import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";

/**
 * The operator's quick guide: four short tabs, one card, no scrolling.
 *
 * It is a dialog because it opens over whatever the player was doing — the setup screen or a live
 * world — and it must not resize either of them. The card is a fixed grid: a header, a tab rail and a
 * panel of term/note rows in two columns, sized so the tallest tab fits inside 560px on a 640px
 * window without the card growing a scrollbar.
 */

type TabId = "overview" | "lab" | "covert" | "controls";

const TABS: { id: TabId; label: string }[] = [
  { id: "overview", label: "OVERVIEW" },
  { id: "lab", label: "BSL-4 LAB & INCUBATION" },
  { id: "covert", label: "COVERT OPS & INTEL" },
  { id: "controls", label: "CONTROLS & SHORTCUTS" },
];

interface Row {
  term: string;
  note: string;
}

const CONTENT: Record<TabId, { lead: string; rows: Row[] }> = {
  overview: {
    lead: "One outbreak, or one response, on a world that keeps moving while you think.",
    rows: [
      {
        term: "THE CLOCK",
        note: "Space pauses and resumes; keys 1, 2 and 3 set the speed. The run ends when the cure finishes or the world does.",
      },
      {
        term: "TWO ECONOMIES",
        note: "DNA evolves the strain. Credits, earned as the world dies, run operations against the cure programme.",
      },
      {
        term: "DETECTION",
        note: "Severity and case counts start the cure programme. Every sealed border buys the strain a few days.",
      },
      {
        term: "WINNING",
        note: "As the pathogen, outlast the cure. As the world, finish the cure or eradicate the strain.",
      },
      {
        term: "THE MAP",
        note: "Click a country to read its dossier: infections, immunity, borders, government response and rollout.",
      },
      {
        term: "THE DOSSIER",
        note: "The STRAIN DOSSIER in the laboratory footer keeps every culture, synergy, countermeasure and operation as evidence.",
      },
    ],
  },
  lab: {
    lead: "A trait the player picks is grown in a dish, not bought in a shop.",
    rows: [
      {
        term: "THE DISH",
        note: "One culture at a time, 3–7 days depending on tier and pathogen. The DNA is reserved up front; cancelling returns half.",
      },
      {
        term: "SEQUENCE ALIGNMENT",
        note: "On the genome plate, match the three base pairs to the target sequence: the culture lands one day earlier.",
      },
      {
        term: "MEDIA TITRATION",
        note: "On the optical plate, bring pH and temperature into resonance (92% or more) for two extra DNA out of the sample.",
      },
      {
        term: "MUTATION MATRIX",
        note: "Prerequisites gate the deeper tiers. Each owned trait raises the surcharge on the next one.",
      },
      {
        term: "SYNERGIES",
        note: "Two grown traits can lock into a pair that pays more than their own lines. Bought traits never pair.",
      },
      {
        term: "CLONE BANK",
        note: "A virus can spend DNA on a clone culture for straight infectivity; the bench is the same purchase as the CLONING tab.",
      },
    ],
  },
  covert: {
    lead: "Operations are aimed at the bodies that fund, approve and report on the cure.",
    rows: [
      {
        term: "THE THREE BODIES",
        note: "The lab, the regulator and the media. Each has one protocol: signal alignment, audit redaction, data scrubbing.",
      },
      {
        term: "CLEAN RUN",
        note: "A correct protocol adds 25% to the operation's effect and suppresses the alert it would have raised.",
      },
      {
        term: "TRACE",
        note: "A bypass or a wrong answer runs the order anyway and adds ten alert instead. Nobody gets stuck.",
      },
      {
        term: "ALERT",
        note: "Alert prices the next operation against that body; a hardened institution turns counter-intelligence on you.",
      },
      {
        term: "EVIDENCE",
        note: "Every order lands in the strain dossier under COVERT OPS, clean or bypassed, with the day it ran.",
      },
      {
        term: "CREDITS",
        note: "Credits come from the dead and the ever-infected. The dossier's tally is the only record of what was spent.",
      },
    ],
  },
  controls: {
    lead: "Everything is a real button, so Tab and Enter reach the whole game.",
    rows: [
      { term: "SPACE", note: "Pause and resume the clock." },
      { term: "1 · 2 · 3", note: "Set the speed. 0 stops the clock as well." },
      { term: "L · E", note: "Open the laboratory from the world." },
      { term: "SHIFT + L", note: "Switch between the classic and theatre layouts." },
      { term: "ESC", note: "Close the top layer: dossier, manual, result card, or leave the laboratory." },
      { term: "?", note: "Open this manual; ? or Esc closes it again." },
    ],
  },
};

export function FieldManualModal({ onClose }: { onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [tab, setTab] = useState<TabId>("overview");

  // The card takes the keyboard, and hands it back to the control that opened it.
  useEffect(() => {
    opener.current = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    return () => {
      const back = opener.current;
      if (back && document.contains(back)) back.focus();
    };
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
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

  const step = (delta: number) => {
    const at = TABS.findIndex((entry) => entry.id === tab);
    const next = TABS[(at + delta + TABS.length) % TABS.length];
    setTab(next.id);
    tabRefs.current[TABS.indexOf(next)]?.focus();
  };

  const content = CONTENT[tab];
  const dialog = (
    <div className="fm-scrim">
      <div
        className="fm-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fm-title"
        tabIndex={-1}
        ref={dialogRef}
        onKeyDown={onKeyDown}
      >
        <header className="fm-head">
          <span className="fm-kicker">BSL-4 // FIELD MANUAL</span>
          <h2 className="fm-title" id="fm-title">
            OPERATOR QUICK GUIDE
          </h2>
          <button type="button" className="fm-close" onClick={onClose} aria-label="Close field manual">
            ×
          </button>
        </header>

        <div
          className="fm-tabs"
          role="tablist"
          aria-label="Field manual sections"
          onKeyDown={(event) => {
            if (event.key === "ArrowRight") {
              event.preventDefault();
              step(1);
            } else if (event.key === "ArrowLeft") {
              event.preventDefault();
              step(-1);
            }
          }}
        >
          {TABS.map((entry, i) => (
            <button
              key={entry.id}
              ref={(node) => {
                tabRefs.current[i] = node;
              }}
              type="button"
              role="tab"
              id={`fm-tab-${entry.id}`}
              aria-selected={tab === entry.id}
              aria-controls={`fm-panel-${entry.id}`}
              tabIndex={tab === entry.id ? 0 : -1}
              className={`fm-tab${tab === entry.id ? " is-active" : ""}`}
              onClick={() => setTab(entry.id)}
            >
              {entry.label}
            </button>
          ))}
        </div>

        <div
          className="fm-panel"
          role="tabpanel"
          id={`fm-panel-${tab}`}
          aria-labelledby={`fm-tab-${tab}`}
        >
          <p className="fm-lead">{content.lead}</p>
          <dl className="fm-rows">
            {content.rows.map((row) => (
              <div key={row.term} className="fm-row">
                <dt>{row.term}</dt>
                <dd>{row.note}</dd>
              </div>
            ))}
          </dl>
        </div>

        <footer className="fm-foot">
          <span>
            <b>?</b> opens this card
          </span>
          <span className="fm-dot" aria-hidden="true">
            ·
          </span>
          <span>
            <b>ESC</b> closes it
          </span>
        </footer>
      </div>
    </div>
  );

  return typeof document === "undefined" ? dialog : createPortal(dialog, document.body);
}
