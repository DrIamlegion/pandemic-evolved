/**
 * The optional live desk. `/api/intel` asks Gemini for one short wire bulletin; everything in this
 * module is either the text of that request or the guard around the answer. Nothing here decides
 * anything about the run — a snapshot is read-only, and a missing key, a slow model or a malformed
 * answer all resolve to `null`, which leaves the simulation's own bulletin on screen.
 */

export interface IntelSnapshot {
  strainName: string;
  pathogenType: string;
  day: number;
  infectedPct: number;
  deadPct: number;
  cureProgress: number;
  eventType: string;
  regionName: string;
  evolvedTraits: string[];
}

export interface IntelReport {
  strap: string;
  headline: string;
  isBreaking: boolean;
}

/** 2.5-flash was retired for new API keys (404 "no longer available to new users") and 3.8-flash
 *  frequently answers 503 under load, so the desk keeps a short chain and takes the first model that
 *  answers inside the deadline. */
export const INTEL_MODELS = ["gemini-3.5-flash", "gemini-3.8-flash", "gemini-flash-latest"];
export const INTEL_MODEL = INTEL_MODELS[0];

/** A desk that has not answered in this window is not worth waiting for. */
export const INTEL_TIMEOUT_MS = 3500;

/** One generated bulletin per window, however many milestones land inside it. */
export const INTEL_COOLDOWN_MS = 20_000;

/**
 * Where the desk posts, or `""` when there is no desk to post to.
 *
 * A static host (GitHub Pages first among them) has no `/api/intel`: the serverless handler lives
 * beside `vite.config.ts` for Vercel and for the dev/preview server, never in `dist/`. Asking anyway
 * would put a 404 in every player's console, so the endpoint is opt-in — dev and preview get it
 * automatically, a build only when `VITE_INTEL_ENDPOINT` names one, and otherwise the desk simply
 * keeps the simulation's own bulletin. The local news pool is not a fallback here: it is the desk.
 */
export const INTEL_ENDPOINT = (() => {
  const env = (import.meta.env ?? {}) as { DEV?: boolean; VITE_INTEL_ENDPOINT?: string };
  const configured = typeof env.VITE_INTEL_ENDPOINT === "string" ? env.VITE_INTEL_ENDPOINT.trim() : "";
  if (configured) return configured;
  return env.DEV === true ? "/api/intel" : "";
})();

const HEADLINE_WORDS = 14;
const STRAP_MAX = 18;
const RECENT_LIMIT = 10;

/** The straps the desk may print. Anything else the model invents is folded back to DEVELOPING. */
export const INTEL_STRAPS = ["BREAKING", "DEVELOPING", "WORLD DESK", "FIELD REPORT"];

export function intelPrompt(snapshot: IntelSnapshot): string {
  return [
    "You are the wire editor of a 24-hour news desk covering a global outbreak.",
    "Write one short, sober bulletin in English for a war-room ticker; no quotes, no ellipsis.",
    `Strap: exactly one of ${INTEL_STRAPS.join(", ")}.`,
    `Headline: at most ${HEADLINE_WORDS} words.`,
    "isBreaking is true only for a first border crossing, a collapse, a mass-casualty threshold or a vaccine breakthrough.",
    'Answer with JSON only: {"strap":"...","headline":"...","isBreaking":false}.',
    `Situation: ${JSON.stringify(snapshot)}`,
  ].join("\n");
}

/** Accepts only the shape the card can render: a readable headline, a known strap, one boolean. */
export function normaliseIntel(value: unknown): IntelReport | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const headline = typeof raw.headline === "string" ? raw.headline.trim().replace(/\s+/g, " ") : "";
  if (headline.length < 8 || headline.length > 160) return null;
  const words = headline.split(" ").slice(0, HEADLINE_WORDS);
  if (words.length < 3) return null;
  const strapRaw = typeof raw.strap === "string" ? raw.strap.trim().toUpperCase().slice(0, STRAP_MAX) : "";
  return {
    strap: INTEL_STRAPS.includes(strapRaw) ? strapRaw : "DEVELOPING",
    headline: words.join(" ").replace(/[.]$/, ""),
    isBreaking: raw.isBreaking === true,
  };
}

const recent: string[] = [];

function signature(report: IntelReport): string {
  return report.headline
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A desk that repeats itself is worse than one that goes quiet: the same headline twice in a row
 * is dropped here, and the local bulletin keeps the screen. The cache is order-preserving so the
 * oldest entry is the one that leaves.
 */
export function acceptIntel(report: IntelReport, cache: string[] = recent): boolean {
  const key = signature(report);
  if (key.length === 0 || cache.includes(key)) return false;
  cache.push(key);
  if (cache.length > RECENT_LIMIT) cache.shift();
  return true;
}

/** The client half: one POST, hard 3.5s ceiling, and `null` for every failure path. */
export async function requestIntel(
  snapshot: IntelSnapshot,
  signal?: AbortSignal,
): Promise<IntelReport | null> {
  if (!INTEL_ENDPOINT || typeof fetch !== "function") return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), INTEL_TIMEOUT_MS);
  const stop = () => controller.abort();
  signal?.addEventListener("abort", stop);
  try {
    const response = await fetch(INTEL_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(snapshot),
      signal: controller.signal,
    });
    if (response.status !== 200) return null;
    return normaliseIntel(await response.json());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}
