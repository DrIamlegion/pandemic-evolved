#!/usr/bin/env node
/**
 * The honeypot: a public channel with one rule and one consequence.
 *
 * Discord has no "soft ban on message" setting, so this is the smallest bot that does it. It holds a
 * gateway connection with the GUILD_MESSAGES intent — not the privileged Message Content one, because
 * the content is never needed: only that somebody posted in this channel, and who.
 *
 * A message there is answered with a soft ban: a ban with `delete_message_seconds` set, immediately
 * followed by an unban. The member is out, their recent messages are gone, and they can come back and
 * read the warning. The warning message carries the counter and is edited in place; the count lives in
 * `discord/honeypot-state.json` (tracked, so the scheduled GitHub Action can commit it between runs).
 *
 *   node scripts/discord-honeypot.mjs                 # connect and watch
 *   node scripts/discord-honeypot.mjs --dry-run       # log what it would do, change nothing
 *   node scripts/discord-honeypot.mjs --simulate      # dry run plus one fake message, then exit
 *   node scripts/discord-honeypot.mjs --once          # one sweep of the channel, then exit (CI)
 *
 * A dry run (and therefore a simulation) writes no state, edits no message, deletes and bans nothing:
 * every action that would touch Discord becomes a `[DRY-RUN]` line instead.
 *
 * This is deliberately not part of `npm run discord:setup`: that script builds the server and exits,
 * while this is a process that has to keep running. `scripts/install-honeypot-task.ps1` registers it
 * with Windows Task Scheduler.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const API = "https://discord.com/api/v10";
const SIMULATE = process.argv.includes("--simulate");
const ONCE = process.argv.includes("--once");
// A simulation must never touch the server, so it implies a dry run.
const DRY_RUN = process.argv.includes("--dry-run") || SIMULATE;
const TAG = DRY_RUN ? "[DRY-RUN] " : "";
const BP = JSON.parse(readFileSync(join(ROOT, "discord", "server.json"), "utf8"));
const STATE_FILE = join(ROOT, "discord", "honeypot-state.json");
const HONEYPOT = BP.honeypot ?? { channel: "🚨-honeypot" };
// Cloud hosts pass ids, because they should not depend on a channel name; locally the blueprint's
// name is enough. Both are read from the environment first and `.env.local` only fills the gaps.
const CHANNEL_ID = process.env.HONEYPOT_CHANNEL_ID?.trim() || null;
const GUILD_ID_ENV = (process.env.HONEYPOT_GUILD_ID ?? process.env.DISCORD_GUILD_ID)?.trim() || null;
const GUILD_MESSAGES = 1 << 9;
const GUILDS = 1 << 0;
const BAN_DELETE_SECONDS = 3600;

const log = (...args) => console.log(new Date().toISOString().slice(11, 19), ...args);

function loadEnv() {
  for (const file of [".env.local", ".env"]) {
    const path = join(ROOT, file);
    if (!existsSync(path)) continue;
    for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
      const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
      if (!match) continue;
      const value = match[2].trim().replace(/^(['"])(.*)\1$/, "$2");
      if (process.env[match[1]] === undefined) process.env[match[1]] = value;
    }
  }
}

async function rest(method, path, body) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    let response;
    try {
      response = await fetch(`${API}${path}`, {
        method,
        headers: {
          Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}`,
          "Content-Type": "application/json",
          "User-Agent": "pandemic-evolved-discord-honeypot (1.0)",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (error) {
      // A dropped connection is worth another try; a 4xx is not.
      log(`network error on ${method} ${path}: ${error.message}`);
      await new Promise((done) => setTimeout(done, 1000 * (attempt + 1)));
      continue;
    }
    if (response.status === 429) {
      const retry = Number(response.headers.get("retry-after") ?? "2");
      log(`rate limited on ${path}, waiting ${retry}s`);
      await new Promise((done) => setTimeout(done, retry * 1000));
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
  throw new Error(`${method} ${path}: gave up after four tries`);
}

function readState() {
  try {
    const parsed = JSON.parse(readFileSync(STATE_FILE, "utf8"));
    return { messageId: parsed.messageId ?? null, softBans: Number(parsed.softBans) || 0 };
  } catch {
    return { messageId: null, softBans: 0 };
  }
}

function writeState(state) {
  if (DRY_RUN) return; // a dry run leaves the counter exactly where it found it
  writeFileSync(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);
}

const state = readState();
let channel = null;
let guildId = null;
let botId = null;
let staffRoles = new Set();
let warned = false;

function warningPayload() {
  const line = `**Soft bans triggered:** ${state.softBans}`;
  const blurb =
    "**This is a monitored spam-trap channel.**\n" +
    "Any message sent here triggers an automatic **soft ban**: your recent messages are deleted, then you are unbanned.";
  return {
    // Content and embed, so the warning still reads in a client that never renders embeds.
    content: `# 🚨 DO NOT POST IN THIS CHANNEL 🚨\n${blurb.replaceAll("**", "")}\n\n${line.replaceAll("**", "")}`,
    embeds: [{ color: 0xdc4c4c, title: "🚨 DO NOT POST IN THIS CHANNEL 🚨", description: `${blurb}\n\n${line}` }],
    allowed_mentions: { parse: [] },
  };
}

async function ensureWarning() {
  if (warned) return;
  if (DRY_RUN) {
    log(`${TAG}Would post and pin the warning message (counter ${state.softBans}) unless it is already there`);
    warned = true;
    return;
  }
  const messages = await rest("GET", `/channels/${channel.id}/messages?limit=50`);
  const mine = messages?.find((message) => message.author?.id === botId && message.embeds?.length);
  if (mine) {
    state.messageId = mine.id;
    warned = true;
    log(`warning message already posted (${mine.id})`);
    return;
  }
  const posted = await rest("POST", `/channels/${channel.id}/messages`, warningPayload());
  state.messageId = posted.id;
  writeState(state);
  warned = true;
  await rest("PUT", `/channels/${channel.id}/pins/${posted.id}`).catch((error) => {
    log(`could not pin the warning: ${error.message}`);
  });
  // The trap should look alive: the trap emoji and the server's own outbreak mark.
  const outbreak = await rest("GET", `/guilds/${guildId}/emojis`).catch(() => []);
  const custom = (outbreak ?? []).find((emoji) => emoji.name === "outbreak");
  await rest("PUT", `/channels/${channel.id}/messages/${posted.id}/reactions/${encodeURIComponent("🚨")}/@me`).catch(
    (error) => log(`could not add the 🚨 reaction: ${error.message}`),
  );
  if (custom) {
    // A custom emoji is addressed as `name:id`; a bare id answers 400 Invalid Form Body.
    await rest(
      "PUT",
      `/channels/${channel.id}/messages/${posted.id}/reactions/${encodeURIComponent(`${custom.name}:${custom.id}`)}/@me`,
    ).catch((error) => log(`could not add the outbreak reaction: ${error.message}`));
  }
  log(`warning message posted and pinned (${posted.id})`);
}

const COUNTER_PATTERN = /Soft bans triggered:\**\s*(\d+)/;

function counterIn(message) {
  if (!message || message.author?.id !== botId) return null;
  // The bot's own message keeps its embeds even without the Message Content intent, so the counter
  // can be read back with exactly the intents the trap already asks for.
  for (const embed of message.embeds ?? []) {
    const match = COUNTER_PATTERN.exec(embed.description ?? "");
    if (match) return Number(match[1]);
  }
  return null;
}

async function readCounterFromDiscord() {
  const pinned = await rest("GET", `/channels/${channel.id}/pins`).catch(() => []);
  for (const message of pinned ?? []) {
    const found = counterIn(message);
    if (found !== null) {
      state.messageId = message.id;
      return found;
    }
  }
  if (state.messageId) {
    const own = await rest("GET", `/channels/${channel.id}/messages/${state.messageId}`).catch(() => null);
    const found = counterIn(own);
    if (found !== null) return found;
  }
  return null;
}

/**
 * A fresh container has no state file, and a rebuilt one may have an older copy. The pinned message
 * is the durable copy, so the higher of the two wins and a restart can never lower the counter.
 */
