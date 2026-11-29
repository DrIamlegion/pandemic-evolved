import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EndScreen } from "../src/components/EndScreen";
import { NewsReport } from "../src/components/NewsReport";
import { startGame, stepDay, totals } from "../src/game/sim";

/**
 * Renders the real end screen to markup, so the parts of it that only appear
 * after a full run (graphs, replay, share and challenge controls, unlocks) are
 * still covered by a test.
 */
export function renderReport(opts: { dormant?: boolean } = {}): string {
  const st = startGame({
    diseaseName: "HARNESS",
    pathogen: "bacteria",
    difficulty: "normal",
    origin: "usa",
    seed: 3,
  });
  for (let i = 0; i < 8; i++) stepDay(st);
  return renderToStaticMarkup(
    createElement(NewsReport, {
      bulletin: {
        id: 1,
        text: "WHO identifies HARNESS. Global cure research begins.",
        day: st.day,
        topic: "detection",
      },
      st,
      totals: totals(st),
      onClose: () => {},
      dormant: opts.dormant ?? false,
    }),
  );
}

export function renderEnd(opts: {
  /** The side the run was played from won; the phase is flipped for the world's chair below. */
  won?: boolean;
  mode?: "pathogen" | "cure";
  ending?: "collapse" | "cure" | "eradication" | "burnout";
  challenge?: boolean;
  unlocked?: string[];
}): string {
  const cure = opts.mode === "cure";
  const won = opts.won ?? false;
  const st = startGame({
    diseaseName: "HARNESS",
    pathogen: "bacteria",
    difficulty: "normal",
    origin: "usa",
    seed: 3,
    mode: opts.mode ?? "pathogen",
  });
  for (let i = 0; i < 12; i++) stepDay(st);
  // The world's chair wins when the pathogen's phase is `lost`, and a cure run can also end by
  // eradication, so the card is driven by both fields rather than by the phase alone.
  st.phase = cure === won ? "lost" : "won";
  st.ending = opts.ending ?? (won ? "cure" : "collapse");
  st.challenge = opts.challenge ? { deadPct: 12.5, day: 90 } : null;

  return renderToStaticMarkup(
    createElement(EndScreen, {
      st,
      totals: totals(st),
      onRestart: () => {},
      onReplay: () => {},
      shareUrl: "?seed=3&day=12",
      challengeUrl: "?seed=3&beat=0.00,12",
      unlocked: opts.unlocked ?? [],
    }),
  );
}
