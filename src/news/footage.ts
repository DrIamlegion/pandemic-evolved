import { assetUrl } from "../assetUrl.ts";
import type { NewsTopic } from "../game/types";

/**
 * The footage the news desk can cut to, by what the report is about.
 *
 * These files live in `public/news/` and are named here, nothing else: a clip is
 * decoration over copy the sim already wrote, so it is never load-bearing. Add a
 * file and a name and the desk cuts to it; delete one and bulletins simply draw
 * without footage — no import to break, no placeholder to clean up.
 *
 * A topic lists its shots in running order: the modulo in `newsClipFor` walks it,
 * so a cure milestone alternates the lab with the vaccination queue instead of
 * looping one picture. Only milestones reach the desk, so the map holds exactly
 * the kinds of event that interrupt a run — ticker copy (a region's first case, a
 * sealed border) has no entry because it never opens a bulletin.
 */
const BY_TOPIC: Record<NewsTopic, readonly string[]> = {
  detection: ["who-briefing"],
  // The programme reaching the streets, the queue it makes, and the lab behind it.
  cure: ["lab-suits", "vaccine-queue", "cure_rollout"],
  // The wards: the field hospital first, the surge ward once they are full.
  deaths: ["field-triage", "hospital_surge"],
  // A collapse is the sealed terminal, the empty street and the shut border.
  collapse: ["airport-empty", "lockdown_empty", "border_closure"],
  // The Titan speaks through the same institutions: a briefing, then the lab it paid for.
  titan: ["who-briefing", "lab-suits"],
};

/**
 * Reports with no topical shot — a mutation, an early case — get the streets. The protest rides here
 * because it belongs to the same street language: an outbreak that has the world outside.
 */
const FALLBACK: readonly string[] = ["street-ambulance-a", "street-ambulance-b", "protest_unrest"];

export interface NewsClip {
  /** The clip. Vite serves `public/` at the root, so no `/public` in here. */
  src: string;
  /** Its still: the video's own frame while that loads, and the whole strip under reduced motion. */
  poster: string;
}

/**
 * Deterministic on the milestone's id, not random: the same bulletin always cuts
 * to the same shot. With no footage at all the desk draws without a strip.
 */
export function newsClipFor(topic: NewsTopic | undefined, id: number): NewsClip | null {
  const pool = (topic ? BY_TOPIC[topic] : FALLBACK) ?? FALLBACK;
  if (pool.length === 0) return null;
  const name = pool[Math.abs(id) % pool.length];
  return { src: assetUrl(`news/${name}.mp4`), poster: assetUrl(`news/${name}.webp`) };
}

/**
 * Every clip named above, whatever topic it belongs to. The asset test walks this
 * against `public/news/`: a file renamed or dropped after it was added here would
 * otherwise show up as a silent, empty strip rather than as an error.
 */
export function allClipNames(): string[] {
  const names = new Set<string>(FALLBACK);
  for (const pool of Object.values(BY_TOPIC)) for (const name of pool) names.add(name);
  return [...names];
}
