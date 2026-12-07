import { useEffect, useReducer, useRef, useState } from "react";
import { MapView } from "./components/MapView";
import { echoFor, noEcho, raiseEcho, settleEcho } from "./game/echo";
import type { EchoState, MapEcho } from "./game/echo";
import { SidePanel, type LabSelection } from "./components/SidePanel";
import { StartScreen } from "./components/StartScreen";
import { TheatreChrome } from "./components/TheatreChrome";
import { TopBar } from "./components/TopBar";
import { EndScreen } from "./components/EndScreen";
import { CaseFile } from "./components/CaseFile";
import { InfiltrationModal } from "./components/InfiltrationModal";
import { FieldManualModal } from "./components/FieldManualModal";
import { BugReportModal } from "./components/BugReportModal";
import { TutorialCard } from "./components/TutorialCard";
import { RotateHint } from "./components/RotateHint";
import { HelpTip } from "./components/HelpTip";
import { DilemmaModal } from "./components/DilemmaModal";
import { titanIntercept } from "./game/titanBrief";
import { nextDilemma, resolveDilemma } from "./game/dilemmas";
import type { CrisisDilemma } from "./game/dilemmas";
import { backBriefing, loadBriefing, nextBriefing, saveBriefing } from "./game/tutorial";
import { DISCORD_INVITE_URL } from "./config";
import { browserSummary } from "./bugReport";
import { installCrashReporter } from "./game/telemetry";
import { AudioToggle } from "./components/AudioToggle";
import { LiveRegion } from "./components/LiveRegion";
import { NewsReport } from "./components/NewsReport";
import { ReplayBanner } from "./components/ReplayBanner";
import { useBulletin } from "./components/useBulletin";
import { useIntel } from "./components/useIntel";
import { configOf, fixtureSearch, readFixture, replayFixture } from "./game/fixture";
import { recordWin } from "./game/progress";
import { clearRun, recordFinishedRun, saveRun } from "./game/storage";
import { TOTAL_POP } from "./game/regions";
import { complexitySurcharge } from "./game/evolution";
import {
  BUBBLE,
  SPEED_MS,
  alignSequence,
  breachContainment,
  buyNode,
  cancelIncubation,
  collectFieldSample,
  expandIncubator,
  focusCulture,
  markCaseRead,
  startIncubation,
  fireSpore,
  popBubble,
  runCure,
  runInfiltration,
  runOperation,
  sellNode,
  startGame,
  stepDay,
  titrateCulture,
  totals,
  travelFactor,
} from "./game/sim";
import type { StartConfig } from "./game/sim";
import { useUnique } from "./game/unique";
import type { GameState, MoveRecord } from "./game/types";
import { OPERATIONS, operationBlocked } from "./game/ops";
import type { OperId } from "./game/ops";
import { INSTITUTION_ORDER, infiltrationChallenge, institutionEscalation } from "./game/institutions";
import {
  playAlertPulse,
  playMilestoneTick,
  playMutationLock,
  playSamplePing,
  toggleMuted,
  unlockAudio,
} from "./audio/soundscape";
import type { InfiltrationChallenge } from "./game/institutions";
import type { CureActionId } from "./game/cure";
import {
  cureDeltas,
  cureEchoLabel,
  deltaSummary,
  operationDeltas,
  operationEchoLabel,
} from "./game/preview";

/** How long an order's echo stays on the plate. Long enough to read one line, short enough that it
 *  never sits over the next decision. */
const ECHO_MS = 3600;

/**
 * A thumb needs a longer bubble than a pointer, and the bubble clock is a day count rather than a
 * timer, so the run has to carry the answer. It is set where a player's run is created or resumed:
 * `startGame`'s own default is what every sweep, fixture and replay keeps, which is what leaves the
 * calibrated tables and the seed-and-day promise untouched.
 */
function tuneBubbleLife(st: GameState) {
  const coarse =
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(pointer: coarse) and (hover: none)").matches
      : false;
  st.bubbleLife = coarse ? BUBBLE.touchLifeDays : BUBBLE.lifeDays;
}

/**
 * A dev-only switch for the recovery card: open `/?crash=render` and the first render throws, so the
 * boundary can be watched catching a real exception in a real browser instead of being replayed by
 * the suite. The `import.meta.env.DEV` guard is what keeps it out of `dist/`: a shipped build has no
 * way to force a crash on a player.
 */
function forceDevCrash(search: string): void {
  if (!import.meta.env.DEV || new URLSearchParams(search).get("crash") !== "render") return;
  throw new Error("Forced render crash (?crash=render) — the error boundary should be on screen");
}

