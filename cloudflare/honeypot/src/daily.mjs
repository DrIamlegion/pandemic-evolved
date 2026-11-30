/**
 * The daily seed: one run a day for the whole server, posted at 00:00 UTC.
 *
 * The seed is a function of the UTC date, not a random draw, so the link can be recomputed by hand
 * months later (`dailyConfig("2026-11-30")` always answers the same run). The channel query is the
 * double-post guard: a run of this cron that fires twice, or a manual trigger after the post, skips
 * the day it already sees.
 */

import { client } from "./discord.mjs";
import { isOn } from "./env.mjs";
import {
  DIFFICULTIES,
  DIFFICULTY_BY_ID,
  PATHOGEN_BY_ID,
  PATHOGENS,
  REGIONS,
  REGION_BY_ID,
  buildReplayUrl,
} from "./replay.mjs";

export const DAILY_CRON = "0 0 * * *";

/** The UTC date a run belongs to. Cron fires at 00:00 UTC, so this is the day it is posting for. */
export function dayKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

const word = (bytes, offset) =>
  (((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0);

/** Deterministic from the date alone: same day, same seed, pathogen, difficulty and patient zero. */
export async function dailyConfig(key) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`pandemic-evolved:${key}`));
  const bytes = new Uint8Array(digest);
  const seed = (word(bytes, 0) % 99999) + 1;
  const pathogen = PATHOGENS[word(bytes, 4) % PATHOGENS.length].id;
  const difficulty = DIFFICULTIES[word(bytes, 8) % DIFFICULTIES.length].id;
  const origin = REGIONS[word(bytes, 12) % REGIONS.length].id;
  return {
    dayKey: key,
    seed,
    pathogen,
    difficulty,
    origin,
    url: buildReplayUrl({ seed, origin, pathogen, difficulty }),
  };
}

export function dailyPayload(plan) {
  const pathogen = PATHOGEN_BY_ID.get(plan.pathogen);
  const difficulty = DIFFICULTY_BY_ID.get(plan.difficulty);
  const region = REGION_BY_ID.get(plan.origin);
  return {
    embeds: [
      {
        color: 0xdc4c4c,
        author: { name: "BSL-4 · DAILY SEED" },
        title: `☣ Seed #${plan.seed} — ${plan.dayKey}`,
        description:
          "One seed, one outbreak. Everyone plays the same run today; when it ends, post the card and " +
          "the replay link in 🧬-seeds-and-runs.",
        url: plan.url,
        fields: [
          { name: "Pathogen", value: `${pathogen.emoji} ${pathogen.name}`, inline: true },
          { name: "Difficulty", value: `${difficulty.emoji} ${difficulty.name}`, inline: true },
          { name: "Patient zero", value: region.name, inline: true },
        ],
        footer: { text: `Daily seed ${plan.dayKey} · 00:00 UTC` },
        timestamp: new Date().toISOString(),
      },
    ],
    components: [
      {
        type: 1,
        components: [{ type: 2, style: 5, label: "Play today's seed", url: plan.url }],
      },
    ],
  };
}

/** Whether a message already announces this day's seed, wherever the date was written. */
export function announcesDay(message, key) {
  const texts = [message.content ?? ""];
  for (const embed of message.embeds ?? []) {
    texts.push(embed.title ?? "", embed.description ?? "", embed.footer?.text ?? "", embed.url ?? "");
    for (const field of embed.fields ?? []) texts.push(field.value ?? "");
  }
  return texts.some((text) => text.includes(key));
}

export async function dailySeed(env, now = new Date()) {
  const channelId = env.DAILY_SEED_CHANNEL_ID;
  if (!channelId) throw new Error("DAILY_SEED_CHANNEL_ID must be set in wrangler.jsonc");
  const plan = await dailyConfig(dayKey(now));
  const tag = isOn(env.DRY_RUN) ? " [DRY-RUN]" : "";
  const log = (...args) => console.log(tag, ...args);

  if (isOn(env.DRY_RUN)) {
    log(`would post ${plan.dayKey}: seed ${plan.seed}, ${plan.pathogen}, ${plan.difficulty}, ${plan.origin}`);
    return { posted: false, dry: true, ...plan };
  }

  const { call } = client(env);
  const recent = await call("GET", `/channels/${channelId}/messages?limit=20`).catch(() => []);
  if ((recent ?? []).some((message) => announcesDay(message, plan.dayKey))) {
    log(`daily seed for ${plan.dayKey} is already posted`);
    return { posted: false, ...plan };
  }

  const posted = await call("POST", `/channels/${channelId}/messages`, dailyPayload(plan));
  log(`posted ${plan.dayKey}: seed ${plan.seed}, ${plan.pathogen}, ${plan.difficulty}, ${plan.origin} (${posted?.id})`);
  return { posted: true, messageId: posted?.id ?? null, ...plan };
}
