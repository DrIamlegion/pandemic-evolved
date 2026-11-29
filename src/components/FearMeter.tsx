interface Props {
  label: string;
  /** whole percentage of contact suppressed by fear */
  value: number;
  note?: string;
  highlight?: boolean;
}

export function FearMeter({ label, value, note, highlight }: Props) {
  return (
    <div className="fear-meter">
      <div className="fear-meter-head">
        <span>{label}</span>
        <b className={highlight ? "hot" : ""}>−{value}% contact</b>
      </div>
      <div className="fear-meter-track">
        <span style={{ width: `${Math.min(100, value * 4)}%` }} />
      </div>
      {note && <div className="fear-meter-note">{note}</div>}
    </div>
  );
}
