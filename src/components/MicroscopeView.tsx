import { useRef, useState } from "react";
import { assetUrl } from "../assetUrl.ts";
import { useFlashClass } from "./useFlashClass";

/** Where the infected cell sits in the plate, in the 200-unit overlay space. */
const CELL = { x: 135, y: 110, r: 38 };

/** The plate is read in field units, not pixels: the overlay's own 200-unit space. */
const FIELD = 200;

/** Staggered so the three virions do not arrive as one block. */
const INCOMER_LAGS = ["0s", "0.35s", "0.7s"];

/** Where each daughter flies when the membrane lets go. */
const DAUGHTERS = [
  { dx: "34px", dy: "-20px" },
  { dx: "26px", dy: "26px" },
  { dx: "-6px", dy: "38px" },
  { dx: "44px", dy: "6px" },
  { dx: "12px", dy: "-30px" },
  { dx: "-26px", dy: "18px" },
];

const offsets = (dx: string, dy: string, lag?: string) =>
  ({ "--dx": dx, "--dy": dy, ...(lag ? { "--lag": lag } : {}) }) as unknown as React.CSSProperties;

const pad = (n: number) => String(Math.round(n)).padStart(3, "0");

/**
 * A live micrograph, read as a forensic instrument. The plate is a dark-field image; over it runs
 * one infection cycle, timed in CSS (`--cycle`): particles drift in, heat builds in the cell they
 * land on, the membrane lets go, and the daughters scatter.
 *
 * The hand gets a crosshair loupe: it rides the pointer inside the circle, magnifies the patch under
 * it, and the two corner readouts count the slide in the overlay's own 200-unit field. Clicking the
 * field still forces that last step — the microscope is the one instrument on the page that answers
 * to the hand twice over.
 */
