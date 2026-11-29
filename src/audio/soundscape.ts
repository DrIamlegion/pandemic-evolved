/**
 * The bench's own voice: five cues, synthesized at runtime, no audio files in `public/`.
 *
 * Everything here is defensive by design. The engine is built on the first cue that is allowed to
 * sound, a suspended `AudioContext` is resumed on the next user gesture, and in a browser that
 * refuses audio (or in Node, where the whole suite renders the real components) every call is a
 * no-op. Nothing in this module is read by the simulation: a cue is a decoration on an event that
 * already happened.
 *
 * Mute is a session preference, kept in `localStorage` behind `pandemic.audio.v1`. The default is
 * sound on; the first gesture unlocks the context, and from then on the toggle (or `M`) decides.
 */

export type AudioCue = "click" | "ping" | "lock" | "alert" | "milestone";

export const AUDIO_KEY = "pandemic.audio.v1";

/** The slice of `localStorage` the module needs, so the tests can hand it a fake. */
export interface AudioStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

type AudioContextCtor = new () => AudioContext;

let storeOverride: AudioStore | null = null;
let mutedState: boolean | null = null;
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let unlockInstalled = false;
const listeners = new Set<() => void>();
/** The master level; small on purpose — the cues sit under the music a player may already have. */
const MASTER = 0.22;

function defaultStore(): AudioStore | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function store(): AudioStore | null {
  return storeOverride ?? defaultStore();
}

/** One stored value, one meaning: `off` is muted, everything else (or nothing) is on. */
export function readMuted(raw: string | null): boolean {
  return raw === "off";
}

export function isMuted(): boolean {
  if (mutedState === null) {
    const box = store();
    let raw: string | null = null;
    try {
      raw = box ? box.getItem(AUDIO_KEY) : null;
    } catch {
      raw = null;
    }
    mutedState = readMuted(raw);
  }
  return mutedState;
}

export function setMuted(muted: boolean): void {
  mutedState = muted;
  const box = store();
  try {
    box?.setItem(AUDIO_KEY, muted ? "off" : "on");
  } catch {
    // A blocked storage only costs the preference, never the sound or the game.
  }
  applyMute();
  for (const fn of listeners) fn();
}

export function toggleMuted(): boolean {
  const next = !isMuted();
  setMuted(next);
  return next;
}

