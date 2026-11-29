/** Entry for the soundscape tests: the engine, with no React and no AudioContext in sight. */
export {
  AUDIO_KEY,
  __resetAudio,
  __setAudioStore,
  isMuted,
  playAlertPulse,
  playMilestoneTick,
  playMutationLock,
  playSamplePing,
  playUiClick,
  readMuted,
  setMuted,
  subscribeAudio,
  toggleMuted,
  unlockAudio,
} from "../src/audio/soundscape";
