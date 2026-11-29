import { useEffect, useRef, useState } from "react";
import type { DnaBase } from "../game/sim";

/** The four bases, in the order a slot cycles through them. */
const BASES: DnaBase[] = ["A", "C", "G", "T"];

const RUNGS = 11;
/** DNA needed to fill the helix; the tree costs more, so it tops out mid-run. */
const FILL_TARGET = 260;
/** How long the unzipped signature stays on the strip after a click. */
const UNZIP_HOLD = 2600;

/** The ladder's own index, so CSS can stagger a pulse along it. */
const rungVars = (i: number) => ({ "--i": i }) as unknown as React.CSSProperties;

interface Props {
  dna: number;
  /** How many traits the strain already carries — the signature the strip reports. */
  markers?: number;
  /** The strain's own kind, for the readout's tail. */
  pathogen?: string;
  /**
   * The plate alone, without the forensic strip. The HUD and the theatre's DNA door already carry
   * the number in 20px type; the strip's "LOCUS MATCH" line there was a second readout in a cell
   * that has room for one, and it squeezed the cure cell until its label clipped.
   */
  compact?: boolean;
  /**
   * The sequence-alignment board, present only while a culture runs in the workbench. The compact
   * plate in the HUD and the theatre never gets one: those cells hold a number, not a bench.
   */
  alignment?: { target: DnaBase[]; start: DnaBase[]; stabilized: boolean } | null;
  /** Called when the three slots match the target; the run decides whether the day comes off. */
  onAlign?: (answer: DnaBase[]) => void;
}

/**
 * The DNA plate: a double strand whose lit rungs are the strands you can afford.
 *
 * It moves on its own — the rungs pulse in sequence, like a chain being read — and it answers the
 * pointer: the ladder leans toward the cursor, a rung under the hand is marked and counted, and a
 * click unzips it from the bottom up. Under the plate rides the forensic strip: the strain's
 * signature, read from the markers the run has already bought, and the isolated sequence while the
 * ladder is open. Nothing here touches the game.
 */