async function reconcileCounter() {
  const fromDiscord = await readCounterFromDiscord();
  if (fromDiscord === null) {
    log(`no counter in Discord yet; keeping ${state.softBans}`);
    return;
  }
  if (fromDiscord > state.softBans) {
    log(`counter recovered from Discord: ${state.softBans} → ${fromDiscord}`);
    state.softBans = fromDiscord;
    writeState(state);
  } else if (fromDiscord < state.softBans) {
    log(`Discord shows ${fromDiscord}, the file ${state.softBans}; rewriting the message`);
    await editWarning();
  }
}

async function editWarning() {
  if (DRY_RUN) {
    log(`${TAG}Would leave the counter at ${state.softBans}`);
    return;
  }
  if (!state.messageId) return;
  await rest("PATCH", `/channels/${channel.id}/messages/${state.messageId}`, warningPayload()).catch((error) => {
    log(`could not edit the counter: ${error.message}`);
  });
}

/** Returns true when the member is gone (or would be, in a dry run); false when Discord refused. */
async function softBan(member) {
  const who = `${member.username ?? member.id} (${member.id})`;
  if (DRY_RUN) {
    log(`${TAG}Would soft-ban ${who}`);
    return true;
  }
  try {
    // One hour of messages goes with the ban; the unban that follows is what makes it soft.
    await rest("PUT", `/guilds/${guildId}/bans/${member.id}`, { delete_message_seconds: BAN_DELETE_SECONDS });
  } catch (error) {
    // Usually the member's role sits above the bot's, or the bot lost Ban Members: log, keep serving.
    log(`could not ban ${who}: ${error.message}`);
    return false;
  }
  try {
    await rest("DELETE", `/guilds/${guildId}/bans/${member.id}`);
  } catch (error) {
    // The ban itself stands, which is the worse half; a stuck ban is fixable by hand.
    log(`banned ${who} but could not unban: ${error.message}`);
  }
  return true;
}

