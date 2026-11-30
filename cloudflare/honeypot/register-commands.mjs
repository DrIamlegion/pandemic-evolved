#!/usr/bin/env node
/**
 * Registers `/seed` and `/bug` with Discord once.
 *
 *   node register-commands.mjs            # guild commands, visible in the guild within seconds
 *   node register-commands.mjs --global   # global commands, up to an hour to show up everywhere
 *
 * The token comes from the environment or `.env.local` in the repository root and is never printed.
 * The guild id comes from `wrangler.jsonc`, so the two files cannot disagree about which server this
 * is. The PUT is a bulk overwrite: running it twice is safe and leaves exactly these two commands.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { COMMANDS } from "./src/commands.mjs";

const API = "https://discord.com/api/v10";
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../..");
const GLOBAL = process.argv.includes("--global");

function envValue(file, key) {
  if (!existsSync(file)) return null;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match || match[1] !== key) continue;
    return match[2].trim().replace(/^(['"])(.*)\1$/, "$2");
  }
  return null;
}

const token = process.env.DISCORD_BOT_TOKEN ?? envValue(join(ROOT, ".env.local"), "DISCORD_BOT_TOKEN");
if (!token) throw new Error("DISCORD_BOT_TOKEN is not set in the environment or .env.local");

// wrangler.jsonc is JSON with comments and trailing commas; the two hunks make it JSON.parse-able.
const config = JSON.parse(
  readFileSync(join(HERE, "wrangler.jsonc"), "utf8")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/,(\s*[}\]])/g, "$1"),
);
const guildId = process.env.DISCORD_GUILD_ID ?? config.vars.HONEYPOT_GUILD_ID;
if (!GLOBAL && !guildId) throw new Error("no guild id: set HONEYPOT_GUILD_ID in wrangler.jsonc");

async function api(method, path, body) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bot ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "pandemic-evolved-command-registrar (1.0)",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path} → ${response.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const me = await api("GET", "/users/@me");
const scope = GLOBAL ? "global" : `guild ${guildId}`;
const path = GLOBAL ? `/applications/${me.id}/commands` : `/applications/${me.id}/guilds/${guildId}/commands`;
const registered = await api("PUT", path, COMMANDS);

console.log(`registered ${registered.length} command(s) for ${me.username} (${scope}):`);
for (const command of registered) console.log(`  /${command.name} — ${command.description} (${command.id})`);
