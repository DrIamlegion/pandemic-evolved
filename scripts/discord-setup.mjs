#!/usr/bin/env node
/**
 * Builds the community server described in `discord/server.json`, over the Discord REST API.
 *
 * Three things are done by hand first, because the API has no call for them — and nothing else is:
 *
 *   1. create the server            (there is no `POST /guilds`)
 *   2. invite the bot               (Manage Channels, Manage Roles, Send Messages)
 *   3. enable Community             (announcement channels and the welcome screen need it)
 *
 * After that this builds the whole blueprint: roles with colours and permissions, categories,
 * text/forum/voice channels with their topics, slowmode and forum tags, the channel overwrites, the
 * `#start-here` copy, the welcome screen, onboarding, the GitHub webhook, the server icon and a
 * never-expiring invite. The icon is uploaded from `discord/icon.png`; the settings screen is not
 * part of the runbook any more.
 *
 * It is idempotent and it never deletes: roles, categories and channels are found by name and
 * patched, a channel the bot has already posted in is left alone, and an existing invite is
 * reused. Run it again after enabling Community to pick up the announcement channel.
 *
 *   node scripts/discord-setup.mjs --dry-run   # validate the blueprint, print the plan, send nothing
 *   npm run discord:setup                      # apply it
 *
 * The token lives in `DISCORD_BOT_TOKEN` in `.env.local` (gitignored) and needs Manage Channels,
 * Manage Roles and Send Messages — Administrator is the simple choice for a one-off setup.
 * `DISCORD_GUILD_ID` picks the server; without it the bot's only server is used, or the one named
 * in the blueprint.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const API = "https://discord.com/api/v10";
const DRY_RUN = process.argv.includes("--dry-run");
// The blueprint's own directory: its assets (the icon) are named relative to server.json, so the
// plan carries no paths that depend on where the script is run from.
const BLUEPRINT_DIR = join(ROOT, "discord");
const BP = JSON.parse(readFileSync(join(BLUEPRINT_DIR, "server.json"), "utf8"));

/** Discord's permission bits, named so the blueprint reads like the server settings screen. */
const PERMISSIONS = {
  CREATE_INSTANT_INVITE: 0,
  KICK_MEMBERS: 1,
  BAN_MEMBERS: 2,
  ADMINISTRATOR: 3,
  MANAGE_CHANNELS: 4,
  MANAGE_GUILD: 5,
  ADD_REACTIONS: 6,
  VIEW_AUDIT_LOG: 7,
  PRIORITY_SPEAKER: 8,
  STREAM: 9,
  VIEW_CHANNEL: 10,
  SEND_MESSAGES: 11,
  SEND_TTS_MESSAGES: 12,
  MANAGE_MESSAGES: 13,
  EMBED_LINKS: 14,
  ATTACH_FILES: 15,
  READ_MESSAGE_HISTORY: 16,
  MENTION_EVERYONE: 17,
  USE_EXTERNAL_EMOJIS: 18,
  VIEW_GUILD_INSIGHTS: 19,
  CONNECT: 20,
  SPEAK: 21,
  MUTE_MEMBERS: 22,
  DEAFEN_MEMBERS: 23,
  MOVE_MEMBERS: 24,
  USE_VAD: 25,
  CHANGE_NICKNAME: 26,
  MANAGE_NICKNAMES: 27,
  MANAGE_ROLES: 28,
  MANAGE_WEBHOOKS: 29,
  MANAGE_GUILD_EXPRESSIONS: 30,
  USE_APPLICATION_COMMANDS: 31,
  REQUEST_TO_SPEAK: 32,
  MANAGE_EVENTS: 33,
  MANAGE_THREADS: 34,
  CREATE_PUBLIC_THREADS: 35,
  CREATE_PRIVATE_THREADS: 36,
  USE_EXTERNAL_STICKERS: 37,
  SEND_MESSAGES_IN_THREADS: 38,
  MODERATE_MEMBERS: 40,
};

const TYPES = { text: 0, voice: 2, announcement: 5, forum: 15 };
const MUTED_ROLE = "Muted";
/** A muted member is stopped per channel: Discord roles only grant, they cannot deny. */
const MUTE_DENY = ["SEND_MESSAGES", "SEND_MESSAGES_IN_THREADS", "ADD_REACTIONS", "CREATE_PUBLIC_THREADS", "SPEAK"];
/** A retired channel keeps its history and stops taking posts: reading stays, writing ends. */
const RETIRE_DENY = ["SEND_MESSAGES", "SEND_MESSAGES_IN_THREADS", "ADD_REACTIONS", "CREATE_PUBLIC_THREADS"];

const bitfield = (names = []) => names.reduce((total, name) => total | (1n << BigInt(PERMISSIONS[name])), 0n).toString();
const colour = (hex) => parseInt(String(hex).replace("#", ""), 16);