export function DnaHelix({
  dna,
  markers = 0,
  pathogen,
  compact = false,
  alignment = null,
  onAlign,
}: Props) {
  const fill = Math.max(0, Math.min(1, dna / FILL_TARGET));
  const rows = Array.from({ length: RUNGS }, (_, i) => i);
  const svg = useRef<SVGSVGElement | null>(null);
  const timer = useRef<number | null>(null);
  const hold = useRef<number | null>(null);
  const [rung, setRung] = useState<number | null>(null);
  const [unzipped, setUnzipped] = useState(false);
  const [slots, setSlots] = useState<DnaBase[]>(() => alignment?.start ?? []);

  // The board follows the culture: a new dish (new target) starts from its own beginning. The same
  // target on the next render is the same board, so a completed slot never resets mid-alignment.
  const targetKey = alignment ? alignment.target.join("") : "";
  useEffect(() => {
    setSlots(alignment?.start ?? []);
  }, [targetKey]);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      if (hold.current !== null) window.clearTimeout(hold.current);
    },
    [],
  );

  const strand = (offset: number) =>
    rows
      .map((i) => {
        const y = 6 + i * 5;
        const phase = (i / (RUNGS - 1)) * Math.PI * 2 + offset;
        const x = 17 + Math.sin(phase) * 10;
        return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y}`;
      })
      .join(" ");

  /** Where the pointer is, as a fraction of the plate from its middle. Written straight to the
   *  element: this runs on every move, and a React render per pixel would be waste. */
  const lean = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--hx", ((e.clientX - box.left) / box.width - 0.5).toFixed(2));
    e.currentTarget.style.setProperty("--hy", ((e.clientY - box.top) / box.height - 0.5).toFixed(2));
  };

  const settle = (e: React.PointerEvent<SVGSVGElement>) => {
    e.currentTarget.style.setProperty("--hx", "0");
    e.currentTarget.style.setProperty("--hy", "0");
  };

  /** Unzip the ladder. The class is toggled by hand so a second click restarts the keyframes
   *  instead of doing nothing while the first run is still going; the strip holds the isolated
   *  signature for as long as the strands are apart. */
  const replicate = () => {
    const el = svg.current;
    if (!el) return;
    el.classList.remove("is-replicating");
    void el.getBoundingClientRect();
    el.classList.add("is-replicating");
    setUnzipped(true);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => el.classList.remove("is-replicating"), 1100);
    if (hold.current !== null) window.clearTimeout(hold.current);
    hold.current = window.setTimeout(() => setUnzipped(false), UNZIP_HOLD);
  };

  /**
   * Turn one base-pair slot. A click, Enter and Space go forward; the arrows move both ways. The
   * answer is checked here, after the new slots are known, so the run hears one exact match.
   */
  const turn = (index: number, step: number) => {
    if (!alignment) return;
    const next = slots.slice();
    const at = BASES.indexOf(slots[index]);
    next[index] = BASES[(at + step + BASES.length) % BASES.length];
    setSlots(next);
    if (next.every((base, i) => base === alignment.target[i])) onAlign?.(next);
  };

  const signature = unzipped
    ? `SEQUENCE UNZIPPED — ${(pathogen ?? "strain").toUpperCase()} SIGNATURE ISOLATED`
    : rung !== null
      ? `LOCUS MATCH // RUNG ${String(rung + 1).padStart(2, "0")}/11 — ${markers} ACTIVE MARKERS`
      : `LOCUS MATCH // ${markers} ACTIVE MARKERS`;

  return (
    <>
      <svg
        ref={svg}
        className="helix"
        viewBox="0 0 34 62"
        aria-hidden="true"
        onPointerMove={lean}
        onPointerLeave={settle}
        onClick={replicate}
      >
        <path className="helix-strand" d={strand(0)} />
        <path className="helix-strand dim" d={strand(Math.PI)} />
        <g className="helix-rungs">
          {rows.map((i) => {
            const y = 6 + i * 5;
            const phase = (i / (RUNGS - 1)) * Math.PI * 2;
            const x1 = 17 + Math.sin(phase) * 10;
            const x2 = 17 - Math.sin(phase) * 10;
            return (
              <line
                key={i}
                x1={x1}
                y1={y}
                x2={x2}
                y2={y}
                style={rungVars(i)}
                className={`helix-rung${i / (RUNGS - 1) < fill ? " lit" : ""}${
                  rung === i ? " is-read" : ""
                }`}
              />
            );
          })}
        </g>
        {/* The rungs are 1px wide lines, so the hand needs a band to land on: one transparent
            strip per locus, read on hover and click. */}
        <g className="helix-hits">
          {rows.map((i) => (
            <rect
              key={i}
              x="1"
              y={3.5 + i * 5}
              width="32"
              height="5"
              onPointerEnter={() => setRung(i)}
              onPointerLeave={() => setRung((cur) => (cur === i ? null : cur))}
            />
          ))}
        </g>
      </svg>
      {!compact && alignment
        ? alignment.stabilized
          ? (
              <p className="helix-sig is-aligned" role="status">
                SEQUENCE STABILIZED (-1D)
              </p>
            )
          : (
              <div
                className="helix-align"
                role="group"
                aria-label="Align the genomic sequence, one day off the culture"
              >
                <span className="hx-target" title="Match the three slots to these bases">
                  ALIGN <b>{alignment.target.join("")}</b>
                </span>
                <span className="hx-slots">
                  {slots.map((base, i) => (
                    <button
                      key={i}
                      type="button"
                      className={`hx-slot${base === alignment.target[i] ? " is-hit" : ""}`}
                      aria-label={`Base pair ${i + 1}: ${base}, target ${alignment.target[i]}`}
                      title="Cycle the base · arrows move both ways"
                      onClick={() => turn(i, 1)}
                      onKeyDown={(e) => {
                        if (e.key === "ArrowUp" || e.key === "ArrowRight" || e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          turn(i, 1);
                        } else if (e.key === "ArrowDown" || e.key === "ArrowLeft") {
                          e.preventDefault();
                          turn(i, -1);
                        }
                      }}
                    >
                      {base}
                    </button>
                  ))}
                </span>
              </div>
            )
        : !compact && (
            <p
              className={`helix-sig${unzipped ? " is-unzipped" : ""}`}
              role="status"
              title={signature}
            >
              {signature}
            </p>
          )}
    </>
  );
}
