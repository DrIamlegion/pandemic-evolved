import { useId, useRef, useState } from "react";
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
 * Readout explanation that opens on hover *and* on keyboard focus, so the help
 * text is not mouse-only. It renders into a portal because the theatre cards
 * carry `backdrop-filter`, which makes every card its own stacking context — a
 * tip nested inside one gets painted over by its neighbours.
 */
export function HelpTip({ className, text, children, align = "left" }: Props) {
  const id = useId();
  const host = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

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
