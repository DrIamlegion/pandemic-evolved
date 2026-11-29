/**
 * The honeypot sweep as a Cloudflare Worker: one cron invocation a minute, no server and no card.
 *
 * It is the same pass `scripts/discord-honeypot.mjs --once` makes, minus the filesystem:
 *
 *   1. read the counter out of the warning message pinned in the trap channel,
 *   2. collect the non-bot authors who posted there,
 *   3. delete what is still in the trap, then soft-ban them (ban with `delete_message_seconds`,
 *      immediately followed by an unban) unless they hold a staff role,
 *   4. edit the pinned message once with the new count.
 *
 * The pinned message is the only state, so an invocation cannot lose the count to a cold start and a
 * missed minute costs nothing. The warning text is byte-identical to the Node script's, because the
 * same message is read and written by three things: this Worker, the five-minute GitHub Action and
 * the gateway bot. Change it in all three or the regex stops matching.
 *
 * Keep this file dependency-free and avoid Node-only APIs: it runs in workerd.
 */

const API = "https://discord.com/api/v10";
const BAN_DELETE_SECONDS = 3600;
const STAFF_ROLE_NAMES = new Set(["Admin", "Moderator"]);
const COUNTER_PATTERN = /Soft bans triggered:\**\s*(\d+)/;

// The free plan allows 50 subrequests per invocation. A run that reaches the cap leaves the rest of
// the channel for the next minute instead of failing, and the cap keeps the sweep smaller than the
// budget even with several offenders.
const SUBREQUEST_BUDGET = 44;
const MAX_OFFENDERS = 8;

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function isOn(value) {
  return value === true || ["1", "true", "yes", "on"].includes(String(value ?? "").toLowerCase());
}