function splitMessage(text, limit = 1900) {
  const chunks = [];
  let current = "";
  for (const line of text.split("\n")) {
    if (current.length + line.length + 1 > limit) {
      if (current) chunks.push(current);
      current = line.slice(0, limit);
    } else {
      current = current ? `${current}\n${line}` : line;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

/** The next weekday (0 = Sunday) at the blueprint's UTC hour, so a re-run does not pile up past events. */
function nextOccurrence(event) {
  const now = new Date();
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), event.hourUtc ?? 19, 0, 0),
  );
  start.setUTCDate(start.getUTCDate() + (((event.weekday ?? 6) - start.getUTCDay() + 7) % 7));
  if (start.getTime() <= now.getTime()) start.setUTCDate(start.getUTCDate() + 7);
  return start;
}

function validate() {
  const problems = [];
  const roleNames = new Set((BP.roles ?? []).map((role) => role.name));
  const channelNames = new Map();
  for (const role of BP.roles ?? []) {
    for (const name of role.permissions ?? []) {
      if (!(name in PERMISSIONS)) problems.push(`role ${role.name}: unknown permission ${name}`);
    }
  }
  for (const category of BP.categories ?? []) {
    for (const channel of category.channels ?? []) {
      if (!(channel.type in TYPES)) problems.push(`${channel.name}: unknown channel type ${channel.type}`);
      if (channelNames.has(channel.name)) problems.push(`channel ${channel.name} is defined twice`);
      channelNames.set(channel.name, channel.type);
      for (const overwrite of channel.overwrites ?? []) {
        if (overwrite.role !== "@everyone" && !roleNames.has(overwrite.role)) {
          problems.push(`${channel.name}: overwrite names unknown role ${overwrite.role}`);
        }
        for (const name of [...(overwrite.allow ?? []), ...(overwrite.deny ?? [])]) {
          if (!(name in PERMISSIONS)) problems.push(`${channel.name}: unknown permission ${name}`);
        }
      }
    }
  }
  for (const message of BP.messages ?? []) {
    if (!channelNames.has(message.channel)) problems.push(`message targets unknown channel ${message.channel}`);
  }
  for (const entry of BP.retired ?? []) {
    if (!entry.channel) problems.push("retired entry without a channel name");
    for (const name of entry.deny ?? []) {
      if (!(name in PERMISSIONS)) problems.push(`retire #${entry.channel}: unknown permission ${name}`);
    }
    // The redirect is one message: a channel that is being closed is the wrong place for a thread.
    if (entry.redirect && entry.redirect.length > 2000) {
      problems.push(`retire #${entry.channel}: the redirect must fit one message (2000 chars)`);
    }
    if (entry.topic && entry.topic.length > 1024) {
      problems.push(`retire #${entry.channel}: topic over 1024 chars`);
    }
  }
  for (const entry of BP.welcomeScreen?.channels ?? []) {
    if (!channelNames.has(entry.channel)) problems.push(`welcome screen names unknown channel ${entry.channel}`);
    // Discord refuses a welcome card without 1–50 characters of description.
    if (!entry.description || entry.description.length > 50) {
      problems.push(`welcome screen ${entry.channel}: description must be 1–50 characters`);
    }
  }
  if (BP.invite && !channelNames.has(BP.invite.channel)) problems.push(`invite targets unknown channel ${BP.invite.channel}`);
  for (const webhook of BP.webhooks ?? []) {
    if (!channelNames.has(webhook.channel)) problems.push(`webhook "${webhook.name}": unknown channel ${webhook.channel}`);
  }
  if (BP.icon && !existsSync(join(BLUEPRINT_DIR, BP.icon))) {
    problems.push(`icon ${BP.icon}: no such file beside server.json`);
  }
  if (BP.onboarding) {
    const prompts = BP.onboarding.prompts ?? [];
    if (prompts.length < 1 || prompts.length > 7) problems.push("onboarding: Discord takes 1–7 prompts");
    for (const prompt of prompts) {
      if (!prompt.title || prompt.title.length > 100) problems.push(`onboarding prompt "${prompt.title}": title must be 1–100 characters`);
      const options = prompt.options ?? [];
      if (options.length < 1 || options.length > 15) problems.push(`onboarding prompt "${prompt.title}": 1–15 options`);
      for (const option of options) {
        if (!option.title || option.title.length > 50) problems.push(`onboarding option in "${prompt.title}": title must be 1–50 characters`);
        if (option.description && option.description.length > 100) {
          problems.push(`onboarding option "${option.title}": description must be at most 100 characters`);
        }
        for (const role of option.roles ?? []) {
          if (!roleNames.has(role)) problems.push(`onboarding option "${option.title}": unknown role ${role}`);
        }
        for (const channel of option.channels ?? []) {
          if (!channelNames.has(channel)) problems.push(`onboarding option "${option.title}": unknown channel ${channel}`);
        }
        if ((option.roles ?? []).length === 0 && (option.channels ?? []).length === 0) {
          problems.push(`onboarding option "${option.title}": needs a role or a channel`);
        }
      }
    }
    for (const name of BP.onboarding.defaultChannels ?? []) {
      if (!channelNames.has(name)) problems.push(`onboarding: unknown default channel ${name}`);
    }
  }
  for (const emoji of BP.emojis ?? []) {
    if (!/^[A-Za-z0-9_]{2,32}$/.test(emoji.name ?? "")) {
      problems.push(`emoji ${emoji.name}: 2-32 letters, digits or underscores`);
    }
    if (!emoji.file || !existsSync(join(BLUEPRINT_DIR, emoji.file))) {
      problems.push(`emoji ${emoji.name}: no such file beside server.json`);
    }
  }
  for (const rule of BP.autoMod ?? []) {
    if (!rule.name) problems.push("auto-mod rule without a name");
    if (rule.action?.alert && !channelNames.has(rule.action.alert)) {
      problems.push(`auto-mod ${rule.name}: unknown alert channel ${rule.action.alert}`);
    }
    for (const role of rule.exemptRoles ?? []) {
      if (!roleNames.has(role)) problems.push(`auto-mod ${rule.name}: unknown role ${role}`);
    }
    for (const name of rule.exemptChannels ?? []) {
      if (!channelNames.has(name)) problems.push(`auto-mod ${rule.name}: unknown channel ${name}`);
    }
    if (rule.exemptChannelsExcept && !channelNames.has(rule.exemptChannelsExcept)) {
      problems.push(`auto-mod ${rule.name}: unknown channel ${rule.exemptChannelsExcept}`);
    }
    if (rule.timeoutSeconds !== undefined && (rule.timeoutSeconds < 1 || rule.timeoutSeconds > 2419200)) {
      problems.push(`auto-mod ${rule.name}: a timeout is 1–2419200 seconds`);
    }
  }
  if (BP.event) {
    if (!BP.event.name) problems.push("event: a name is required");
    if (!BP.event.location) problems.push("event: an external event needs a location");
  }
  if (BP.memberVerification) {
    const text = BP.memberVerification.description ?? "";
    // Discord shows this above the single "I have read and agree" checkbox; the field list is legacy
    // and any form_fields sent today come back as MEMBER_VERIFICATION_INVALID_FIELD_TYPE.
    if (!text) problems.push("rules screening: a description is required");
    if (text.length > 300) problems.push(`rules screening: description is ${text.length} chars, the limit is 300`);
  }
  return problems;
}