export function subscribeAudio(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/* ------------------------------------------------------------------ the context */

function audioContext(): AudioContext | null {
  if (ctx) return ctx;
  const scope = globalThis as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  const Ctor = scope.AudioContext ?? scope.webkitAudioContext;
  if (!Ctor) return null;
  try {
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = isMuted() ? 0 : MASTER;
    master.connect(ctx.destination);
  } catch {
    ctx = null;
    master = null;
  }
  return ctx;
}

function applyMute(): void {
  if (!master || !ctx) return;
  try {
    master.gain.setTargetAtTime(isMuted() ? 0 : MASTER, ctx.currentTime, 0.01);
  } catch {
    master.gain.value = isMuted() ? 0 : MASTER;
  }
}

/**
 * The first gesture is the only legal moment to start audio. Registered once from the app; the
 * handler only resumes a context that already exists, so a keyboard-only player hears the first
 * cue they trigger rather than a context built on load.
 */
export function unlockAudio(): void {
  if (unlockInstalled) return;
  unlockInstalled = true;
  if (typeof window === "undefined") return;
  const wake = () => {
    if (!ctx) return;
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  };
  window.addEventListener("pointerdown", wake, { passive: true });
  window.addEventListener("keydown", wake);
}

function ready(): AudioContext | null {
  if (isMuted()) return null;
  const context = audioContext();
  if (!context) return null;
  if (context.state === "suspended") void context.resume().catch(() => {});
  return context;
}

/* ------------------------------------------------------------------ voices */

interface ToneOptions {
  type: OscillatorType;
  freq: number;
  /** Glide target; omitted for a steady pitch. */
  to?: number;
  start?: number;
  dur: number;
  gain: number;
}

function tone(context: AudioContext, out: GainNode, opts: ToneOptions): void {
  const t0 = context.currentTime + (opts.start ?? 0);
  const osc = context.createOscillator();
  const gain = context.createGain();
  osc.type = opts.type;
  osc.frequency.setValueAtTime(opts.freq, t0);
  if (opts.to) osc.frequency.exponentialRampToValueAtTime(opts.to, t0 + opts.dur);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(opts.gain, t0 + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.dur);
  osc.connect(gain);
  gain.connect(out);
  osc.start(t0);
  osc.stop(t0 + opts.dur + 0.03);
}

/**
 * A short burst of noise for the relay and teletype clicks. The buffer is generated with a tiny
 * deterministic LCG rather than `Math.random`: the module never draws from the run's stream, and
 * the same click is the same click.
 */
function click(context: AudioContext, out: GainNode, dur: number, gainLevel: number, highpass: number): void {
  const frames = Math.max(1, Math.floor(context.sampleRate * dur));
  const buffer = context.createBuffer(1, frames, context.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 0x2f6e2b1;
  for (let i = 0; i < frames; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = ((seed >>> 8) / 8388608 - 1) * (1 - i / frames);
  }
  const src = context.createBufferSource();
  src.buffer = buffer;
  const filter = context.createBiquadFilter();
  filter.type = "highpass";
  filter.frequency.value = highpass;
  const gain = context.createGain();
  gain.gain.value = gainLevel;
  src.connect(filter);
  filter.connect(gain);
  gain.connect(out);
  src.start();
}

/* ------------------------------------------------------------------ the five cues */

/** A crisp relay tick: tab switches and hex selection. */
export function playUiClick(): void {
  const context = ready();
  if (!context || !master) return;
  tone(context, master, { type: "triangle", freq: 1900, to: 900, dur: 0.05, gain: 0.05 });
  click(context, master, 0.02, 0.02, 2200);
}

/** A sonar chime for a field sample appearing or being harvested. */
export function playSamplePing(): void {
  const context = ready();
  if (!context || !master) return;
  tone(context, master, { type: "sine", freq: 2093, dur: 0.24, gain: 0.05 });
  tone(context, master, { type: "sine", freq: 3136, start: 0.05, dur: 0.34, gain: 0.025 });
}

/** A warm two-tone lock when a sequence aligns, a titration lands, or a culture completes. */
export function playMutationLock(): void {
  const context = ready();
  if (!context || !master) return;
  tone(context, master, { type: "triangle", freq: 392, dur: 0.9, gain: 0.05 });
  tone(context, master, { type: "triangle", freq: 587.33, dur: 0.9, gain: 0.035 });
  tone(context, master, { type: "sine", freq: 784, start: 0.16, dur: 0.7, gain: 0.022 });
}

/** A muted warning pulse: an institution hardening, or a Covert Ops trace. */
export function playAlertPulse(): void {
  const context = ready();
  if (!context || !master) return;
  for (const start of [0, 0.42]) {
    tone(context, master, { type: "sine", freq: 92, start, dur: 0.34, gain: 0.075 });
    tone(context, master, { type: "sine", freq: 138, start, dur: 0.3, gain: 0.035 });
  }
}

/** The news desk's teletype click on a global milestone. */
export function playMilestoneTick(): void {
  const context = ready();
  if (!context || !master) return;
  click(context, master, 0.025, 0.035, 2600);
  tone(context, master, { type: "square", freq: 1240, dur: 0.03, gain: 0.018 });
}

/* ------------------------------------------------------------------ test seam */

/** Point the module at a fake store (the tests' localStorage) and forget the cached preference. */
export function __setAudioStore(next: AudioStore | null): void {
  storeOverride = next;
  mutedState = null;
}

/** Drop every reference the module holds; the tests start each case from silence. */
export function __resetAudio(): void {
  storeOverride = null;
  mutedState = null;
  ctx = null;
  master = null;
  listeners.clear();
}