function client(env) {
  let used = 0;
  async function call(method, path, body) {
    used += 1;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      let response;
      try {
        response = await fetch(`${API}${path}`, {
          method,
          headers: {
            Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
            "Content-Type": "application/json",
            "User-Agent": "pandemic-evolved-discord-honeypot-worker (1.0)",
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      } catch (error) {
        if (attempt === 3) throw error;
        await sleep(400 * attempt);
        continue;
      }
      if (response.status === 429) {
        // Discord already handled the limit for the invocation; a short retry is enough here because
        // the next cron tick is only a minute away.
        const wait = Math.min(Number(response.headers.get("retry-after") ?? "1") * 1000, 5000);
        if (attempt === 3) throw new Error(`${method} ${path}: still rate limited`);
        await sleep(wait);
        continue;
      }
      if (response.status >= 500) {
        if (attempt === 3) throw new Error(`${method} ${path} → ${response.status}`);
        await sleep(400 * attempt);
        continue;
      }
      const text = await response.text();
      if (!response.ok) {
        const error = new Error(`${method} ${path} → ${response.status} ${text.slice(0, 200)}`);
        error.status = response.status;
        throw error;
      }
      return text ? JSON.parse(text) : null;
    }
    return null;
  }
  return { call, used: () => used, left: () => SUBREQUEST_BUDGET - used };
}

/** Identical to `warningPayload()` in scripts/discord-honeypot.mjs, minus the mutable counter. */
function warningPayload(count) {
  const line = `**Soft bans triggered:** ${count}`;
  const blurb =
    "**This is a monitored spam-trap channel.**\n" +
    "Any message sent here triggers an automatic **soft ban**: your recent messages are deleted, then you are unbanned.";
  return {
    content: `# 🚨 DO NOT POST IN THIS CHANNEL 🚨\n${blurb.replaceAll("**", "")}\n\n${line.replaceAll("**", "")}`,
    embeds: [{ color: 0xdc4c4c, title: "🚨 DO NOT POST IN THIS CHANNEL 🚨", description: `${blurb}\n\n${line}` }],
    allowed_mentions: { parse: [] },
  };
}

function counterIn(message) {
  for (const embed of message.embeds ?? []) {
    const match = COUNTER_PATTERN.exec(embed.description ?? "");
    if (match) return Number(match[1]);
  }
  return null;
}

/** The pinned message is the durable counter: read it, never assume a starting value. */
async function readCounter(call, channelId) {
  const pinned = await call("GET", `/channels/${channelId}/pins`).catch(() => []);
  for (const message of pinned ?? []) {
    const found = counterIn(message);
    if (found !== null) return { messageId: message.id, count: found };
  }
  return { messageId: null, count: null };
}

async function sweep(env) {
  if (!env.DISCORD_BOT_TOKEN) throw new Error("DISCORD_BOT_TOKEN is not set: run `wrangler secret put DISCORD_BOT_TOKEN`");
  const channelId = env.HONEYPOT_CHANNEL_ID;
  const guildId = env.HONEYPOT_GUILD_ID;
  if (!channelId || !guildId) throw new Error("HONEYPOT_CHANNEL_ID and HONEYPOT_GUILD_ID must be set in wrangler.jsonc");

  const dry = isOn(env.DRY_RUN);
  const tag = dry ? " [DRY-RUN]" : "";
  const log = (...args) => console.log(`${tag}`, ...args);
  const { call, left } = client(env);

  const { messageId, count } = await readCounter(call, channelId);
  if (count === null) {
    // The setup script owns that message. Without it the sweep still protects the channel, but the
    // counter cannot be written, so say so instead of inventing a number.
    log(`no warning message with a counter in #${channelId}; counting from 0 and leaving the pin alone`);
  } else {
    log(`counter reads ${count}`);
  }

  const messages = await call("GET", `/channels/${channelId}/messages?limit=100`);
  const offenders = new Map();
  for (const message of messages ?? []) {
    const author = message.author;
    if (!author || author.bot || message.webhook_id) continue;
    if (!offenders.has(author.id)) offenders.set(author.id, { author, ids: [] });
    offenders.get(author.id).ids.push(message.id);
  }
  if (offenders.size === 0) {
    log("sweep finished: the trap is empty");
    return { swept: 0, count: count ?? 0 };
  }

  const roles = await call("GET", `/guilds/${guildId}/roles`).catch(() => []);
  const staffRoles = new Set((roles ?? []).filter((role) => STAFF_ROLE_NAMES.has(role.name)).map((role) => role.id));

  let swept = 0;
  let counter = count ?? 0;
  for (const { author, ids } of offenders.values()) {
    if (swept >= MAX_OFFENDERS || left() < 6) {
      // Leftovers are one cron tick away; stopping here is better than a 429 mid-ban.
      log(`subrequest budget reached, leaving ${offenders.size - swept} offender(s) for the next run`);
      break;
    }
    const who = `${author.username ?? author.id} (${author.id})`;
    const member = await call("GET", `/guilds/${guildId}/members/${author.id}`).catch(() => null);
    if (member?.roles?.some((id) => staffRoles.has(id))) {
      log(`${author.username} has a staff role, left alone`);
      continue;
    }
    for (const id of ids) {
      if (dry) {
        log(`would delete message ${id}`);
        continue;
      }
      await call("DELETE", `/channels/${channelId}/messages/${id}`).catch(() => {});
    }
    if (dry) {
      log(`would soft-ban ${who}`);
      swept += 1;
      continue;
    }
    try {
      await call("PUT", `/guilds/${guildId}/bans/${author.id}`, { delete_message_seconds: BAN_DELETE_SECONDS });
    } catch (error) {
      // Usually the member sits above the bot, or the bot lost Ban Members. Log, keep serving.
      log(`could not ban ${who}: ${error.message}`);
      continue;
    }
    try {
      await call("DELETE", `/guilds/${guildId}/bans/${author.id}`);
    } catch (error) {
      // The ban stands, which is the worse half; a stuck ban is fixable by hand.
      log(`banned ${who} but could not unban: ${error.message}`);
    }
    counter += 1;
    swept += 1;
    log(`swept ${author.username ?? author.id} (${ids.length} message(s))`);
  }

  if (swept === 0) {
    log("sweep finished: nobody was swept");
    return { swept, count: counter };
  }
  if (dry) {
    log(`would leave the counter at ${counter}`);
    return { swept, count: counter, dry: true };
  }
  if (messageId) {
    await call("PATCH", `/channels/${channelId}/messages/${messageId}`, warningPayload(counter)).catch((error) => {
      log(`could not edit the counter: ${error.message}`);
    });
  }
  log(`sweep finished: ${swept} offender(s), counter ${counter}`);
  return { swept, count: counter };
}

export default {
  async scheduled(controller, env) {
    const started = new Date().toISOString();
    try {
      await sweep(env);
    } catch (error) {
      // A failed tick is only a failed tick: the next one is a minute away, and the gateway bot and
      // the GitHub Action can still reach the same channel.
      console.error(`${started} sweep failed: ${error?.stack ?? error}`);
      throw error;
    }
  },

  // Nothing here needs an inbound request, but an unhandled fetch makes the Worker look broken in
  // the dashboard when someone opens its URL.
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/") return new Response("not found\n", { status: 404 });
    return Response.json({
      service: "pandemic-evolved honeypot sweep",
      schedule: "every minute",
      channel: env.HONEYPOT_CHANNEL_ID ?? null,
      guild: env.HONEYPOT_GUILD_ID ?? null,
      dryRun: isOn(env.DRY_RUN),
    });
  },
};

// Exported for the local harness: it drives `sweep` with a stubbed fetch, so the logic is tested
// without a Discord token or a Cloudflare account.
export { sweep, warningPayload, COUNTER_PATTERN };
