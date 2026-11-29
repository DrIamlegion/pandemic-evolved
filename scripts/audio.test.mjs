import test, { before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";

/**
 * The sound engine without a browser. Node has no AudioContext and no localStorage, which is exactly
 * the headless case the module promises to survive: every cue is a no-op, every call returns, and the
 * mute preference still round-trips through whatever store it is given.
 */

const OUT = "node_modules/.cache/pandemic-audio";
let audio;

before(async () => {
  await build({
    configFile: false,
    logLevel: "error",
    ssr: { noExternal: true },
    build: {
      ssr: "scripts/audio-harness.ts",
      outDir: OUT,
      emptyOutDir: true,
      target: "node22",
      minify: false,
      rollupOptions: { output: { entryFileNames: "audio-harness.mjs" } },
    },
  });
  audio = await import(pathToFileURL(resolve(OUT, "audio-harness.mjs")).href);
});

beforeEach(() => {
  audio.__resetAudio();
});

/** The smallest thing that behaves like localStorage, so persistence is tested without a browser. */
const fakeStore = () => {
  const map = new Map();
  return {
    map,
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
  };
};

test("every cue is a no-op in a headless environment", () => {
  assert.equal(typeof globalThis.AudioContext, "undefined", "node really has no audio");
  assert.doesNotThrow(() => audio.unlockAudio());
  assert.doesNotThrow(() => audio.playUiClick());
  assert.doesNotThrow(() => audio.playSamplePing());
  assert.doesNotThrow(() => audio.playMutationLock());
  assert.doesNotThrow(() => audio.playAlertPulse());
  assert.doesNotThrow(() => audio.playMilestoneTick());
});

test("mute is on unless the stored value says off", () => {
  assert.equal(audio.readMuted("off"), true);
  assert.equal(audio.readMuted("on"), false);
  assert.equal(audio.readMuted(null), false);
  assert.equal(audio.readMuted(""), false);
  assert.equal(audio.isMuted(), false, "no storage and no preference means sound on");
});

test("the preference round-trips through the store", () => {
  const store = fakeStore();
  audio.__setAudioStore(store);
  assert.equal(audio.isMuted(), false);
  audio.setMuted(true);
  assert.equal(store.getItem(audio.AUDIO_KEY), "off");
  assert.equal(audio.AUDIO_KEY, "pandemic.audio.v1");
  // A fresh read (the module forgets its cache) finds the preference again.
  audio.__setAudioStore(store);
  assert.equal(audio.isMuted(), true);
  audio.__setAudioStore(store);
  assert.equal(audio.toggleMuted(), false, "toggling back returns the new state");
  assert.equal(audio.isMuted(), false);
  assert.equal(store.getItem(audio.AUDIO_KEY), "on");
});

test("a store that throws costs the preference and nothing else", () => {
  audio.__setAudioStore({
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("blocked");
    },
  });
  assert.equal(audio.isMuted(), false);
  assert.doesNotThrow(() => audio.setMuted(true));
  assert.equal(audio.isMuted(), true, "the session still knows it is muted");
  assert.doesNotThrow(() => audio.playUiClick());
});

test("subscribers hear each change, and a reset drops them", () => {
  audio.__setAudioStore(fakeStore());
  let calls = 0;
  const off = audio.subscribeAudio(() => {
    calls += 1;
  });
  audio.setMuted(true);
  audio.toggleMuted();
  assert.equal(calls, 2);
  off();
  audio.setMuted(false);
  assert.equal(calls, 2, "unsubscribed");
  audio.subscribeAudio(() => {});
  audio.__resetAudio();
  assert.doesNotThrow(() => audio.setMuted(true));
});
