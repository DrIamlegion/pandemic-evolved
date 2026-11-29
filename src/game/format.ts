const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const START = Date.UTC(2026, 0, 1);

export function gameDate(day: number): string {
  const d = new Date(START + day * 86400000);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** Scale suffixes, largest first: one rule for every count in the game. */
const UNITS: [number, string][] = [
  [1e9, "B"],
  [1e6, "M"],
  [1e3, "K"],
];

/**
 * Compact count: exact below 1,000, then at most three significant digits, and
 * never a trailing decimal zero. The old version switched rules by magnitude —
 * "400", "1.4K", "35K", "1.90B" — so one readout of the same size could be a
 * bare integer while another was padded to two decimals.
 */
export function fmtCount(n: number): string {
  const v = Math.max(0, n);
  if (!Number.isFinite(v)) return "0";
  if (v < 1e3) return `${Math.round(v)}`;

  let i = UNITS.findIndex(([scale]) => v >= scale);
  let [scale, suffix] = UNITS[i];
  let rounded = v / scale >= 10 ? Math.round(v / scale) : Math.round((v / scale) * 10) / 10;
  // 999,950 rounds to "1000K" at its own scale; promote it instead.
  if (rounded >= 1000 && i > 0) {
    [scale, suffix] = UNITS[i - 1];
    rounded = Math.round((v / scale) * 10) / 10;
  }
  const text = rounded >= 10 ? `${rounded}` : rounded.toFixed(1).replace(/\.0$/, "");
  return text + suffix;
}

export function fmtFull(n: number): string {
  return Math.round(Math.max(0, n)).toLocaleString("en-US");
}

export function fmtPct(share: number, digits = 1): string {
  if (!Number.isFinite(share)) return "0%";
  const pct = share * 100;
  if (pct > 0 && pct < 0.1) return "<0.1%";
  return `${pct.toFixed(digits)}%`;
}