export function MicroscopeView({
  strain,
  titration = null,
  onTitrate,
}: {
  strain: string;
  /**
   * The media titration, while a dish is running. `read` maps the two dials onto 0–100 resonance;
   * the run owns the window, so the plate only has to show the number it is given.
   */
  titration?: { done: boolean; window: number; read: (ph: number, temp: number) => number } | null;
  /** Hand the two dials to the run; true when they were inside the window. */
  onTitrate?: (ph: number, temp: number) => boolean;
}) {
  const field = useRef<HTMLSpanElement | null>(null);
  const coords = useRef<HTMLSpanElement | null>(null);
  const flash = useFlashClass(1000);
  // The calibration strip: two dials and the resonance they read. Local, because a half-turned
  // dial is not a game state — nothing enters the run until CALIBRATE is pressed inside the window.
  const [cal, setCal] = useState(false);
  const [ph, setPh] = useState(6.9);
  const [temp, setTemp] = useState(34.5);
  const reading = titration ? titration.read(ph, temp) : 0;
  const inWindow = titration ? reading >= titration.window : false;

  /**
   * One pointer handler, written straight to the DOM: the loupe follows at pointer rate, and a React
   * render per move would be waste on an instrument whose only job here is to track a hand. The two
   * readouts are a custom-property pair and one text node, so nothing else in the tree re-renders.
   */
  const track = (e: React.PointerEvent<HTMLButtonElement>) => {
    const el = field.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const fx = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    const fy = Math.min(1, Math.max(0, (e.clientY - box.top) / box.height));
    el.style.setProperty("--px", `${(fx * 100).toFixed(2)}%`);
    el.style.setProperty("--py", `${(fy * 100).toFixed(2)}%`);
    el.classList.add("is-tracking");
    if (coords.current) coords.current.textContent = `X ${pad(fx * FIELD)} · Y ${pad(fy * FIELD)}`;
  };

  /** Off the plate the loupe goes away, but the slide keeps the last coordinate it was read at. */
  const settle = () => field.current?.classList.remove("is-tracking");

  return (
    <div className="mx">
      <button
        type="button"
        className="mx-lens"
        onClick={() => flash(field.current, "is-hitting")}
        onPointerMove={track}
        onPointerLeave={settle}
        aria-label={`${strain} micrograph. Force lysis of the infected cell.`}
        title="Force lysis"
      >
        <span className="mx-field" ref={field}>
          <img className="mx-shot" src={assetUrl("micrograph.jpg")} alt="" />
          <svg className="mx-overlay" viewBox="0 0 200 200" aria-hidden="true">
            <defs>
              <radialGradient id="mx-hot" cx="0.5" cy="0.5" r="0.5">
                <stop offset="0" stopColor="#e59a3c" stopOpacity="0.6" />
                <stop offset="0.55" stopColor="#dc4c4c" stopOpacity="0.22" />
                <stop offset="1" stopColor="#dc4c4c" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="mx-burst-ring" cx="0.5" cy="0.5" r="0.5">
                <stop offset="0.6" stopColor="#ffd9a0" stopOpacity="0" />
                <stop offset="0.85" stopColor="#e59a3c" stopOpacity="0.9" />
                <stop offset="1" stopColor="#dc4c4c" stopOpacity="0" />
              </radialGradient>
              <clipPath id="mx-clip">
                <circle cx="100" cy="100" r="100" />
              </clipPath>
            </defs>

            <g clipPath="url(#mx-clip)">
              <circle className="mx-heat" cx={CELL.x} cy={CELL.y} r={CELL.r + 14} fill="url(#mx-hot)" />

              <g className="mx-invaders">
                {INCOMER_LAGS.map((lag) => (
                  <circle
                    key={lag}
                    className="mx-virion"
                    style={offsets("0px", "0px", lag)}
                    cx={CELL.x}
                    cy={CELL.y}
                    r="3.4"
                  />
                ))}
              </g>

              <circle
                className="mx-ring"
                cx={CELL.x}
                cy={CELL.y}
                r={CELL.r + 6}
                fill="url(#mx-burst-ring)"
              />

              {DAUGHTERS.map((p, i) => (
                <circle
                  key={`${p.dx}${p.dy}`}
                  className="mx-child"
                  style={offsets(p.dx, p.dy, `${i * 0.05}s`)}
                  cx={CELL.x}
                  cy={CELL.y}
                  r="2.8"
                />
              ))}

              {/* Instrument: a scanning bar and the reticle it is aimed through. */}
              <rect className="mx-scan" x="0" y="0" width="200" height="6" />
              <g className="mx-reticle">
                <line x1="100" y1="18" x2="100" y2="30" />
                <line x1="100" y1="170" x2="100" y2="182" />
                <line x1="18" y1="100" x2="30" y2="100" />
                <line x1="170" y1="100" x2="182" y2="100" />
                <circle cx="100" cy="100" r="54" />
              </g>
            </g>
          </svg>
          <span className="mx-grain" />

          {/* The forensic layer: a magnifying crosshair on the slide, and the two readouts an
              operator would call out — where the loupe is, and what the optics are set to. */}
          <span
            className="mx-loupe"
            aria-hidden="true"
            style={{ backgroundImage: `url("${assetUrl("micrograph.jpg")}")` }}
          />
          <span className="mx-csi" aria-hidden="true">
            <b ref={coords}>X 100 · Y 100</b>
          </span>
        </span>
        <span className="mx-bar" aria-hidden="true">
          10 µm
        </span>
      </button>
      <span className="mx-meta" title={`Brightfield · 400× objective · ${strain}`}>
        <b>OPTICAL SCAN</b> // 1200×
      </span>

      {/* The bench protocol rides on the plate, not under it: the bay has no room for a fourth
          block, so both the trigger and the strip sit over the lens and the column never grows. */}
      {titration &&
        (titration.done ? (
          <span className="mx-chip is-done" role="status">
            TITRATION YIELD // +2 DNA
          </span>
        ) : (
          <button
            type="button"
            className={`mx-chip mx-titrate${cal ? " is-open" : ""}`}
            aria-expanded={cal}
            aria-label="Titrate the culture media for two extra DNA"
            title="Bring the media into resonance for two extra DNA"
            onClick={() => setCal((open) => !open)}
          >
            TITRATE CULTURE <b>+2 DNA</b>
          </button>
        ))}

      {cal && titration && !titration.done && (
        <div className="mx-cal" role="group" aria-label="Culture media titration">
          <div className="mx-cal-head">
            <span>RESONANCE</span>
            <b className={inWindow ? "is-hot" : ""}>{reading}%</b>
            <button
              type="button"
              className="mx-cal-x"
              aria-label="Close titration"
              onClick={() => setCal(false)}
            >
              ×
            </button>
          </div>
          <label className="mx-cal-row">
            <span>pH</span>
            <input
              type="range"
              min={6.2}
              max={7.8}
              step={0.05}
              value={ph}
              onChange={(e) => setPh(Number(e.target.value))}
              aria-label={`pH, ${ph.toFixed(2)}`}
            />
            <b>{ph.toFixed(2)}</b>
          </label>
          <label className="mx-cal-row">
            <span>TEMP</span>
            <input
              type="range"
              min={32}
              max={42}
              step={0.1}
              value={temp}
              onChange={(e) => setTemp(Number(e.target.value))}
              aria-label={`Temperature, ${temp.toFixed(1)} degrees`}
            />
            <b>{temp.toFixed(1)}</b>
          </label>
          <div className="mx-cal-bar" aria-hidden="true">
            <i className={inWindow ? "is-hot" : ""} style={{ width: `${reading}%` }} />
          </div>
          <button
            type="button"
            className="mx-cal-run"
            disabled={!inWindow}
            title={inWindow ? "Titrate the media for two DNA" : `The dish resonates at ${titration.window}% or more`}
            onClick={() => {
              if (onTitrate?.(ph, temp)) setCal(false);
            }}
          >
            {inWindow ? "CALIBRATE // +2 DNA" : `HOLD ${titration.window}%`}
          </button>
        </div>
      )}
    </div>
  );
}