/**
 * One pass over the channel, for the scheduled GitHub Action: no gateway, no long-lived process.
 * Everything a message needs is its author, so the missing Message Content intent costs nothing.
 */
async function sweep() {
  const messages = await rest("GET", `/channels/${channel.id}/messages?limit=100`);
  const offenders = new Map();
  for (const message of messages ?? []) {
    const author = message.author;
    if (!author || author.bot || message.webhook_id) continue;
    if (!offenders.has(author.id)) offenders.set(author.id, { author, ids: [] });
    offenders.get(author.id).ids.push(message.id);
  }
  if (offenders.size === 0) return 0;
  let banned = 0;
  for (const { author, ids } of offenders.values()) {
    const member = await rest("GET", `/guilds/${guildId}/members/${author.id}`).catch(() => null);
    if (member?.roles?.some((id) => staffRoles.has(id))) {
      log(`${author.username} has a staff role, left alone`);
      continue;
    }
    // The ban's own delete window covers the last hour guild-wide; these are what is left in the trap.
    for (const id of ids) {
      if (DRY_RUN) log(`${TAG}Would delete message ${id}`);
      else await rest("DELETE", `/channels/${channel.id}/messages/${id}`).catch(() => {});
    }
    if (!(await softBan(author))) continue;
    if (!DRY_RUN) {
      state.softBans += 1;
      writeState(state);
    }
    banned += 1;
    log(`${TAG}swept ${author.username ?? author.id} (${ids.length} message(s))`);
  }
  if (banned && !DRY_RUN) await editWarning();
  return banned;
}