export default function App() {
  forceDevCrash(window.location.search);
  const gameRef = useRef<GameState | null>(null);
  const [speed, setSpeed] = useState(1);
  const [selected, setSelected] = useState<string | null>(null);
  // The revision is the app's only signal that something in the run changed; the autosave effect
  // watches it, so a purchase and a day both reach disk without the simulation knowing about storage.
  const [rev, bump] = useReducer((n: number) => n + 1, 0);
  const [layout, setLayout] = useState<"classic" | "open">(() => {
    try {
      return window.localStorage.getItem("pandemic.layout") === "open" ? "open" : "classic";
    } catch {
      return "classic";
    }
  });
  const [page, setPage] = useState<"world" | "lab">(() =>
    window.location.hash === "#lab" ? "lab" : "world",
  );
  const [replaying, setReplaying] = useState(false);
  const [unlocked, setUnlocked] = useState<string[]>([]);
  const replayRef = useRef<{ moves: MoveRecord[]; cursor: number } | null>(null);
  const recordedRef = useRef(false);
  const labTitleRef = useRef<HTMLHeadingElement>(null);
  const labDoorRef = useRef<string | null>(null);
  // The laboratory's status bar reads the trait the dossier is reading; the panel reports it up.
  const [labTrait, setLabTrait] = useState<LabSelection | null>(null);
  // The casefile drawer: the run's evidence, opened over the workbench so it cannot push the bay or
  // the dossier into a scrollbar.
  const [caseOpen, setCaseOpen] = useState(false);
  // An operation waiting in the COVERT OPS terminal: the world's clock is held until it resolves.
  const [covert, setCovert] = useState<{
    op: OperId;
    region: string | null;
    challenge: InfiltrationChallenge;
  } | null>(null);
  const covertOrigin = useRef<HTMLElement | null>(null);
  // The manual sits above every screen, so it has its own layer instead of a per-page one.
  const [manualOpen, setManualOpen] = useState(false);
  // The field report is the manual's sibling: a layer above every screen, opened from the chrome.
  const [bugOpen, setBugOpen] = useState(false);
  // The first-run briefing: null while it is closed, otherwise the step on screen. The step lives
  // here and the dismissed flag in localStorage, so a replay does not re-enable the auto-open.
  const [briefing, setBriefing] = useState<number | null>(null);
  // Mid/endgame deterministic Crisis Dilemma waiting on the player's decision.
  const [dilemma, setDilemma] = useState<CrisisDilemma | null>(null);
  const resolvedDilemmasRef = useRef<Set<string>>(new Set());
  // A fixture is a link under review, not the player's run: it is never written over their save.
  const fixtureRef = useRef(false);
  // The last order, for the map's ripple and its BSL-4 readout. It is view state, not run state: the
  // simulation already applied the order, and the echo is only the plate saying it saw. It carries
  // the run it was raised on, so a restart, a resume or a replay cannot draw the old run's order
  // over the new map — the plate asks `echoFor` for *this* run's echo and gets nothing.
  const [echoState, setEchoState] = useState<EchoState<GameState>>(noEcho);
  const echoRef = useRef<EchoState<GameState>>(noEcho);
  const echoTimer = useRef<number | null>(null);
  const putEcho = (next: EchoState<GameState>) => {
    echoRef.current = next;
    setEchoState(next);
  };

  // The door has to be read before the page changes: once the world unmounts, its
  // button is gone and focus has already fallen back to <body>.
  const openLab = () => {
    // The world does not evolve a genome: in a cure run there is no laboratory page to open.
    if (gameRef.current?.mode === "cure") return;
    const el = document.activeElement as HTMLElement | null;
    labDoorRef.current = el?.closest<HTMLElement>("[data-lab-door]")?.dataset.labDoor ?? null;
    setPage("lab");
  };

  // The lab is a page with its own address, so a reload or the back button lands
  // where the player left off instead of dropping them into the map.
  useEffect(() => {
    const sync = () =>
      setPage(
        window.location.hash === "#lab" && gameRef.current?.mode !== "cure" ? "lab" : "world",
      );
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  useEffect(() => {
    const want = page === "lab" ? "#lab" : "";
    if (window.location.hash === want) return;
    // Both directions push an entry, so Back moves between the two pages instead
    // of landing on the same page twice.
    window.location.hash = want;
    if (!want) {
      // Drop the bare "#" left by clearing the fragment. This rewrites the entry
      // that was just pushed, so Back still reaches the laboratory.
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    }
  }, [page]);

  // Focus follows the page swap: the title takes it on arrival, and leaving hands
  // it back to whichever door was used, since that door's node was unmounted.
  useEffect(() => {
    if (page === "lab") {
      labTitleRef.current?.focus();
      return;
    }
    const door = labDoorRef.current;
    labDoorRef.current = null;
    if (door) document.querySelector<HTMLElement>(`[data-lab-door="${door}"]`)?.focus();
  }, [page]);

  const toggleLayout = () =>
    setLayout((cur) => {
      const next = cur === "open" ? "classic" : "open";
      try {
        window.localStorage.setItem("pandemic.layout", next);
      } catch {
        // Blocked storage only costs persistence, never the layout switch itself.
      }
      if (next === "classic") setPage("world");
      return next;
    });

  // Game clock. Interval rather than animation frames so the simulation keeps
  // running when the tab is backgrounded and throttled; elapsed time is caught up.
  useEffect(() => {
    let last = performance.now();
    let acc = 0;

    const id = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.min(now - last, 2000);
      last = now;
      const st = gameRef.current;
      let dirty = false;

      if (st) {
        // A blocking card holds the clock too: the map cannot be read behind it, and an award that
        // ran out under a modal is exactly the loss the briefing promises does not happen.
        if (
          st.phase === "playing" &&
          speed > 0 &&
          !(page === "lab" && st.mode !== "cure") &&
          !covert &&
          !dilemma &&
          !caseOpen &&
          !manualOpen &&
          !bugOpen
        ) {
          acc += dt;
          let guard = 0;
          while (acc >= SPEED_MS[speed] && guard++ < 24 && st.phase === "playing") {
            acc -= SPEED_MS[speed];
            stepDay(st);
            dirty = true;
            // A replay re-simulates the run and re-applies the recorded moves on
            // the day they were made, so the map plays back what actually happened.
            // It outlives its last move: the run still has days to simulate, and
            // only STOP or a new outbreak ends the replay.
            const replay = replayRef.current;
            if (replay) {
              while (
                replay.cursor < replay.moves.length &&
                replay.moves[replay.cursor].day <= st.day
              ) {
                const move = replay.moves[replay.cursor++];
                if (move.sold) sellNode(st, move.nodeId);
                else buyNode(st, move.nodeId);
              }
            }
          }
        } else {
          acc = 0;
        }
      }

      if (dirty) bump();
    }, 120);

    return () => window.clearInterval(id);
  }, [speed, page, covert, dilemma, caseOpen, manualOpen, bugOpen]);

  // Dev entry: ?seed=…&day=… boots a reproducible state instead of the start
  // screen, so a UI state can be reviewed without playing up to it.
  useEffect(() => {
    const fixture = readFixture(window.location.search);
    if (!fixture) return;
    fixtureRef.current = true;
    gameRef.current = replayFixture(fixture);
    if (fixture.config.mode === "cure") setPage("world");
    setSelected(fixture.config.origin);
    setSpeed(fixture.paused ? 0 : 1);
    bump();
  }, []);

  const st = gameRef.current;

  // Autosave: one debounced write after the last change, plus one when the tab goes away. A finished
  // run clears the slot instead, so the setup screen only ever offers a run that can still be played.
  const saveTimer = useRef<number | null>(null);
  useEffect(() => {
    const game = gameRef.current;
    if (!game) return;
    if (game.phase !== "playing") {
      // A fixture is a link under review: its ending must not delete the run the player left saved.
      if (!fixtureRef.current) clearRun();
      return;
    }
    if (fixtureRef.current || replayRef.current) return;
    if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      const live = gameRef.current;
      if (live && live.phase === "playing" && !fixtureRef.current && !replayRef.current) saveRun(live);
    }, 900);
    return () => {
      if (saveTimer.current !== null) window.clearTimeout(saveTimer.current);
    };
  }, [rev, page]);

  useEffect(() => {
    const flush = () => {
      const live = gameRef.current;
      if (live && live.phase === "playing" && !fixtureRef.current && !replayRef.current) saveRun(live);
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("beforeunload", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      window.removeEventListener("beforeunload", flush);
    };
  }, []);

  // One milestone feed drives both the spoken line and the broadcast insert.
  const [bulletin, dismissBulletin] = useBulletin(st, speed);
  // The optional live desk: an upgrade to the same bulletin, never a second story.
  const intel = useIntel(st, bulletin);

  // Cues are announcements, not inputs: each effect watches a number the run already publishes and
  // plays only when it moves. Nothing here feeds back into the simulation.
  const sampleCount = useRef(0);
  useEffect(() => {
    const count = gameRef.current?.fieldSamples.length ?? 0;
    if (count > sampleCount.current) playSamplePing();
    sampleCount.current = count;
  }, [rev]);

  const landedCulture = useRef<string | null>(null);
  useEffect(() => {
    const last = gameRef.current?.lastCulture;
    const key = last ? `${last.nodeId}:${last.day}` : null;
    if (key && key !== landedCulture.current) playMutationLock();
    landedCulture.current = key;
  }, [rev]);

  const institutionLevels = useRef<Record<string, string>>({});
  useEffect(() => {
    const game = gameRef.current;
    if (!game) return;
    let escalated = false;
    for (const id of INSTITUTION_ORDER) {
      const level = institutionEscalation(game, id).level;
      if (institutionLevels.current[id] !== level && (level === "HEIGHTENED" || level === "LOCKDOWN")) {
        escalated = true;
      }
      institutionLevels.current[id] = level;
    }
    if (escalated) playAlertPulse();
  }, [rev]);

  const lastBulletin = useRef<number | null>(null);
  useEffect(() => {
    const id = bulletin?.id ?? null;
    if (id === null || id === lastBulletin.current) return;
    lastBulletin.current = id;
    playMilestoneTick();
  }, [bulletin]);

  // Audio starts on the player's first gesture, never on load: the engine is built lazily and a
  // suspended context is resumed from the listeners `unlockAudio` installs.
  useEffect(() => {
    unlockAudio();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A field with focus keeps its keys, and browser/OS chords stay the browser's.
      const target = e.target as HTMLElement | null;
      const typing =
        Boolean(target) &&
        (target!.tagName === "INPUT" ||
          target!.tagName === "TEXTAREA" ||
          target!.tagName === "SELECT" ||
          target!.isContentEditable);
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      // The terminal owns every key while it is open, Esc and Tab included.
      if (covert) return;
      // The report card is a form: its own Esc closes it, and `?` must type a question mark here.
      if (bugOpen) return;
      // The manual opens from anywhere — setup screen, world, laboratory — and holds Esc while it is
      // up, so the laboratory's own Esc cannot fire underneath it.
      if (manualOpen) {
        // `?` toggles it shut as well as open; Esc is the layer's own close.
        if (e.key === "Escape" || e.key === "?") setManualOpen(false);
        return;
      }
      // The briefing yields to one key, and only one: Esc closes it and remembers that it was
      // closed, so it never reappears under the player's hands mid-run.
      if (briefing !== null && e.key === "Escape") {
        setBriefing(null);
        saveBriefing({ step: briefing, done: true });
        return;
      }
      if (e.key === "?") {
        e.preventDefault();
        setManualOpen(true);
        return;
      }
      if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        toggleMuted();
        return;
      }

      // The laboratory page holds the clock and has no map controls. Esc and L back out of it;
      // Esc closes the dossier drawer first, so one key backs out of the top layer.
      if (page === "lab" && gameRef.current?.mode !== "cure") {
        if (e.key === "Escape" || e.key === "l" || e.key === "L") {
          if (caseOpen) {
            setCaseOpen(false);
            return;
          }
          setPage("world");
        }
        return;
      }
      if (!gameRef.current || gameRef.current.phase !== "playing") return;
      const key = e.key.toLowerCase();
      if (e.code === "Space") {
        e.preventDefault();
        setSpeed((s) => (s === 0 ? 1 : 0));
      } else if (e.key === "1" || e.key === "2" || e.key === "3") {
        setSpeed(Number(e.key));
      } else if (e.key === "0") {
        setSpeed(0);
      } else if (key === "l") {
        // L is the laboratory, as the door's own label reads; the layout keeps Shift+L.
        if (e.shiftKey) toggleLayout();
        else openLab();
      } else if (key === "e") {
        openLab();
      } else if (key === "b") {
        handleBankAllDna();
      } else if (e.key === "Escape" && bulletin) {
        // The news desk is the world's only dismissable layer: Esc closes it, never the run.
        dismissBulletin();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [page, caseOpen, bulletin, dismissBulletin, covert, manualOpen, bugOpen, briefing]);

  const handleStart = (cfg: StartConfig) => {
    // A player's run always has an opponent; the calibrated sweeps and fixtures call `startGame`
    // without this flag, which is what keeps their numbers the numbers they were measured at.
    clearRun();
    const game = startGame({ ...cfg, titan: true, live: true });
    gameRef.current = game;
    tuneBubbleLife(game);
    fixtureRef.current = false;
    setSelected(cfg.origin);
    setSpeed(1);
    // The drawer, the terminal and the lab's reading belong to a run: a new one opens clean.
    setCaseOpen(false);
    setCovert(null);
    setDilemma(null);
    resolvedDilemmasRef.current = new Set();
    setLabTrait(null);
    setPage("world");
    // First run on this browser, and only that one: a dismissed briefing stays dismissed.
    if (!loadBriefing().done) setBriefing(0);
    bump();
  };

  // Resume the autosaved run. It arrives paused, so the world does not spend days while the player
  // reads the map they left; the clock is theirs to start.
  const handleContinue = (saved: GameState) => {
    gameRef.current = saved;
    tuneBubbleLife(saved);
    fixtureRef.current = false;
    replayRef.current = null;
    recordedRef.current = false;
    setReplaying(false);
    setUnlocked([]);
    setSelected(saved.origin);
    setSpeed(0);
    setCaseOpen(false);
    setCovert(null);
    setDilemma(null);
    resolvedDilemmasRef.current = new Set();
    setLabTrait(null);
    if (saved.mode === "cure") setPage("world");
    if (!loadBriefing().done) setBriefing(0);
    bump();
  };

  const handleBuy = (nodeId: string) => {
    const game = gameRef.current;
    if (!game) return;
    if (buyNode(game, nodeId)) bump();
  };

  // The lab grows what the player picks: the DNA is reserved and the trait lands on the culture's
  // last day (see `startIncubation`). The rail's own purchases and the clone bench stay immediate.
  const handleIncubate = (nodeId: string) => {
    const game = gameRef.current;
    if (game && startIncubation(game, nodeId)) bump();
  };

  const handleCancelCulture = (nodeId?: string) => {
    const game = gameRef.current;
    if (game && cancelIncubation(game, nodeId)) bump();
  };

  // The incubation matrix: one more dish for the rest of the run, and the lens that picks which
  // running culture the bench protocols are tuning.
  const handleExpandIncubator = () => {
    const game = gameRef.current;
    if (game && expandIncubator(game)) bump();
  };

  const handleFocusCulture = (nodeId: string) => {
    const game = gameRef.current;
    if (game && focusCulture(game, nodeId)) bump();
  };

  // The two optional bench protocols. Both live on the culture the bay already shows, so nothing
  // here touches the clock, the sweeps or the replay: a player who ignores them runs the old dish.
  const handleAlignSequence = (answer: string[]) => {
    const game = gameRef.current;
    if (game && alignSequence(game, answer)) {
      playMutationLock();
      bump();
    }
  };

  const handleTitrateCulture = (ph: number, temp: number) => {
    const game = gameRef.current;
    if (!game || !titrateCulture(game, ph, temp)) return false;
    playMutationLock();
    bump();
    return true;
  };

  // Opening the file is reading the new evidence: the badge clears in the run itself, so it survives
  // a page swap or a reload rather than living in this component.
  const toggleCaseFile = () => {
    const opening = !caseOpen;
    const game = gameRef.current;
    if (opening && game) markCaseRead(game);
    setCaseOpen(opening);
  };

  const handleSell = (nodeId: string) => {
    const game = gameRef.current;
    if (game && sellNode(game, nodeId)) bump();
  };

  const handleSpore = () => {
    const game = gameRef.current;
    if (game && fireSpore(game)) bump();
  };

  // The laboratory's special tab: the pathogen's own power. The rules it switches on live in
  // `unique.ts` and are read by the tick only while the power is active.
  const handleUnique = () => {
    const game = gameRef.current;
    if (!game) return null;
    const result = useUnique(game);
    if (!result.ok) return null;
    bump();
    return result.headline;
  };

  /**
   * Say what just landed, on the plate and in the readout, then forget it. The timer is cleared on
   * the next order so two echoes never stack, and on unmount so a closed tab holds no callback.
   */
  const emitEcho = (tone: MapEcho["tone"], regionId: string | null, label: string, detail: string) => {
    const run = gameRef.current;
    if (!run) return;
    const next = raiseEcho(echoRef.current, run, { tone, regionId, label, detail });
    const echo = next.active;
    if (!echo) return;
    putEcho(next);
    if (echoTimer.current !== null) window.clearTimeout(echoTimer.current);
    // The timeout carries its own id: an older timer that fires late must not clear the echo raised
    // after it.
    echoTimer.current = window.setTimeout(() => {
      const settled = settleEcho(echoRef.current, echo.id);
      if (settled !== echoRef.current) putEcho(settled);
    }, ECHO_MS);
  };

  useEffect(
    () => () => {
      if (echoTimer.current !== null) window.clearTimeout(echoTimer.current);
    },
    [],
  );

  // The crash net: a screen that throws, or a promise nothing caught, is packaged with the run that
  // was open and offered as a one-click issue. Installed once, and it reads the run through the same
  // ref the rest of the app draws from, so the record names the chair, day and seed that broke.
  useEffect(
    () =>
      installCrashReporter(() => gameRef.current, { browser: browserSummary(navigator.userAgent) }),
    [],
  );

  // An order against a body opens the terminal; the wave and the rollout are aimed at the world and
  // stay one click, because there is no institution to get past.
  const handleOperation = (id: OperId, region: string | null) => {
    const game = gameRef.current;
    if (!game) return;
    const target = OPERATIONS[id].target;
    if (target) {
      if (operationBlocked(game, id, region)) return;
      covertOrigin.current = document.activeElement as HTMLElement | null;
      setCovert({ op: id, region, challenge: infiltrationChallenge(game, target, id) });
      return;
    }
    const lines = operationDeltas(game, id, region);
    if (runOperation(game, id, region) === null) {
      bump();
      emitEcho("ops", region, operationEchoLabel(id), deltaSummary(lines));
    }
  };

  // Focus goes back to the order that opened the terminal. That button is on cooldown as soon as the
  // order lands, and a disabled button cannot take focus, so the fallback is the next live order and
  // then the room's own tab.
  const closeCovert = () => {
    const op = covert?.op;
    const origin = covertOrigin.current;
    setCovert(null);
    window.requestAnimationFrame(() => {
      const next =
        document.querySelector<HTMLElement>(`[data-op="${op}"]:not(:disabled)`) ??
        document.querySelector<HTMLElement>(".ops-rows .opc-cta:not(:disabled)") ??
        document.querySelector<HTMLElement>(".side-tabs [aria-selected=\"true\"]") ??
        origin;
      next?.focus();
    });
  };

  const handleCure = (id: CureActionId, region: string | null) => {
    const game = gameRef.current;
    if (!game) return;
    const lines = cureDeltas(game, id, region);
    if (runCure(game, id, region) === null) {
      bump();
      // Funding the labs spends on the world, so it echoes at the plate's centre: no country owns it.
      emitEcho("cure", id === "lab" ? null : region, cureEchoLabel(id), deltaSummary(lines));
    }
  };

  const handleBubble = (id: number) => {
    const game = gameRef.current;
    if (game && popBubble(game, id)) {
      playSamplePing();
      bump();
    }
  };

  // The map's own harvest: a field sample is DNA lying in a country, paid the moment it is clicked.
  const handleSample = (id: string) => {
    const game = gameRef.current;
    if (game && collectFieldSample(game, id)) {
      playSamplePing();
      bump();
    }
  };

  // One-click / hotkey (B) sweep of every waiting DNA award and field sample on the map.
  const handleBankAllDna = () => {
    const game = gameRef.current;
    if (!game || game.phase !== "playing" || game.mode !== "pathogen") return;
    const before = game.dna;
    const bubbleIds = game.bubbles.map((b) => b.id);
    const sampleIds = game.fieldSamples.map((s) => s.id);
    let collected = 0;
    for (const id of bubbleIds) {
      if (popBubble(game, id)) collected += 1;
    }
    for (const id of sampleIds) {
      if (collectFieldSample(game, id)) collected += 1;
    }
    if (collected > 0) {
      const gained = Math.round(game.dna - before);
      playSamplePing();
      emitEcho("ops", null, "DNA BANKED", `+${gained} DNA collected from ${collected} pickup${collected === 1 ? "" : "s"}`);
      bump();
    }
  };

  // A sealed border is not the end of the route: four DNA buys a corridor into the neighbour.
  const handleBreach = (region: string) => {
    const game = gameRef.current;
    if (game && breachContainment(game, region) === null) bump();
  };

  const handleReplay = () => {
    const game = gameRef.current;
    if (!game || !game.moves.length) return;
    const moves = [...game.moves];
    // A replay is the player's run played again, so it keeps the player's rules: without `live` its
    // awards expire on the sweep's one-day clock and its field samples never spawn.
    const fresh = startGame({ ...configOf(game), seed: game.seed, live: true });
    tuneBubbleLife(fresh);
    gameRef.current = fresh;
    replayRef.current = { moves, cursor: 0 };
    recordedRef.current = true;
    setReplaying(true);
    setUnlocked([]);
    setSpeed(2);
    setSelected(game.origin);
    bump();
  };

  const exitReplay = () => {
    replayRef.current = null;
    setReplaying(false);
  };

  // "New outbreak" comes back here, and that path should land focus on the setup
  // instead of the body; a first page load should not steal focus.
  const restartedRef = useRef(false);

  const handleRestart = () => {
    restartedRef.current = true;
    clearRun();
    gameRef.current = null;
    replayRef.current = null;
    recordedRef.current = false;
    setReplaying(false);
    setUnlocked([]);
    setDilemma(null);
    resolvedDilemmasRef.current = new Set();
    setSelected(null);
    setSpeed(1);
    // Everything the last run had open is closed with it: the drawer, the covert terminal, the lab's
    // reading and the briefing step all name a state a new outbreak does not have.
    setCaseOpen(false);
    setCovert(null);
    setLabTrait(null);
    setPage("world");
    setBriefing(null);
    bump();
  };

  // Unlocks are recorded once, when a run ends.
  const phase = st?.phase ?? null;
  useEffect(() => {
    const game = gameRef.current;
    if (!game || game.phase === "playing" || recordedRef.current) return;
    recordedRef.current = true;
    // The career record counts the run whichever side won, and the autosave goes with it: a finished
    // run is not one the setup screen should offer to resume.
    recordFinishedRun(game);
    if (!fixtureRef.current) clearRun();
    const won = game.mode === "cure" ? game.phase === "lost" : game.phase === "won";
    setUnlocked(won ? recordWin(game).unlocked : []);
  }, [phase]);

  // Mid/endgame Crisis Dilemmas: trigger deterministically once per threshold in live runs.
  useEffect(() => {
    const game = gameRef.current;
    if (
      !game ||
      !game.live ||
      game.phase !== "playing" ||
      fixtureRef.current ||
      replaying ||
      dilemma ||
      covert ||
      page !== "world"
    ) {
      return;
    }
    const next = nextDilemma(game, totals(game), resolvedDilemmasRef.current);
    if (next) {
      resolvedDilemmasRef.current.add(next.id);
      playAlertPulse();
      setDilemma(next);
    }
  }, [rev, dilemma, covert, replaying, page]);

  if (!st) {
    return (
      <>
        <StartScreen
          onStart={handleStart}
          onContinue={handleContinue}
          onFieldManual={() => setManualOpen(true)}
          onBugReport={() => setBugOpen(true)}
          focusTitle={restartedRef.current}
        />
        {manualOpen && <FieldManualModal onClose={() => setManualOpen(false)} />}
        {bugOpen && <BugReportModal st={null} onClose={() => setBugOpen(false)} />}
      </>
    );
  }

  const summary = totals(st);
  const deadShare = summary.dead / TOTAL_POP;
  const base = `${window.location.origin}${window.location.pathname}`;
  const runConfig = { ...configOf(st), seed: st.seed };
  const shareUrl = `${base}${fixtureSearch(runConfig, { day: st.day, play: true })}`;
  const challengeUrl = `${base}${fixtureSearch(runConfig, {
    beat: { deadPct: deadShare * 100, day: st.day },
  })}`;
  const alertAvg =
    Object.values(st.regions).reduce((sum, r) => sum + r.alert, 0) /
    Math.max(1, Object.keys(st.regions).length);
  const threat =
    deadShare > 0.5 ? "EXTINCTION" : deadShare > 0.2 ? "CRITICAL" : deadShare > 0.05 ? "ELEVATED" : "LOW";
  const sysTone = deadShare > 0.2 ? " crit" : deadShare > 0.05 ? " warn" : "";
  const rivalAlert = titanIntercept(st);

  const mapView = (
    <MapView
      states={st.regions}
      selected={selected}
      mode="game"
      bubbles={st.bubbles}
      fieldSamples={st.fieldSamples}
      echo={echoFor(echoState, st)}
      travel={travelFactor(summary.dead / TOTAL_POP)}
      titan={st.titan}
      day={st.day}
      cure={st.cure}
      researchCapacity={st.researchCapacity}
      onSelect={(id) => setSelected((cur) => (cur === id ? null : id))}
      onBubble={handleBubble}
      onSample={handleSample}
    />
  );

  const handleDilemmaChoice = (choiceId: "a" | "b") => {
    const game = gameRef.current;
    if (!game || !dilemma) {
      setDilemma(null);
      return;
    }
    const title = dilemma.title;
    const echo = resolveDilemma(game, dilemma.id, choiceId);
    setDilemma(null);
    if (echo) {
      emitEcho(game.mode === "cure" ? "cure" : "ops", null, title, echo);
      bump();
    }
  };

  // Once the run is over the result card owns the screen; the world behind it
  // goes inert so Tab cannot walk into the map, the rail or the chrome.
  const runOver = st.phase !== "playing";

  // The laboratory is a page, not an overlay: the world unmounts and the genome
  // takes the window, with the same page tabs to come back.
  if (page === "lab" && st?.mode !== "cure") {
    return (
      <div className={layout === "open" ? "game game-open" : "game"}>
        <div className="lab-screen">
          <header className="lab-header">
            <button
              type="button"
              className="lab-back"
              onClick={() => setPage("world")}
              title="Back to the world (Esc)"
            >
              <span className="lab-back-long">← RETURN TO WORLD MAP</span>
              <span className="lab-back-short">← MAP</span>
            </button>
            <span className="lab-clock" title="The clock is held while the genome is open">
              <span className="lab-clock-long">STATUS: SIMULATION CLOCK HELD // BSL-4 LOCKDOWN</span>
              <span className="lab-clock-short">CLOCK HELD // BSL-4</span>
            </span>
            <div className="lab-purse">
              <AudioToggle variant="lab" />
              <span className="lab-dna">
                <svg className="lab-helix" viewBox="0 0 12 18" aria-hidden="true">
                  <path d="M2.5 1.5c7 3.2 0 6.3 7 9.5s0 4.6-7 5.5" />
                  <path d="M9.5 1.5c-7 3.2 0 6.3-7 9.5s0 4.6 7 5.5" />
                  <path d="M3 4.5h6M3 7.5h6M3 11h6M3 14h6" />
                </svg>
                DNA RESERVES: <b>{Math.floor(st.dna)}</b>
              </span>
              <span
                className="lab-complexity"
                title="Every evolved trait raises the price of all the others"
              >
                COMPLEXITY SURCHARGE: +{complexitySurcharge(st.purchased, st.pathogen, st.taxScope)}{" "}
                DNA
              </span>
            </div>
            {/* The page title stays for the reader and for focus-on-open; the topbar itself is the
                three-part instrument strip the workbench design asks for. */}
            <h1 className="lab-title sr-only" tabIndex={-1} ref={labTitleRef}>
              PANDEMIC EVOLVED — PATHOGEN WORKBENCH
            </h1>
          </header>
          <SidePanel
            st={st}
            onBuy={handleBuy}
            onIncubate={handleIncubate}
            onCancelCulture={handleCancelCulture}
            onExpandIncubator={handleExpandIncubator}
            onFocusCulture={handleFocusCulture}
            onSell={handleSell}
            onSpore={handleSpore}
            onUnique={handleUnique}
            onOperation={handleOperation}
            onCure={handleCure}
            variant="lab"
            onSelectTrait={setLabTrait}
            onAlignSequence={handleAlignSequence}
            onTitrateCulture={handleTitrateCulture}
          />
          <footer className="lab-footer">
            {labTrait ? (
              <>
                <span>
                  SELECTED: <b>{labTrait.name.toUpperCase()}</b>
                </span>
                <span className="lf-sep" aria-hidden="true">
                  |
                </span>
                <span>
                  TIER {labTrait.tier} {labTrait.category.toUpperCase()}
                </span>
                <span className="lf-sep" aria-hidden="true">
                  |
                </span>
                <span className={labTrait.status === "READY TO EVOLVE" ? "lf-status ready" : "lf-status"}>
                  {labTrait.status}
                </span>
              </>
            ) : (
              <span className="lf-status">SELECTED: —</span>
            )}
            <button
              type="button"
              className={`lf-case${caseOpen ? " is-open" : ""}`}
              aria-expanded={caseOpen}
              onClick={toggleCaseFile}
            >
              STRAIN DOSSIER
              {st.caseUnread > 0 && !caseOpen && (
                <span className="lf-case-new">
                  NEW<span className="sr-only"> evidence on file</span>
                </span>
              )}
            </button>
          </footer>
          {caseOpen && <CaseFile st={st} onClose={() => setCaseOpen(false)} />}
        </div>
        {briefing !== null && (
          <TutorialCard
            step={briefing}
            onNext={() => {
              const next = nextBriefing({ step: briefing, done: false });
              if (next.done) {
                saveBriefing(next);
                setBriefing(null);
                return;
              }
              setBriefing(next.step);
            }}
            onBack={() => setBriefing(backBriefing({ step: briefing, done: false }).step)}
            onDismiss={() => {
              saveBriefing({ step: briefing, done: true });
              setBriefing(null);
            }}
          />
        )}
        {manualOpen && <FieldManualModal onClose={() => setManualOpen(false)} />}
        {bugOpen && <BugReportModal st={st} onClose={() => setBugOpen(false)} />}
      </div>
    );
  }

  if (layout === "open") {
    return (
      <div
        className="game game-open"
        inert={runOver || Boolean(covert) || Boolean(dilemma) || manualOpen || bugOpen || undefined}
      >
        <LiveRegion text={bulletin?.text ?? ""} />
        {covert && (
          <InfiltrationModal
            st={st}
            op={covert.op}
            challenge={covert.challenge}
            onCommit={(answer) => {
              const game = gameRef.current;
              if (!game) return false;
              const lines = operationDeltas(game, covert.op, covert.region);
              const result = runInfiltration(game, covert.op, covert.region, covert.challenge, answer);
              if (result.ran) {
                if (!result.clean) playAlertPulse();
                bump();
                emitEcho("ops", covert.region, operationEchoLabel(covert.op), deltaSummary(lines));
              }
              return result.clean;
            }}
            onClose={closeCovert}
          />
        )}
        {replaying && <ReplayBanner onStop={exitReplay} dormant={runOver} />}
        <RotateHint />
        <div className="theatre">
          {/* The map keeps the same surface class as classic, so the grid and the
              map backdrop come from one rule instead of a stage-wide duplicate. */}
          <div className="map-area">
            {mapView}
          </div>
          <TheatreChrome
            st={st}
            totals={summary}
            intel={intel}
            alertAvg={alertAvg}
            threat={threat}
            speed={speed}
            onSpeed={setSpeed}
            onOpenLab={st.mode === "cure" ? undefined : openLab}
            onCure={handleCure}
            pickedRegion={selected}
          />
          <div className="theatre-toggles">
            <button type="button" className="layout-switch" onClick={toggleLayout} title="Switch layout (Shift+L)">
              LAYOUT · OPEN
            </button>
            <button
              type="button"
              className="layout-switch is-manual"
              onClick={() => setManualOpen(true)}
              title="Field manual (?)"
              aria-haspopup="dialog"
            >
              FIELD MANUAL · ?
            </button>
            <button
              type="button"
              className="layout-switch is-manual"
              onClick={() => setBriefing(0)}
              title="Replay the field briefing"
              aria-haspopup="dialog"
            >
              FIELD BRIEFING
            </button>
            {/* The community pair sits with the manual: two quiet chips on the same rail, not a
                second bar over the map. */}
            <a
              className="layout-switch is-manual is-link"
              href={DISCORD_INVITE_URL}
              target="_blank"
              rel="noreferrer noopener"
              title="Join the Discord community"
            >
              DISCORD ↗
            </a>
            <button
              type="button"
              className="layout-switch is-manual"
              onClick={() => setBugOpen(true)}
              title="Report a bug"
              aria-haspopup="dialog"
            >
              REPORT BUG
            </button>
          </div>
          <NewsReport
            bulletin={bulletin}
            intel={intel}
            st={st}
            totals={summary}
            onClose={dismissBulletin}
            dormant={runOver}
          />
          {speed === 0 && (
            <button
              type="button"
              className="paused-badge"
              onClick={() => setSpeed(1)}
              title="Resume simulation (Space)"
            >
              ▶ PAUSED — CLICK TO PLAY
            </button>
          )}
        </div>
        {(st.phase === "won" || st.phase === "lost") && (
          <EndScreen
            st={st}
            totals={summary}
            onRestart={handleRestart}
            onReplay={st.mode === "pathogen" && st.moves.length ? handleReplay : undefined}
            shareUrl={shareUrl}
            challengeUrl={challengeUrl}
            gameUrl={base}
            unlocked={unlocked}
          />
        )}
        {briefing !== null && (
          <TutorialCard
            step={briefing}
            onNext={() => {
              const next = nextBriefing({ step: briefing, done: false });
              if (next.done) {
                saveBriefing(next);
                setBriefing(null);
                return;
              }
              setBriefing(next.step);
            }}
            onBack={() => setBriefing(backBriefing({ step: briefing, done: false }).step)}
            onDismiss={() => {
              saveBriefing({ step: briefing, done: true });
              setBriefing(null);
            }}
          />
        )}
        {manualOpen && <FieldManualModal onClose={() => setManualOpen(false)} />}
        {bugOpen && <BugReportModal st={st} onClose={() => setBugOpen(false)} />}
        {dilemma && <DilemmaModal dilemma={dilemma} day={st.day} onChoose={handleDilemmaChoice} />}
      </div>
    );
  }

  return (
    <div
      className="game"
      inert={runOver || Boolean(covert) || Boolean(dilemma) || manualOpen || bugOpen || undefined}
    >
      <LiveRegion text={bulletin?.text ?? ""} />
      {covert && (
        <InfiltrationModal
          st={st}
          op={covert.op}
          challenge={covert.challenge}
          onCommit={(answer) => {
            const game = gameRef.current;
            if (!game) return false;
            const lines = operationDeltas(game, covert.op, covert.region);
            const result = runInfiltration(game, covert.op, covert.region, covert.challenge, answer);
            if (result.ran) {
              if (!result.clean) playAlertPulse();
              bump();
              emitEcho("ops", covert.region, operationEchoLabel(covert.op), deltaSummary(lines));
            }
            return result.clean;
          }}
          onClose={closeCovert}
        />
      )}
      {replaying && <ReplayBanner onStop={exitReplay} dormant={runOver} />}
      <TopBar
        st={st}
        totals={summary}
        speed={speed}
        onSpeed={setSpeed}
        layout={layout}
        onToggleLayout={toggleLayout}
        onFieldManual={() => setManualOpen(true)}
        onTutorial={() => setBriefing(0)}
        onBugReport={() => setBugOpen(true)}
        onBankAllDna={handleBankAllDna}
      />

      {/* Under the instrument strip and in flow: in portrait it is a line the map gives up, not a
          layer over the controls the run needs. Hidden by CSS on every wider or landscape shell. */}
      <RotateHint />

      <div className="stage">
        <div className="map-area">
          {mapView}
          <div className={`map-sys${sysTone}`} title="Live world telemetry">
            <span className="sys-dot" />
            <span className="sys-txt">
              SYS · ALERT <b>{Math.round(alertAvg)}%</b> · THREAT <b>{threat}</b>
            </span>
          </div>
          {rivalAlert && (
            <HelpTip className={`titan-intercept is-${rivalAlert.tone}`} text={rivalAlert.detail}>
              <span className="ti-kicker">{rivalAlert.rival}</span>
              <span className="ti-line">{rivalAlert.headline}</span>
            </HelpTip>
          )}
          <NewsReport
            bulletin={bulletin}
            intel={intel}
            st={st}
            totals={summary}
            onClose={dismissBulletin}
            besideCard
            dormant={runOver}
          />
          {speed === 0 && (
            <button
              type="button"
              className="paused-badge"
              onClick={() => setSpeed(1)}
              title="Resume simulation (Space)"
            >
              ▶ PAUSED — CLICK TO PLAY
            </button>
          )}
        </div>

        <SidePanel
          st={st}
          onBuy={handleBuy}
          onSell={handleSell}
          onSpore={handleSpore}
          onUnique={handleUnique}
          onOperation={handleOperation}
          onBreach={handleBreach}
          onCure={handleCure}
          onOpenLab={st.mode === "cure" ? undefined : openLab}
          pickedRegion={selected}
        />
      </div>

      {(st.phase === "won" || st.phase === "lost") && (
        <EndScreen
          st={st}
          totals={summary}
          onRestart={handleRestart}
          onReplay={st.mode === "pathogen" && st.moves.length ? handleReplay : undefined}
          shareUrl={shareUrl}
          challengeUrl={challengeUrl}
          gameUrl={base}
          unlocked={unlocked}
        />
      )}
      {briefing !== null && (
        <TutorialCard
          step={briefing}
          onNext={() => {
            const next = nextBriefing({ step: briefing, done: false });
            if (next.done) {
              saveBriefing(next);
              setBriefing(null);
              return;
            }
            setBriefing(next.step);
          }}
          onBack={() => setBriefing(backBriefing({ step: briefing, done: false }).step)}
          onDismiss={() => {
            saveBriefing({ step: briefing, done: true });
            setBriefing(null);
          }}
        />
      )}
      {manualOpen && <FieldManualModal onClose={() => setManualOpen(false)} />}
      {bugOpen && <BugReportModal st={st} onClose={() => setBugOpen(false)} />}
      {dilemma && <DilemmaModal dilemma={dilemma} day={st.day} onChoose={handleDilemmaChoice} />}
    </div>
  );
}
