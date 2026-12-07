import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { CrisisDilemma } from "../game/dilemmas";

interface Props {
  dilemma: CrisisDilemma;
  day: number;
  onChoose: (choiceId: "a" | "b") => void;
}

/**
 * High-stakes mid/endgame Crisis Dilemma modal.
 * Holds the simulation clock while open and presents two clear strategic trade-offs
 * with explicit effect badges so every decision is legible at a glance.
 */
export function DilemmaModal({ dilemma, day, onChoose }: Props) {
  const firstBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    firstBtn.current?.focus();
  }, [dilemma.id]);

  const card = (
    <div
      className="dilemma-scrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dilemma-title"
    >
      <div className={`dilemma-card is-${dilemma.mode}`}>
        <div className="dl-head">
          <span className="dl-kicker">{dilemma.kicker}</span>
          <span className="dl-day">DAY {day} · CLOCK HELD</span>
        </div>
        <h2 className="dl-title" id="dilemma-title">
          {dilemma.title}
        </h2>
        <p className="dl-briefing">{dilemma.briefing}</p>

        <div className="dl-choices">
          {dilemma.choices.map((choice, idx) => (
            <button
              key={choice.id}
              ref={idx === 0 ? firstBtn : undefined}
              type="button"
              className={`dl-choice is-${dilemma.mode}`}
              onClick={() => onChoose(choice.id)}
            >
              <span className="dl-choice-head">
                <span className="dl-choice-key">{choice.id.toUpperCase()}</span>
                <span className="dl-choice-label">{choice.label}</span>
              </span>
              <span className="dl-choice-summary">{choice.summary}</span>
              <span className="dl-effects">
                {choice.effects.map((fx) => (
                  <span key={fx.text} className={`dl-fx is-${fx.tone}`}>
                    {fx.text}
                  </span>
                ))}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  return typeof document === "undefined" ? card : createPortal(card, document.body);
}