async function onMessage(data) {
  if (!channel || data.channel_id !== channel.id) return;
  const author = data.author;
  if (!author || author.bot || data.webhook_id) return;
  const member =
    data.member?.roles && data.member.roles.length
      ? data.member
      : await rest("GET", `/guilds/${guildId}/members/${author.id}`).catch(() => null);
  if (member?.roles?.some((id) => staffRoles.has(id))) {
    log(`${author.username} has a staff role, left alone`);
    return;
  }
  log(`${author.username ?? author.id} posted in #${HONEYPOT.channel}`);
  if (!(await softBan({ ...author, ...(member?.user ?? {}) }))) {
    log(`${TAG}counter unchanged: the soft ban did not go through`);
    return;
  }
  if (DRY_RUN) {
    log(`${TAG}counter stays at ${state.softBans}`);
    return;
  }
  state.softBans += 1;
  writeState(state);
  await editWarning();
  log(`soft ban #${state.softBans} done, counter updated`);
}

let sequence = null;
let heartbeat = null;
let socket = null;
let stopping = false;
let reconnectAttempt = 0;
let lastAck = true;

// Retrying these with the same token would just loop; report and stop instead.
const FATAL_CLOSE = {
  4004: "authentication failed — the token in .env.local is wrong or was reset",
  4010: "invalid shard",
  4011: "sharding required",
  4012: "invalid API version",
  4013: "invalid intents — the bot needs GUILD_MESSAGES",
  4014: "disallowed intents — this bot must not need Message Content",
};

function startHeartbeat(interval) {
  clearInterval(heartbeat);
  lastAck = true;
  heartbeat = setInterval(() => {
    if (socket?.readyState !== 1) return;
    if (!lastAck) {
      // Discord never answered the previous beat: the socket is a zombie, so replace it.
      log("no heartbeat ack, dropping the socket");
      socket.close();
      return;
    }
    lastAck = false;
    socket.send(JSON.stringify({ op: 1, d: sequence }));
  }, interval);
}

function scheduleReconnect() {
  if (stopping) return;
  // 5s, 10s, 20s, 40s, then a minute, with jitter so restarts do not synchronise.
  const base = Math.min(5000 * 2 ** reconnectAttempt, 60000);
  const wait = Math.round(base * (0.75 + Math.random() * 0.5));
  reconnectAttempt = Math.min(reconnectAttempt + 1, 4);
  log(`reconnecting in ${(wait / 1000).toFixed(1)}s (attempt ${reconnectAttempt})`);
  setTimeout(() => {
    connect().catch((error) => {
      log(`reconnect failed: ${error.message}`);
      scheduleReconnect();
    });
  }, wait);
}

async function connect() {
  const gateway = await rest("GET", "/gateway/bot");
  socket = new WebSocket(`${gateway.url}/?v=10&encoding=json`);

  socket.addEventListener("message", (event) => {
    let payload;
    try {
      payload = JSON.parse(event.data);
    } catch {
      log("gateway sent something that is not JSON, ignoring");
      return;
    }
    if (payload.s !== null && payload.s !== undefined) sequence = payload.s;
    if (payload.op === 11) {
      lastAck = true;
      return;
    }
    if (payload.op === 10) {
      startHeartbeat(payload.d.heartbeat_interval);
      socket.send(
        JSON.stringify({
          op: 2,
          d: {
            token: process.env.DISCORD_BOT_TOKEN,
            intents: GUILDS | GUILD_MESSAGES,
            properties: { os: "linux", browser: "pandemic-evolved", device: "pandemic-evolved" },
          },
        }),
      );
      return;
    }
    if (payload.op === 7) {
      log("gateway asked to reconnect");
      socket.close();
      return;
    }
    if (payload.op === 9) {
      // Invalid session: a fresh identify needs a new socket, and a resume would be pointless.
      sequence = null;
      log("gateway session invalid, reconnecting");
      socket.close();
      return;
    }
    if (payload.op === 0 && payload.t === "READY") {
      reconnectAttempt = 0;
      log(`gateway ready as ${payload.d.user.username}, watching #${HONEYPOT.channel}`);
      if (SIMULATE) {
        onMessage({
          channel_id: channel.id,
          guild_id: guildId,
          author: { id: "0", username: "simulated-spammer", bot: false },
          member: { roles: [] },
        })
          .then(() => {
            log("simulation finished");
            process.exit(0);
          })
          .catch((error) => {
            log(`simulation failed: ${error.message}`);
            process.exit(1);
          });
      }
      return;
    }
    if (payload.op === 0 && payload.t === "MESSAGE_CREATE") {
      onMessage(payload.d).catch((error) => log(`message handler failed: ${error.message}`));
    }
  });

  socket.addEventListener("error", (event) => {
    log(`gateway socket error: ${event.message ?? event.type ?? "unknown"}`);
  });

  socket.addEventListener("close", (event) => {
    clearInterval(heartbeat);
    const fatal = FATAL_CLOSE[event.code];
    if (fatal) {
      log(`gateway closed (${event.code}): ${fatal}`);
      process.exit(1);
    }
    log(`gateway closed (${event.code}${event.reason ? ` ${event.reason}` : ""})`);
    if (event.code === 4007 || event.code === 4009) sequence = null; // not resumable
    scheduleReconnect();
  });
}

