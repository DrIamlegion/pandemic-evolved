import { toggleMuted } from "../audio/soundscape";
import { useMuted } from "./useAudio";

/**
 * One switch, three places: the setup header, the world HUD and the laboratory's topbar. The label is
 * the state, not an instruction — `AUDIO: ON` when sound is on, `MUTED` when it is off — and the dot
 * carries the same meaning for a glance. `M` is the shortcut; the maps are in `App.tsx`.
 */
export function AudioToggle({ variant = "hud" }: { variant?: "start" | "hud" | "lab" }) {
  const muted = useMuted();
  return (
    <button
      type="button"
      className={`audio-toggle is-${variant}${muted ? " is-muted" : ""}`}
      aria-pressed={!muted}
      aria-label={muted ? "Sound muted, unmute" : "Sound on, mute"}
      title={muted ? "Unmute (M)" : "Mute (M)"}
      onClick={() => toggleMuted()}
    >
      <span className="audio-dot" aria-hidden="true" />
      {muted ? "MUTED" : "AUDIO: ON"}
    </button>
  );
}
