import { TUTORIAL_STEPS } from "../game/tutorial";

interface Props {
  /** 0-based step the card is showing. */
  step: number;
  onNext: () => void;
  onBack: () => void;
  onDismiss: () => void;
}

/**
 * The field briefing: a compact card, not a modal.
 *
 * It never covers the instrument strip or the rail's grip — on a phone it sits under the bar on the
 * map's top edge, and it is deliberately not `aria-modal`: each step asks the player to touch the
 * world underneath, so stealing focus would make the briefing impossible to follow. The close button
 * is the dismissal; the last step's button finishes it.
 */
export function TutorialCard({ step, onNext, onBack, onDismiss }: Props) {
  const index = Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, step));
  const current = TUTORIAL_STEPS[index];
  const last = index === TUTORIAL_STEPS.length - 1;

  return (
    <aside className="briefing" role="dialog" aria-modal="false" aria-labelledby="briefing-title">
      <header className="briefing-head">
        <span className="briefing-kicker">
          FIELD BRIEFING // {index + 1} OF {TUTORIAL_STEPS.length}
        </span>
        <button
          type="button"
          className="briefing-close"
          onClick={onDismiss}
          title="Close the briefing"
          aria-label="Close the field briefing"
        >
          ✕
        </button>
      </header>
      <h2 className="briefing-title" id="briefing-title">
        {current.title}
      </h2>
      <p className="briefing-body">{current.body}</p>
      <p className="briefing-hint">{current.hint}</p>
      <div className="briefing-foot">
        <span className="briefing-dots" aria-hidden="true">
          {TUTORIAL_STEPS.map((entry, i) => (
            <i
              key={entry.id}
              className={i === index ? "is-on" : i < index ? "is-done" : ""}
            />
          ))}
        </span>
        <span className="briefing-actions">
          <button type="button" className="briefing-btn" onClick={onBack} disabled={index === 0}>
            BACK
          </button>
          <button type="button" className="briefing-btn is-primary" onClick={onNext}>
            {last ? "START PLAYING" : "NEXT"}
          </button>
        </span>
      </div>
    </aside>
  );
}
