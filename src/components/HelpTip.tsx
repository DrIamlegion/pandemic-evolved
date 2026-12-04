import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ReactNode } from "react";

interface Props {
  /** Classes of the element the tip belongs to (a readout row). */
  className: string;
  text: string;
  children: ReactNode;
  /** Which edge to hang the tip from; the capacity row is right-aligned. */
  align?: "left" | "right";
}

/**
 * Readout explanation that opens on hover, on keyboard focus *and* on a tap, so
 * the help text is neither mouse-only nor pointer-only. It renders into a portal
 * because the theatre cards carry `backdrop-filter`, which makes every card its own
 * stacking context — a tip nested inside one gets painted over by its neighbours.
 */
export function HelpTip({ className, text, children, align = "left" }: Props) {
  const id = useId();
  const host = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  // The tap handler runs before the next render, so it reads the open state from this ref rather
  // than from `pos` in its closure: a second tap on the row closes what the first one opened.
  const openRef = useRef(false);
  openRef.current = pos !== null;

  const show = () => {
    const rect = host.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(268, window.innerWidth - 24);
    const left = align === "right" ? rect.right - width : rect.left;
    setPos({
      left: Math.max(12, Math.min(window.innerWidth - width - 12, left)),
      top: rect.bottom + 8,
    });
  };

  // A finger has no hover, and a tap that only focused the row would leave the tip as the
  // mouse-only affordance it was meant to replace. While the card is up, any tap outside the row
  // closes it; a tap on the row itself toggles it (the pointerdown below).
  useEffect(() => {
    if (!pos) return;
    const onDown = (event: PointerEvent) => {
      if (host.current?.contains(event.target as Node)) return;
      setPos(null);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [pos]);

  return (
    <div
      ref={host}
      className={`${className} help-host`}
      tabIndex={0}
      role="note"
      aria-describedby={id}
      onFocus={show}
      onBlur={() => setPos(null)}
      onMouseEnter={show}
      onMouseLeave={() => setPos(null)}
      onPointerDown={(event) => {
        // A mouse keeps the hover behaviour above; a pen or finger toggles on tap instead.
        if (event.pointerType === "mouse") return;
        if (openRef.current) setPos(null);
        else show();
      }}
    >
      {children}
      <span id={id} className="sr-only">
        {text}
      </span>
      {pos &&
        createPortal(
          <div className="help-tip" style={{ left: pos.left, top: pos.top }}>
            {text}
          </div>,
          document.body,
        )}
    </div>
  );
}