function printPlan() {
  console.log(`Server: ${BP.guild ?? "(from DISCORD_GUILD_ID)"}`);
  if (BP.icon) console.log(`Icon:   ${BP.icon}`);
  console.log(`Roles:  ${(BP.roles ?? []).map((role) => role.name).join(", ")}`);
  for (const category of BP.categories ?? []) {
    console.log(`\n${category.name}`);
    for (const channel of category.channels ?? []) {
      const extras = [
        channel.slowmode ? `slowmode ${channel.slowmode}s` : "",
        channel.tags ? `tags: ${channel.tags.join(" / ")}` : "",
        channel.overwrites ? `${channel.overwrites.length} overwrite(s)` : "",
      ].filter(Boolean);
      console.log(`  #${channel.name.padEnd(18)} ${channel.type.padEnd(12)} ${extras.join(" · ")}`);
    }
  }
  for (const message of BP.messages ?? []) {
    const chunks = splitMessage(message.content).length;
    console.log(`\nPost in #${message.channel}: ${message.content.length} chars → ${chunks} message(s)${message.pin ? " (vastgepind)" : ""}`);
  }
  for (const entry of BP.retired ?? []) {
    const steps = [
      "read-only for @everyone",
      "webhooks removed",
      entry.redirect ? `redirect post${entry.pin ? " (vastgepind)" : ""}` : "",
    ].filter(Boolean);
    console.log(`\nRetire #${entry.channel}: ${steps.join(" · ")}`);
  }
  if (BP.onboarding) {
    console.log(`\nOnboarding (${BP.onboarding.mode ?? "default"}, default: ${(BP.onboarding.defaultChannels ?? []).join(", ")})`);
    for (const prompt of BP.onboarding.prompts ?? []) {
      console.log(`  ${prompt.required ? "*" : " "} ${prompt.title} → ${prompt.options.map((option) => option.title).join(" / ")}`);
    }
  }
  for (const webhook of BP.webhooks ?? []) {
    console.log(`Webhook "${webhook.name}" in #${webhook.channel}: url opgeslagen in .env.local als ${webhook.env ?? "DISCORD_GITHUB_WEBHOOK_URL"}`);
  }
  if ((BP.emojis ?? []).length) console.log(`\nEmoji:  ${BP.emojis.map((emoji) => `:${emoji.name}:`).join(" ")}`);
  if ((BP.autoMod ?? []).length) console.log(`Auto-mod: ${BP.autoMod.map((rule) => rule.name).join(" / ")}`);
  if (BP.event) console.log(`Event:  ${BP.event.name} (weekday ${BP.event.weekday}, ${BP.event.hourUtc}:00Z)`);
  if (BP.memberVerification) {
    console.log(`Screen: members accept the rules before they see a channel (${BP.memberVerification.description.length} chars)`);
  }
  console.log(`\nInvite: #${BP.invite?.channel ?? "-"} (never expires)`);
  console.log("Dry run: nothing was sent.");
}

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

