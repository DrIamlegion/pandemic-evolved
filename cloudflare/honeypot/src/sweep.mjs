/**
 * The honeypot sweep: one cron invocation a minute, no server and no card.
 *
 * It is the same pass `scripts/discord-honeypot.mjs --once` makes, minus the filesystem:
 *
 *   1. release soft bans this Worker left behind (a ban whose unban failed),
 *   2. read the counter out of the warning message pinned in the trap channel, from both the plain
 *      line and the embed,
 *   3. collect the non-bot authors who posted there,
 *   4. delete what is still in the trap, then soft-ban them (ban with `delete_message_seconds`,
 *      immediately followed by an unban) unless they hold a staff role,
 *   5. read the pin again and add this run's bans to the highest count it finds, writing both places
 *      in the message with the same number.
 *
 * The pinned message is the only state, so an invocation cannot lose the count to a cold start and a
 * missed minute costs nothing.
 */

import { AUDIT_REASON, client } from "./discord.mjs";
import { isOn } from "./env.mjs";
import { countersIn, warningPayload } from "./warning.mjs";

const BAN_DELETE_SECONDS = 3600;
const STAFF_ROLE_NAMES = new Set(["Admin", "Moderator"]);

const MAX_OFFENDERS = 8;
// One offender costs a member lookup, a ban, an unban and a share of the closing pin read and edit;
// every delete before the ban costs one more. Keeping this much in hand means a sweep can always
// finish the work it started (ban, unban, pin) instead of dying on a 429 halfway through.
const OFFENDER_RESERVE = 6;
// A run has to end well inside its own minute. Two runs at once would both soft-ban and both count
// the same offender, and the pin alone cannot tell them apart, so overflow waits for the next tick.
const MAX_RUN_MS = 20_000;

const MEMBER_BAN_ADD = 22;
const MEMBER_BAN_REMOVE = 23;

const highest = (...values) => {
  const numbers = values.filter((value) => typeof value === "number" && Number.isFinite(value));
  return numbers.length ? Math.max(...numbers) : null;
};

/** The pinned message, with the counter read from wherever it is. */
async function readPin(call, channelId) {
  const pinned = await call("GET", `/channels/${channelId}/pins`).catch(() => []);
  for (const message of pinned ?? []) {
    const counters = countersIn(message);
    if (counters.plain !== null || counters.embed !== null) return { messageId: message.id, ...counters };
  }
  return { messageId: null, plain: null, embed: null };
}

/**
 * A soft ban is a ban followed by an unban; when the second call fails the member stays banned for an
 * hour and nothing retries it. Every write this Worker makes carries `AUDIT_REASON`, so the newest
 * ban/unban entry per member says whether a ban is still ours to lift. A ban a moderator placed has a
 * different (or no) reason and is never touched.
 */
export async function releaseStuckBans(call, guildId, log = () => {}) {
  const bans = await call("GET", `/guilds/${guildId}/bans?limit=200`).catch(() => null);
  if (!bans?.length) return 0;
  const logs = await call("GET", `/guilds/${guildId}/audit-logs?limit=50`).catch(() => null);
  // Newest first, so the first entry for a member is the action that decided their current state.
  const latest = new Map();
  for (const entry of logs?.audit_log_entries ?? []) {
    if (entry.action_type !== MEMBER_BAN_ADD && entry.action_type !== MEMBER_BAN_REMOVE) continue;
    if (latest.has(entry.target_id)) continue;
    latest.set(entry.target_id, entry);
  }
  let released = 0;
  for (const ban of bans) {
    const entry = latest.get(ban.user.id);
    if (!entry || entry.action_type !== MEMBER_BAN_ADD) continue;
    if (!String(entry.reason ?? "").startsWith(AUDIT_REASON)) continue;
    try {
      await call("DELETE", `/guilds/${guildId}/bans/${ban.user.id}`, undefined, AUDIT_REASON);
      released += 1;
      log(`released stuck soft ban on ${ban.user.username ?? ban.user.id} (${ban.user.id})`);
    } catch (error) {
      log(`could not release stuck soft ban on ${ban.user.id}: ${error.message}`);
    }
  }
  return released;
}

