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
 * `.honeypot-state.json` (gitignored) so a restart keeps counting where it stopped.
 *
 *   node scripts/discord-honeypot.mjs                 # connect and watch
 *   node scripts/discord-honeypot.mjs --dry-run       # log what it would do, ban nobody
 *   node scripts/discord-honeypot.mjs --dry-run --simulate   # prove the branch, then exit
 *
 * This is deliberately not part of `npm run discord:setup`: that script builds the server and exits,
 * while this is a process that has to keep running. The server works without it; the trap only does
 * while it is up.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const API = "https://discord.com/api/v10";
const DRY_RUN = process.argv.includes("--dry-run");
const SIMULATE = process.argv.includes("--simulate");
const ONCE = process.argv.includes("--once");
const BP = JSON.parse(readFileSync(join(ROOT, "discord", "server.json"), "utf8"));
// Tracked, not ignored: the GitHub Action commits the counter so it survives between runs.
const STATE_FILE = join(ROOT, "discord", "honeypot-state.json");
const HONEYPOT = BP.honeypot ?? { channel: "🚨-honeypot" };
const GUILD_MESSAGES = 1 << 9;
const GUILDS = 1 << 0;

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
    const response = await fetch(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}`,
        "Content-Type": "application/json",
        "User-Agent": "pandemic-evolved-discord-honeypot (1.0)",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.status === 429) {
      const retry = Number(response.headers.get("retry-after") ?? "2");
      log(`rate limited on ${path}, waiting ${retry}s`);
      await new Promise((done) => setTimeout(done, retry * 1000));
      continue;
    }
    const text = await response.text();
    if (!response.ok) throw new Error(`${method} ${path} → ${response.status} ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  }
  throw new Error(`${method} ${path}: still rate limited after four tries`);
}

function readState() {
  try {
    return JSON.parse(readFileSync(STATE_FILE, "utf8"));
  } catch {
    return { messageId: null, softBans: 0 };
  }
}

function writeState(state) {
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
  await rest("PUT", `/channels/${channel.id}/pins/${posted.id}`).catch(() => {});
  // The trap should look alive: the trap emoji and the server's own outbreak mark.
  const outbreak = await rest("GET", `/guilds/${guildId}/emojis`).catch(() => []);
  const custom = (outbreak ?? []).find((emoji) => emoji.name === "outbreak");
  await rest("PUT", `/channels/${channel.id}/messages/${posted.id}/reactions/${encodeURIComponent("🚨")}/@me`).catch(() => {});
  if (custom) {
    // A custom emoji is addressed as `name:id`; a bare id answers 400 Invalid Form Body.
    await rest(
      "PUT",
      `/channels/${channel.id}/messages/${posted.id}/reactions/${encodeURIComponent(`${custom.name}:${custom.id}`)}/@me`,
    ).catch(() => {});
  }
  log(`warning message posted and pinned (${posted.id})`);
}

async function editWarning() {
  if (!state.messageId) return;
  await rest("PATCH", `/channels/${channel.id}/messages/${state.messageId}`, warningPayload()).catch((error) => {
    log(`could not edit the counter: ${error.message}`);
  });
}

async function softBan(member) {
  if (DRY_RUN) {
    log(`would soft-ban ${member.username ?? member.id} (${member.id})`);
    return;
  }
  // One hour of messages goes with the ban; the unban that follows is what makes it soft.
  await rest("PUT", `/guilds/${guildId}/bans/${member.id}`, { delete_message_seconds: 3600 }).catch((error) => {
    log(`ban failed for ${member.id}: ${error.message}`);
  });
  await rest("DELETE", `/guilds/${guildId}/bans/${member.id}`).catch(() => {});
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
    for (const id of ids) await rest("DELETE", `/channels/${channel.id}/messages/${id}`).catch(() => {});
    await softBan(author);
    state.softBans += 1;
    writeState(state);
    banned += 1;
    log(`swept ${author.username ?? author.id} (${ids.length} message(s)) — soft ban #${state.softBans}`);
  }
  if (banned) await editWarning();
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
  await softBan({ ...author, ...(member?.user ?? {}) });
  state.softBans += 1;
  writeState(state);
  await editWarning();
  log(`soft ban #${state.softBans} done, counter updated`);
}

let sequence = null;
let heartbeat = null;
let socket = null;
let stopping = false;

function startHeartbeat(interval) {
  clearInterval(heartbeat);
  heartbeat = setInterval(() => {
    if (socket?.readyState === 1) socket.send(JSON.stringify({ op: 1, d: sequence }));
  }, interval);
}

async function connect() {
  const gateway = await rest("GET", "/gateway/bot");
  socket = new WebSocket(`${gateway.url}/?v=10&encoding=json`);
  socket.addEventListener("message", (event) => {
    const payload = JSON.parse(event.data);
    if (payload.s !== null && payload.s !== undefined) sequence = payload.s;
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
    if (payload.op === 7 || payload.op === 9) {
      socket.close();
      return;
    }
    if (payload.op === 0 && payload.t === "READY") {
      log(`gateway ready as ${payload.d.user.username}#${payload.d.user.discriminator}, watching #${HONEYPOT.channel}`);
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
  socket.addEventListener("close", () => {
    clearInterval(heartbeat);
    if (stopping) return;
    log("gateway closed, reconnecting in 5s");
    setTimeout(() => connect().catch((error) => log(`reconnect failed: ${error.message}`)), 5000);
  });
}

loadEnv();
if (!process.env.DISCORD_BOT_TOKEN) {
  console.error("DISCORD_BOT_TOKEN is not set; it belongs in `.env.local` (gitignored).");
  process.exit(1);
}

const me = await rest("GET", "/users/@me");
botId = me.id;
const guilds = await rest("GET", "/users/@me/guilds");
const guild =
  (process.env.DISCORD_GUILD_ID ? guilds.find((entry) => entry.id === process.env.DISCORD_GUILD_ID) : null) ??
  guilds.find((entry) => entry.name === BP.guild) ??
  (guilds.length === 1 ? guilds[0] : null);
if (!guild) throw new Error(`the bot is not in ${BP.guild ?? "the server"}`);
guildId = guild.id;

const channels = await rest("GET", `/guilds/${guildId}/channels`);
channel = channels.find((entry) => entry.name === HONEYPOT.channel && entry.type === 0);
if (!channel) {
  throw new Error(`#${HONEYPOT.channel} does not exist yet — run \`npm run discord:setup\` first`);
}

const roles = await rest("GET", `/guilds/${guildId}/roles`);
const staffNames = new Set(["Admin", "Moderator"]);
staffRoles = new Set(roles.filter((role) => staffNames.has(role.name)).map((role) => role.id));

log(`honeypot is #${channel.name} in ${guild.name}${DRY_RUN ? " (dry run: nobody is banned)" : ""}`);
await ensureWarning();
if (ONCE) {
  const swept = await sweep();
  log(swept ? `sweep finished: ${swept} soft ban(s)` : "sweep finished: the trap is empty");
  process.exit(0);
}
await connect();

process.on("SIGINT", () => {
  stopping = true;
  clearInterval(heartbeat);
  socket?.close();
  log("stopped");
  process.exit(0);
});