async function api(method, path, body) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await fetch(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bot ${process.env.DISCORD_BOT_TOKEN}`,
        "Content-Type": "application/json",
        "User-Agent": "pandemic-evolved-discord-setup (1.0)",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.status === 429) {
      const retry = await response.json().catch(() => ({ retry_after: 1 }));
      await new Promise((done) => setTimeout(done, Math.ceil((retry.retry_after ?? 1) * 1000) + 250));
      continue;
    }
    if (!response.ok) {
      const text = (await response.text()).slice(0, 400);
      throw new Error(`${method} ${path} → ${response.status} ${text}`);
    }
    return response.status === 204 ? null : response.json();
  }
  throw new Error(`${method} ${path} → rate limited four times`);
}

/**
 * Discord takes the guild icon inline as a data URI, so the file in the blueprint is read and sent
 * with the rest of the plan. Only the two formats Discord accepts are allowed, and the size error
 * names the file rather than dumping a base64 payload into the terminal.
 */
function iconDataUri(file) {
  const mime = /\.png$/i.test(file) ? "image/png" : /\.jpe?g$/i.test(file) ? "image/jpeg" : null;
  if (!mime) throw new Error(`icon ${file}: Discord accepts .png or .jpg only`);
  const bytes = readFileSync(join(BLUEPRINT_DIR, file));
  if (bytes.byteLength > 10 * 1024 * 1024) throw new Error(`icon ${file}: over Discord's 10 MB ceiling`);
  return `data:${mime};base64,${bytes.toString("base64")}`;
}

const failures = [];

async function step(label, run) {
  try {
    const note = await run();
    console.log(`✓ ${label}${note ? ` — ${note}` : ""}`);
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    failures.push(`${label}: ${message}`);
    console.log(`✗ ${label} — ${message}`);
    return false;
  }
}

function overwritesFor(channel, roleIds) {
  const entries = [...(channel.overwrites ?? [])];
  entries.push({ role: MUTED_ROLE, deny: MUTE_DENY });
  const used = new Set();
  const result = [];
  for (const entry of entries) {
    if (used.has(entry.role)) continue;
    used.add(entry.role);
    const id = entry.role === "@everyone" ? roleIds.everyone : roleIds.roles.get(entry.role);
    if (!id) continue;
    result.push({ id, type: 0, allow: bitfield(entry.allow), deny: bitfield(entry.deny) });
  }
  return result;
}

/** Onboarding ids are snowflakes; stored ones are reused so a re-run does not reset members' answers. */
function onboardingPayload(channels, roleIds, existing) {
  let serial = 1600000000000000000n;
  const nextId = () => (serial += 1n).toString();
  const channelId = (name) => channels.find((entry) => entry.name === name)?.id;
  const storedPrompts = existing?.prompts ?? [];
  const promptId = (title) => storedPrompts.find((entry) => entry.title === title)?.id ?? nextId();
  const optionId = (promptTitle, title) =>
    (storedPrompts.find((entry) => entry.title === promptTitle)?.options ?? []).find((entry) => entry.title === title)?.id ?? nextId();

  return {
    enabled: true,
    // 0 = default onboarding for every new member, 1 = the advanced rules-screening flow.
    mode: BP.onboarding.mode === "advanced" ? 1 : 0,
    default_channel_ids: (BP.onboarding.defaultChannels ?? []).map(channelId).filter(Boolean),
    prompts: (BP.onboarding.prompts ?? []).map((prompt) => ({
      id: promptId(prompt.title),
      type: 0,
      title: prompt.title,
      single_select: prompt.singleSelect !== false,
      required: Boolean(prompt.required),
      in_onboarding: prompt.inOnboarding !== false,
      options: prompt.options.map((option) => ({
        id: optionId(prompt.title, option.title),
        title: option.title,
        description: option.description ?? null,
        role_ids: (option.roles ?? []).map((name) => roleIds.get(name)).filter(Boolean),
        channel_ids: (option.channels ?? []).map(channelId).filter(Boolean),
      })),
    })),
  };
}

/** Writes a generated secret to `.env.local` without ever echoing it to the terminal. */
function storeEnvValue(key, value) {
  const path = join(ROOT, ".env.local");
  const lines = existsSync(path) ? readFileSync(path, "utf8").split(/\r?\n/) : [];
  const kept = lines.filter((line) => !line.startsWith(`${key}=`));
  while (kept.length > 0 && kept[kept.length - 1] === "") kept.pop();
  kept.push(`${key}=${value}`);
  writeFileSync(path, `${kept.join("\n")}\n`);
}

