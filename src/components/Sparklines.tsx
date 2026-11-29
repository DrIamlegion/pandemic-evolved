import type { HistorySample } from "../game/types";

interface Props {
  history: HistorySample[];
  population: number;
}

const W = 320;
const H = 96;

/** Three series over one run, normalised together so their heights are comparable. */
export function Sparklines({ history, population }: Props) {
  if (history.length < 2) return null;
  const last = history[history.length - 1].day || 1;
  const peak = Math.max(1, ...history.map((s) => s.infected / population), ...history.map((s) => s.dead / population));

  const points = (pick: (s: HistorySample) => number) =>
    history
      .map((s, i) => {
        const x = (s.day / last) * W;
        const y = H - Math.min(1, pick(s) / peak) * (H - 6) - 3;
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");

  const final = history[history.length - 1];
  return (
    <div className="sparklines">
      <div className="sparklines-title">THE OUTBREAK, DAY BY DAY</div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Infected, dead and cure over ${last} days.`}>
        <line x1="0" y1={H - 3} x2={W} y2={H - 3} className="spark-baseline" />
        <path d={points((s) => s.infected / population)} className="spark spark-infected" />
        <path d={points((s) => s.dead / population)} className="spark spark-dead" />
        <path d={points((s) => s.cure / 100)} className="spark spark-cure" />
      </svg>
      <div className="spark-legend">
        <span className="spark-key infected">infected</span>
        <span className="spark-key dead">dead</span>
        <span className="spark-key cure">cure {Math.round(final.cure)}%</span>
      </div>
    </div>
  );
}