// A watcher should outlive a single failed request, so a stray rejection is only logged; a real
// crash exits non-zero instead, because every host here restarts the process and a broken half-alive
// instance would keep the trap quietly offline.
process.on("unhandledRejection", (error) => log(`unhandled rejection: ${error?.message ?? error}`));
process.on("uncaughtException", (error) => {
  log(`uncaught exception: ${error?.stack ?? error}`);
  process.exit(1);
});

function shutdown(signal) {
  stopping = true;
  clearInterval(heartbeat);
  socket?.close();
  log(`stopped (${signal})`);
  process.exit(0);
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

async function main() {
  loadEnv();
  if (!process.env.DISCORD_BOT_TOKEN) {
    console.error("DISCORD_BOT_TOKEN is not set; pass it in the environment or in `.env.local` (gitignored).");
    process.exit(1);
  }

  const me = await rest("GET", "/users/@me");
  botId = me.id;
  const guilds = await rest("GET", "/users/@me/guilds");
  const guild =
    (GUILD_ID_ENV ? guilds.find((entry) => entry.id === GUILD_ID_ENV) : null) ??
    guilds.find((entry) => entry.name === BP.guild) ??
    (guilds.length === 1 ? guilds[0] : null);
  if (!guild) throw new Error(`the bot is not in ${BP.guild ?? "the server"}`);
  guildId = guild.id;

  const channels = await rest("GET", `/guilds/${guildId}/channels`);
  channel = CHANNEL_ID
    ? channels.find((entry) => entry.id === CHANNEL_ID)
    : channels.find((entry) => entry.name === HONEYPOT.channel && entry.type === 0);
  if (!channel) {
    throw new Error(
      CHANNEL_ID
        ? `HONEYPOT_CHANNEL_ID ${CHANNEL_ID} is not a channel in ${guild.name}`
        : `#${HONEYPOT.channel} does not exist yet — run \`npm run discord:setup\` first`,
    );
  }

  const roles = await rest("GET", `/guilds/${guildId}/roles`);
  const staffNames = new Set(["Admin", "Moderator"]);
  staffRoles = new Set(roles.filter((role) => staffNames.has(role.name)).map((role) => role.id));

  log(
    `honeypot is #${channel.name} in ${guild.name}${DRY_RUN ? " (dry run: nobody is banned, nothing is written)" : ""}`,
  );
  await ensureWarning();
  await reconcileCounter();
  if (ONCE) {
    const swept = await sweep();
    log(swept ? `${TAG}sweep finished: ${swept} offender(s)` : `${TAG}sweep finished: the trap is empty`);
    process.exit(0);
  }
  await connect();
}

main().catch((error) => {
  log(`startup failed: ${error.message}`);
  process.exit(1);
});