/** Webhook tokens live in the URL, so failures report the route and the status only. */
async function webhookCall(method, id, token, suffix, body) {
  const response = await fetch(`${API}/webhooks/${id}/${token}${suffix}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`webhook ${method} → ${response.status}`);
  return response.status === 204 ? null : response.json();
}

async function main() {
  const problems = validate();
  if (problems.length > 0) {
    console.error("The blueprint is not valid:");
    for (const problem of problems) console.error(`  · ${problem}`);
    process.exit(1);
  }
  if (DRY_RUN) {
    printPlan();
    return;
  }

  loadEnv();
  if (!process.env.DISCORD_BOT_TOKEN) {
    console.error(
      "DISCORD_BOT_TOKEN is not set.\n\n" +
        "Create a bot at https://discord.com/developers/applications, copy its token, and put it in\n" +
        "`.env.local` in this project as DISCORD_BOT_TOKEN=… (that file is gitignored). Invite the bot\n" +
        "to the server with Manage Channels, Manage Roles and Send Messages, then run this again.",
    );
    process.exit(1);
  }

  const guilds = await api("GET", "/users/@me/guilds");
  const wanted = process.env.DISCORD_GUILD_ID;
  const guild =
    (wanted ? guilds.find((entry) => entry.id === wanted) : null) ??
    (BP.guild ? guilds.find((entry) => entry.name === BP.guild) : null) ??
    (guilds.length === 1 ? guilds[0] : null);
  if (!guild) {
    throw new Error(
      `The bot is not in ${BP.guild ?? "the requested server"}. Invite it first, or set DISCORD_GUILD_ID. ` +
        `It is currently in: ${guilds.map((entry) => entry.name).join(", ") || "(no servers)"}.`,
    );
  }
  const guildId = guild.id;
  const me = await api("GET", "/users/@me");
  console.log(`Building "${guild.name}" (${guildId}) as ${me.username}.`);

  const guildPatch = {};
  if (BP.icon) guildPatch.icon = iconDataUri(BP.icon);
  // 0 = every message, 1 = only mentions: a quiet default keeps the public channels readable.
  if (BP.guildSettings?.defaultMessageNotifications) {
    guildPatch.default_message_notifications =
      BP.guildSettings.defaultMessageNotifications === "onlyMentions" ? 1 : 0;
  }
  if (Object.keys(guildPatch).length) {
    await step(BP.icon ? `icon (${BP.icon})` : "guild settings", async () => {
      await api("PATCH", `/guilds/${guildId}`, guildPatch);
      return Object.keys(guildPatch).join(", ");
    });
  }

  const roles = await api("GET", `/guilds/${guildId}/roles`);
  const everyoneRole = roles.find((role) => role.id === guildId);
  if (everyoneRole && BP.everyone?.allow) {
    await step("@everyone base permissions", async () => {
      await api("PATCH", `/guilds/${guildId}/roles/${everyoneRole.id}`, { permissions: bitfield(BP.everyone.allow) });
      return `${BP.everyone.allow.length} granted`;
    });
  }

  const roleIds = new Map();
  for (const def of BP.roles ?? []) {
    await step(`role ${def.name}`, async () => {
      const existing = roles.find((role) => role.name === def.name && role.id !== guildId);
      const body = {
        name: def.name,
        color: def.color ? colour(def.color) : 0,
        hoist: Boolean(def.hoist),
        mentionable: Boolean(def.mentionable),
        permissions: bitfield(def.permissions),
      };
      const role = existing
        ? await api("PATCH", `/guilds/${guildId}/roles/${existing.id}`, body)
        : await api("POST", `/guilds/${guildId}/roles`, body);
      roleIds.set(def.name, role.id);
      return existing ? "updated" : "created";
    });
  }

  const channels = await api("GET", `/guilds/${guildId}/channels`);
  const everyoneId = guildId;
  const byName = (name, type) => channels.find((channel) => channel.name === name && channel.type === type);

  for (const category of BP.categories ?? []) {
    const order = (BP.categories ?? []).indexOf(category);
    // A renamed category is found by its previous name and patched, never duplicated.
    let parent = channels.find(
      (channel) =>
        channel.type === 4 && (channel.name === category.name || (category.previous ?? []).includes(channel.name)),
    );
    await step(`category ${category.name}`, async () => {
      if (parent) {
        // The pictogram lives in the name and the order lives in the position, so both are sent:
        // a category matched by its previous name would otherwise keep the old label.
        const saved = await api("PATCH", `/channels/${parent.id}`, { name: category.name, position: order });
        channels[channels.findIndex((entry) => entry.id === saved.id)] = saved;
        parent = saved;
        return "updated";
      }
      parent = await api("POST", `/guilds/${guildId}/channels`, { name: category.name, type: 4, position: order });
      channels.push(parent);
      return "created";
    });
    if (!parent) continue;

    for (const channel of category.channels ?? []) {
      await step(`#${channel.name}`, async () => {
        const type = TYPES[channel.type];
        // Matched before the body is built: a forum's tags are snowflakes, and sending the names alone
        // makes Discord delete the old tags and mint new ids, which un-files every post already tagged.
        const existing =
          byName(channel.name, type) ??
          channels.find((entry) => entry.type === type && (channel.previous ?? []).includes(entry.name));
        const body = {
          name: channel.name,
          type,
          parent_id: parent.id,
          permission_overwrites: overwritesFor(channel, { everyone: everyoneId, roles: roleIds }),
        };
        if (channel.type !== "voice") body.topic = channel.topic ?? "";
        if (channel.slowmode) body.rate_limit_per_user = channel.slowmode;
        if (channel.type === "forum") {
          // Discord stores `🖥️` as `🖥`: it drops the variation selector from an emoji tag name. Matching
          // on the raw name therefore missed the saved tag on every run and minted a new id (which
          // silently orphans the ids the issue workflow applies), so the comparison ignores U+FE0F.
          const key = (name) => String(name).replace(/\uFE0F/g, "");
          const savedTags = new Map((existing?.available_tags ?? []).map((tag) => [key(tag.name), tag]));
          body.available_tags = (channel.tags ?? []).map((name) => {
            const saved = savedTags.get(key(name));
            // The stored spelling goes back, not the blueprint's: renaming a tag on every run is the
            // same churn one step removed.
            return saved ? { id: saved.id, name: saved.name, moderated: saved.moderated } : { name };
          });
        }

        // A pictogram added to a channel name arrives as a rename: `existing` matched the previous
        // name, so the run patches that channel instead of creating a second one beside it.
        // A channel's type is fixed at creation; sending it back on a PATCH is rejected.
        const patch = { ...body };
        delete patch.type;
        // REQUIRE_TAG (1 << 4) is a channel flag, and channel create does not take one: it is set on
        // the saved channel, and only when it is still off, so a re-run sends no change.
        const wantsRequiredTag = channel.type === "forum" && channel.requireTag;
        delete body.flags;
        delete patch.flags;
        const saved = existing
          ? await api("PATCH", `/channels/${existing.id}`, patch)
          : await api("POST", `/guilds/${guildId}/channels`, body);
        if (wantsRequiredTag && ((saved.flags ?? 0) & 16) === 0) {
          saved.flags = (saved.flags ?? 0) | 16;
          await api("PATCH", `/channels/${saved.id}`, { flags: saved.flags });
        }
        // Keep the local list on the new name, or the lookups later in the run miss the channel.
        if (existing) channels[channels.findIndex((entry) => entry.id === saved.id)] = saved;
        else channels.push(saved);
        if (existing) return "updated";
        return "created";
      });
    }
  }

  for (const message of BP.messages ?? []) {
    await step(`post in #${message.channel}`, async () => {
      const channel = channels.find((entry) => entry.name === message.channel);
      if (!channel) throw new Error("channel not found");
      // A forum has no message feed: the guide is its own post, and a pinned post is a thread flag.
      if (channel.type === 15) {
        const name = (message.threadName ?? message.channel).slice(0, 100);
        if (message.content.length > 2000) {
          throw new Error(`a forum post is one message of at most 2000 chars, this is ${message.content.length}`);
        }
        const active = await api("GET", `/guilds/${guildId}/threads/active`);
        const posted = (active.threads ?? []).find((thread) => thread.parent_id === channel.id && thread.name === name);
        // Pinning is a thread flag, and create answers 200 without setting it, so the flag is applied
        // after the fact — on a re-run it is the only thing that changes about an existing post.
        if (posted) {
          if (message.pin && ((posted.flags ?? 0) & 2) === 0) {
            await api("PATCH", `/channels/${posted.id}`, { flags: (posted.flags ?? 0) | 2 });
            return "already posted, now pinned";
          }
          return "already posted, skipped";
        }
        const applied = (message.tags ?? [])
          .map((tagName) => (channel.available_tags ?? []).find((tag) => tag.name === tagName)?.id)
          .filter(Boolean);
        const thread = await api("POST", `/channels/${channel.id}/threads`, {
          name,
          auto_archive_duration: 10080,
          ...(applied.length ? { applied_tags: applied } : {}),
          message: { content: message.content, allowed_mentions: { parse: [] } },
          // 1 << 1 is PINNED: a forum's pinned posts are threads, not messages in a feed.
          flags: message.pin ? 2 : 0,
        });
        if (message.pin && ((thread.flags ?? 0) & 2) === 0) {
          thread.flags = (thread.flags ?? 0) | 2;
          await api("PATCH", `/channels/${thread.id}`, { flags: thread.flags });
        }
        return `post "${thread.name}"${message.pin ? ", pinned" : ""}`;
      }
      const chunks = splitMessage(message.content);
      const recent = await api("GET", `/channels/${channel.id}/messages?limit=50`);
      // Matched on the opening words, not on "a message the bot wrote": pinning leaves a system message
      // authored by the bot (type 6), and aiming an edit or a pin at that one answers 50021.
      const opening = chunks[0].slice(0, 60);
      const own = recent.find(
        (entry) => entry.author?.id === me.id && entry.type === 0 && entry.content.startsWith(opening),
      );
      // A posted message is left alone unless the blueprint asks for an edit: the pinned rules now name
      // a different channel, and a live copy that still names the retired one sends people to a lock.
      if (own) {
        const notes = [];
        if (message.update && chunks.length === 1 && own.content !== chunks[0]) {
          await api("PATCH", `/channels/${channel.id}/messages/${own.id}`, { content: chunks[0] });
          notes.push("edited in place");
        }
        if (message.pin && !own.pinned) {
          await api("PUT", `/channels/${channel.id}/pins/${own.id}`);
          notes.push("pinned");
        }
        return notes.length > 0 ? notes.join(", ") : "already posted, skipped";
      }
      const created = [];
      for (const chunk of chunks) {
        const posted = await api("POST", `/channels/${channel.id}/messages`, { content: chunk, allowed_mentions: { parse: [] } });
        created.push(posted.id);
      }
      // A pinned guide is the point of the channel; pinning needs Manage Messages, which the bot has.
      if (message.pin) {
        for (const id of created) await api("PUT", `/channels/${channel.id}/pins/${id}`);
      }
      return `${chunks.length} message(s)${message.pin ? ", pinned" : ""}`;
    });
  }

  for (const entry of BP.retired ?? []) {
    await step(`retire #${entry.channel}`, async () => {
      const channel = channels.find(
        (item) => item.name === entry.channel || (entry.previous ?? []).includes(item.name),
      );
      // A fresh server never had the channel the blueprint retires, so this is a no-op there.
      if (!channel) return "not on this server, nothing to retire";
      const notes = [];
      // Locking is an @everyone deny merged into the overwrites already there: PATCH replaces the whole
      // array, so every other entry has to travel with it.
      const live = await api("GET", `/channels/${channel.id}`);
      const overwrites = [...(live.permission_overwrites ?? [])];
      const bits = bitfield(entry.deny ?? RETIRE_DENY);
      const everyone = overwrites.find((item) => item.id === everyoneId);
      if (everyone) everyone.deny = (BigInt(everyone.deny) | BigInt(bits)).toString();
      else overwrites.push({ id: everyoneId, type: 0, allow: "0", deny: bits });
      const patch = { permission_overwrites: overwrites };
      if (entry.topic) patch.topic = entry.topic;
      await api("PATCH", `/channels/${channel.id}`, patch);
      notes.push("read-only for @everyone");

      // The legacy webhook is the old issue feed; a closed channel must not keep posting into itself.
      const hooks = await api("GET", `/channels/${channel.id}/webhooks`);
      for (const hook of hooks) await api("DELETE", `/webhooks/${hook.id}`);
      if (hooks.length > 0) notes.push(`${hooks.length} webhook(s) removed`);

      if (entry.redirect) {
        const recent = await api("GET", `/channels/${channel.id}/messages?limit=50`);
        const opening = entry.redirect.slice(0, 60);
        const posted = recent.find(
          (message) =>
            message.author?.id === me.id &&
            message.type === 0 &&
            message.content.startsWith(opening),
        );
        if (posted) {
          if (posted.content !== entry.redirect) {
            await api("PATCH", `/channels/${channel.id}/messages/${posted.id}`, { content: entry.redirect });
            notes.push("redirect updated");
          }
          if (entry.pin && !posted.pinned) {
            await api("PUT", `/channels/${channel.id}/pins/${posted.id}`);
            notes.push("pinned");
          }
        } else {
          const message = await api("POST", `/channels/${channel.id}/messages`, {
            content: entry.redirect,
            allowed_mentions: { parse: [] },
          });
          if (entry.pin) await api("PUT", `/channels/${channel.id}/pins/${message.id}`);
          notes.push(`redirect posted${entry.pin ? " and pinned" : ""}`);
        }
      }
      return notes.join(", ");
    });
  }

  if (BP.welcomeScreen) {
    await step("welcome screen", async () => {
      const cards = (BP.welcomeScreen.channels ?? [])
        .map((card) => ({ channel: channels.find((entry) => entry.name === card.channel), description: card.description }))
        .filter((card) => card.channel);
      await api("PATCH", `/guilds/${guildId}/welcome-screen`, {
        description: BP.welcomeScreen.description,
        welcome_channels: cards.map((card) => ({ channel_id: card.channel.id, description: card.description })),
      });
      return `${cards.length} channel(s)`;
    });
  }

  if (BP.onboarding) {
    await step("onboarding", async () => {
      const existing = await api("GET", `/guilds/${guildId}/onboarding`);
      // Discord models this as a whole-object replace, hence PUT (PATCH answers 405).
      const saved = await api("PUT", `/guilds/${guildId}/onboarding`, onboardingPayload(channels, roleIds, existing));
      const prompts = saved?.prompts ?? [];
      return `${prompts.length} prompt(s): ${prompts.map((prompt) => prompt.title).join(" / ")}`;
    });
  }

  for (const def of BP.emojis ?? []) {
    await step(`emoji :${def.name}:`, async () => {
      const existing = await api("GET", `/guilds/${guildId}/emojis`);
      if (existing.some((emoji) => emoji.name === def.name)) return "exists";
      await api("POST", `/guilds/${guildId}/emojis`, { name: def.name, image: iconDataUri(def.file) });
      return "uploaded";
    });
  }

  for (const rule of BP.autoMod ?? []) {
    await step(`auto-mod "${rule.name}"`, async () => {
      const rules = await api("GET", `/guilds/${guildId}/auto-moderation/rules`);
      if (rules.some((entry) => entry.name === rule.name)) return "exists";
      const alert = rule.action?.alert ? channels.find((entry) => entry.name === rule.action.alert) : null;
      // A rule either blocks the message (the default) or only times its author out, which leaves the
      // message in place for the honeypot sweep to act on.
      const actions = [
        rule.timeoutSeconds
          ? { type: 3, metadata: { duration_seconds: rule.timeoutSeconds } }
          : { type: 1, metadata: {} },
        ...(alert ? [{ type: 2, metadata: { channel_id: alert.id } }] : []),
      ];
      // `exemptChannelsExcept` scopes a rule to one channel by exempting every other one: AutoMod has
      // no include list, only exemptions.
      const only = rule.exemptChannelsExcept
        ? channels.find((entry) => entry.name === rule.exemptChannelsExcept)?.id
        : null;
      const exemptChannels = only
        ? channels.filter((entry) => entry.type !== 4 && entry.id !== only).map((entry) => entry.id)
        : (rule.exemptChannels ?? [])
            .map((name) => channels.find((entry) => entry.name === name)?.id)
            .filter(Boolean);
      await api("POST", `/guilds/${guildId}/auto-moderation/rules`, {
        name: rule.name,
        event_type: 1,
        trigger_type: 1,
        trigger_metadata: { keyword_filter: [], regex_patterns: rule.regex ?? [], allow_list: [] },
        actions,
        enabled: true,
        exempt_roles: (rule.exemptRoles ?? []).map((name) => roleIds.get(name)).filter(Boolean),
        exempt_channels: exemptChannels,
      });
      return "created";
    });
  }

  if (BP.event) {
    await step(`event "${BP.event.name}"`, async () => {
      const events = await api("GET", `/guilds/${guildId}/scheduled-events`);
      const upcoming = events.some(
        (entry) => entry.name === BP.event.name && new Date(entry.scheduled_start_time).getTime() > Date.now(),
      );
      if (upcoming) return "already scheduled";
      const start = nextOccurrence(BP.event);
      await api("POST", `/guilds/${guildId}/scheduled-events`, {
        name: BP.event.name,
        description: BP.event.description ?? "",
        privacy_level: 2,
        scheduled_start_time: start.toISOString(),
        scheduled_end_time: new Date(start.getTime() + (BP.event.hours ?? 2) * 3600_000).toISOString(),
        entity_type: 3,
        entity_metadata: { location: BP.event.location },
      });
      return `scheduled ${start.toISOString().slice(0, 16).replace("T", " ")}Z`;
    });
  }

  for (const def of BP.webhooks ?? []) {
    await step(`webhook "${def.name}" in #${def.channel}`, async () => {
      const channel = channels.find((entry) => entry.name === def.channel);
      if (!channel) throw new Error("channel not found");
      const hooks = await api("GET", `/channels/${channel.id}/webhooks`);
      // A webhook made by another app has no visible token; only ours can be read back and used.
      const usable = hooks.find((hook) => hook.name === def.name && hook.token);
      const hook = usable ?? (await api("POST", `/channels/${channel.id}/webhooks`, { name: def.name }));
      const url = `https://discord.com/api/webhooks/${hook.id}/${hook.token}`;
      // Each webhook gets its own env key so the repo can hold a separate secret per channel.
      const envKey = def.env ?? "DISCORD_GITHUB_WEBHOOK_URL";
      storeEnvValue(envKey, url);
      // Prove the URL can post, then remove the probe so the channel stays clean. A forum webhook
      // only posts by starting a thread, so the probe is a thread and the cleanup deletes that.
      const forForum = channel.type === 15;
      const probe = await webhookCall("POST", hook.id, hook.token, "?wait=true", {
        content: "Koppeling getest.",
        ...(forForum
          ? {
              thread_name: "connectivity probe",
              ...(channel.available_tags?.[0] ? { applied_tags: [channel.available_tags[0].id] } : {}),
            }
          : {}),
      });
      if (probe?.id) {
        if (forForum && probe.channel_id) await api("DELETE", `/channels/${probe.channel_id}`);
        else await webhookCall("DELETE", hook.id, hook.token, `/messages/${probe.id}`);
      }
      return `url in .env.local als ${envKey}, testbericht geplaatst en verwijderd`;
    });
  }

  if (BP.memberVerification) {
    await step("rules screening", async () => {
      // PATCH, not PUT: the documented PUT answers 405, the same surprise onboarding had.
      const saved = await api("PATCH", `/guilds/${guildId}/member-verification`, {
        enabled: BP.memberVerification.enabled !== false,
        description: BP.memberVerification.description,
      });
      return `gate on, version ${String(saved.version).slice(0, 10)}`;
    });
  }

  if (BP.invite) {
    await step("invite", async () => {
      const channel = channels.find((entry) => entry.name === BP.invite.channel);
      if (!channel) throw new Error("channel not found");
      const existing = await api("GET", `/channels/${channel.id}/invites`);
      const invite =
        existing[0] ??
        (await api("POST", `/channels/${channel.id}/invites`, {
          max_age: BP.invite.max_age ?? 0,
          max_uses: BP.invite.max_uses ?? 0,
          unique: true,
        }));
      return `https://discord.gg/${invite.code}`;
    });
  }

  if (failures.length > 0) {
    console.log(`\n${failures.length} step(s) failed:`);
    for (const failure of failures) console.log(`  · ${failure}`);
    if (failures.some((failure) => /^#announcements/.test(failure) || /Missing Access/.test(failure))) {
      console.log("\nAnnouncement channels and the welcome screen need Community enabled first:");
      console.log("Server Settings → Enable Community, then run this again — every other step is idempotent.");
    }
    process.exitCode = 1;
    return;
  }
  console.log("\nDone. Every part of the blueprint is on the server.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