export async function sweep(env) {
  if (!env.DISCORD_BOT_TOKEN) throw new Error("DISCORD_BOT_TOKEN is not set: run `wrangler secret put DISCORD_BOT_TOKEN`");
  const channelId = env.HONEYPOT_CHANNEL_ID;
  const guildId = env.HONEYPOT_GUILD_ID;
  if (!channelId || !guildId) throw new Error("HONEYPOT_CHANNEL_ID and HONEYPOT_GUILD_ID must be set in wrangler.jsonc");

  const dry = isOn(env.DRY_RUN);
  const tag = dry ? " [DRY-RUN]" : "";
  const log = (...args) => console.log(`${tag}`, ...args);
  const { call, left } = client(env);
  const deadline = Date.now() + MAX_RUN_MS;

  if (!dry) {
    const released = await releaseStuckBans(call, guildId, log);
    if (released) log(`released ${released} stuck soft ban(s) before the sweep`);
  }

  const pin = await readPin(call, channelId);
  const counter = highest(pin.plain, pin.embed) ?? 0;
  const outOfStep = pin.plain !== null && pin.embed !== null && pin.plain !== pin.embed;
  if (pin.messageId === null) {
    // The setup script owns that message. Without it the sweep still protects the channel, but the
    // counter cannot be written, so say so instead of inventing a number.
    log(`no warning message with a counter in #${channelId}; counting from 0 and leaving the pin alone`);
  } else if (outOfStep) {
    log(`pinned counter is out of step (plain ${pin.plain}, embed ${pin.embed}); using ${counter}`);
  } else {
    log(`counter reads ${counter}`);
  }

  const messages = await call("GET", `/channels/${channelId}/messages?limit=100`);
  const offenders = new Map();
  for (const message of messages ?? []) {
    const author = message.author;
    if (!author || author.bot || message.webhook_id) continue;
    if (!offenders.has(author.id)) offenders.set(author.id, { author, ids: [] });
    offenders.get(author.id).ids.push(message.id);
  }

  let swept = 0;
  if (offenders.size) {
    const roles = await call("GET", `/guilds/${guildId}/roles`).catch(() => []);
    const staffRoles = new Set(
      (roles ?? []).filter((role) => STAFF_ROLE_NAMES.has(role.name)).map((role) => role.id),
    );
    const queue = [...offenders.values()];
    for (let index = 0; index < queue.length; index += 1) {
      const waiting = queue.length - index;
      if (swept >= MAX_OFFENDERS) {
        log(`stopping after ${MAX_OFFENDERS} offenders, ${waiting} left for the next run`);
        break;
      }
      if (left() < OFFENDER_RESERVE) {
        // Leftovers are one cron tick away; stopping here is better than a 429 mid-ban.
        log(`subrequest budget reached, ${waiting} offender(s) left for the next run`);
        break;
      }
      if (Date.now() > deadline) {
        log(`run passed ${MAX_RUN_MS / 1000}s, ${waiting} offender(s) left for the next run`);
        break;
      }
      const { author, ids } = queue[index];
      const who = `${author.username ?? author.id} (${author.id})`;
      const member = await call("GET", `/guilds/${guildId}/members/${author.id}`).catch(() => null);
      if (member?.roles?.some((id) => staffRoles.has(id))) {
        log(`${author.username} has a staff role, left alone`);
        continue;
      }
      let deleted = 0;
      for (const id of ids) {
        if (dry) {
          log(`would delete message ${id}`);
          continue;
        }
        if (left() < OFFENDER_RESERVE) {
          // The ban below deletes the last hour of messages itself, and the next tick re-reads the
          // channel, so the rest is not lost by stopping here.
          log(`subrequest budget reached, leaving ${ids.length - deleted} message(s) of ${who} for the next run`);
          break;
        }
        try {
          await call("DELETE", `/channels/${channelId}/messages/${id}`, undefined, AUDIT_REASON);
          deleted += 1;
        } catch (error) {
          // Already gone, or the bot lost Manage Messages. The ban's own history sweep still covers the
          // recent ones, so log the id instead of swallowing the failure.
          log(`could not delete message ${id} of ${who}: ${error.message}`);
        }
      }
      if (dry) {
        log(`would soft-ban ${who}`);
        swept += 1;
        continue;
      }
      try {
        await call(
          "PUT",
          `/guilds/${guildId}/bans/${author.id}`,
          { delete_message_seconds: BAN_DELETE_SECONDS },
          AUDIT_REASON,
        );
      } catch (error) {
        // Usually the member sits above the bot, or the bot lost Ban Members. Log, keep serving.
        log(`could not ban ${who}: ${error.message}`);
        continue;
      }
      try {
        // The unban is what makes the ban soft; if it fails the next sweep releases it by reason.
        await call("DELETE", `/guilds/${guildId}/bans/${author.id}`, undefined, AUDIT_REASON);
      } catch (error) {
        log(`banned ${who} but could not unban: ${error.message} (the next sweep retries it)`);
      }
      swept += 1;
      log(`swept ${author.username ?? author.id} (${deleted}/${ids.length} message(s) deleted)`);
    }
  }

  if (dry) {
    if (swept) log(`would leave the counter at ${counter + swept}`);
    else if (outOfStep) log(`would normalize the pinned counter to ${counter}`);
    else log("sweep finished: the trap is empty");
    return { swept, count: counter, dry: true };
  }

  if (swept === 0) {
    if (!outOfStep || !pin.messageId) {
      log(offenders.size ? "sweep finished: nobody was swept" : "sweep finished: the trap is empty");
      return { swept, count: counter };
    }
    if (left() < 2) {
      log("subrequest budget reached, the pinned counter stays out of step until the next run");
      return { swept, count: counter };
    }
    try {
      await call("PATCH", `/channels/${channelId}/messages/${pin.messageId}`, warningPayload(counter));
      log(`pinned counter normalized to ${counter}`);
      return { swept, count: counter, normalized: true };
    } catch (error) {
      log(`could not normalize the pinned counter: ${error.message}`);
      return { swept, count: counter };
    }
  }

  if (!pin.messageId) {
    log(`sweep finished: ${swept} offender(s), no pinned counter to update`);
    return { swept, count: counter + swept };
  }
  // The counter is read-modify-write over a message three programs can edit. Read it once more and
  // add this run's bans to the highest value it holds now, so an edit made while this run was working
  // is neither overwritten by a total from the start of it nor lowered by half of it.
  const latest = await call("GET", `/channels/${channelId}/messages/${pin.messageId}`).catch(() => null);
  const fresh = countersIn(latest ?? {});
  const total = (highest(counter, fresh.plain, fresh.embed) ?? 0) + swept;
  try {
    await call("PATCH", `/channels/${channelId}/messages/${pin.messageId}`, warningPayload(total));
  } catch (error) {
    log(`could not edit the counter: ${error.message}`);
    return { swept, count: counter };
  }
  log(`sweep finished: ${swept} offender(s), counter ${total}`);
  return { swept, count: total };
}
