import { useSyncExternalStore } from "react";
import { isMuted, subscribeAudio } from "../audio/soundscape";

/**
 * The mute preference as React state. The engine owns the value (and the storage behind it); this
 * hook only re-renders the three toggles when it changes, including from another tab.
 */
export function useMuted(): boolean {
  return useSyncExternalStore(subscribeAudio, isMuted, () => false);
}
