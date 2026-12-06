import type { DeltaLine } from "../game/preview";

/**
 * A card's before → after rows. The arrow is the only thing drawn: the simulation owns both numbers
 * and this only puts them on one line, so the readout cannot disagree with the order beneath it.
 */
export function DeltaList({ lines, title = "BEFORE → AFTER" }: { lines: DeltaLine[]; title?: string }) {
  if (!lines.length) return null;
  return (
    <div className="delta-list" role="group" aria-label={`${title}: ${lines.map((l) => `${l.label} ${l.before} to ${l.after}`).join(", ")}`}>
      <span className="delta-title">{title}</span>
      <ul>
        {lines.map((line) => (
          <li key={line.label}>
            <span className="delta-label">{line.label}</span>
            <span className="delta-before">{line.before}</span>
            <i className="delta-arrow" aria-hidden="true">
              →
            </i>
            <b className="delta-after">{line.after}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}
