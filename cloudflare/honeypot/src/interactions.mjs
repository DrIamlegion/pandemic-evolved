/**
 * The HTTP interactions endpoint: Ed25519 first, then `/seed`, `/bug` and the bug form's submit.
 *
 * Discord signs every request with the application's private key; the matching public key is
 * `DISCORD_PUBLIC_KEY` in `wrangler.jsonc`. Nothing here trusts a body that has not been verified,
 * because the endpoint is a public URL. Every answer is ephemeral: the commands are a helper for one
 * person, not a reason to post in the channel.
 */

import { client } from "./discord.mjs";
import {
  DIFFICULTY_BY_ID,
  PATHOGEN_BY_ID,
  REGIONS,
  REGION_BY_ID,
  buildReplayUrl,
  checkRun,
} from "./replay.mjs";

const PING = 1;
const COMMAND = 2;
const AUTOCOMPLETE = 4;
const MODAL_SUBMIT = 5;
const EPHEMERAL = 64;

export const BUG_MODAL = "bug-modal";

const hexToBytes = (hex) => Uint8Array.from(String(hex).match(/.{1,2}/g) ?? [], (pair) => parseInt(pair, 16));

const ephemeral = (content) => ({ type: 4, data: { flags: EPHEMERAL, content } });

/**
 * Verify `X-Signature-Ed25519` over `<timestamp><body>` with the app's public key. Workerd's WebCrypto
 * has had Ed25519 since 2023, so this needs no dependency. The timestamp window is Discord's
 * recommendation: it stops a captured request from being replayed a day later.
 */
export async function verifyRequest(request, body, publicKeyHex) {
  if (!publicKeyHex) return false;
  const signature = request.headers.get("x-signature-ed25519");
  const timestamp = request.headers.get("x-signature-timestamp");
  if (!signature || !timestamp) return false;
  const seconds = Number(timestamp);
  if (!Number.isFinite(seconds) || Math.abs(Date.now() / 1000 - seconds) > 300) return false;
  const key = await crypto.subtle.importKey("raw", hexToBytes(publicKeyHex), { name: "Ed25519" }, false, ["verify"]);
  return crypto.subtle.verify(
    "Ed25519",
    key,
    hexToBytes(signature),
    new TextEncoder().encode(`${timestamp}${body}`),
  );
}

/** `/seed`'s `origin` is autocompleted, so the table never has to fit Discord's 25-choice cap. */
function autocomplete(interaction) {
  const focused = (interaction.data?.options ?? []).find((option) => option.focused);
  const query = String(focused?.value ?? "").trim().toLowerCase();
  const choices = REGIONS.filter(
    (region) => !query || region.id.includes(query) || region.name.toLowerCase().includes(query),
  )
    .slice(0, 25)
    .map((region) => ({ name: `${region.name} (${region.id})`, value: region.id }));
  return { type: 8, data: { choices } };
}

function seedCommand(interaction) {
  const options = interaction.data?.options ?? [];
  const value = (name) => options.find((option) => option.name === name)?.value;
  const seed = Number(value("seed"));
  const pathogen = value("pathogen") ?? "bacteria";
  const difficulty = value("difficulty") ?? "normal";
  const origin = value("origin") ?? "usa";
  const day = value("day");
  const problem = checkRun({ seed, origin, pathogen, difficulty, day });
  if (problem) return ephemeral(problem);

  const url = buildReplayUrl({ seed, origin, pathogen, difficulty, day });
  const strain = PATHOGEN_BY_ID.get(pathogen);
  const level = DIFFICULTY_BY_ID.get(difficulty);
  const fields = [
    { name: "Pathogen", value: `${strain.emoji} ${strain.name}`, inline: true },
    { name: "Difficulty", value: `${level.emoji} ${level.name}`, inline: true },
    { name: "Patient zero", value: REGION_BY_ID.get(origin).name, inline: true },
  ];
  if (day !== undefined && day !== null) fields.push({ name: "Day", value: `Day ${day}`, inline: true });

  return {
    type: 4,
    data: {
      flags: EPHEMERAL,
      // `<>` keeps Discord from expanding the game URL into a link preview under the embed.
      content: `<${url}>`,
      embeds: [
        {
          color: 0xe08244,
          title: `Seed #${seed} — ${strain.name} · ${level.name}`,
          description: "The link rebuilds this run paused. Hand it to anyone who wants the same outbreak.",
          url,
          fields,
          footer: { text: `Pandemic: Evolved · seed ${seed}` },
        },
      ],
    },
  };
}

const textInput = (custom_id, label, placeholder, style = 1, max_length = 100) => ({
  type: 4,
  custom_id,
  label,
  style,
  placeholder,
  required: true,
  max_length,
});

function bugModal() {
  return {
    type: 9,
    data: {
      custom_id: BUG_MODAL,
      title: "Report a bug",
      components: [
        { type: 1, components: [textInput("seed", "Seed", "12345")] },
        { type: 1, components: [textInput("day", "Day", "184")] },
        { type: 1, components: [textInput("difficulty", "Difficulty", "casual / normal / brutal")] },
        {
          type: 1,
          components: [
            textInput("description", "What happened?", "What you expected, then what happened.", 2, 1000),
          ],
        },
      ],
    },
  };
}

async function submitBug(interaction, env) {
  const forumId = env.SEEDS_FORUM_CHANNEL_ID;
  const tagId = env.SEEDS_BUG_TAG_ID;
  if (!forumId || !tagId) {
    return ephemeral("The bug forum is not configured: SEEDS_FORUM_CHANNEL_ID and SEEDS_BUG_TAG_ID are missing.");
  }

  const values = {};
  for (const row of interaction.data?.components ?? []) {
    for (const component of row.components ?? []) values[component.custom_id] = String(component.value ?? "").trim();
  }
  const seed = Number(values.seed);
  const day = Number(values.day === "" || values.day === undefined ? 0 : values.day);
  // An unknown difficulty is not worth refusing a report over; the link just plays normal.
  const difficulty = DIFFICULTY_BY_ID.has(values.difficulty) ? values.difficulty : "normal";
  const description = values.description;
  if (!description) return ephemeral("A bug report needs a description.");
  const problem = checkRun({ seed, origin: "usa", pathogen: "bacteria", difficulty, day });
  if (problem) return ephemeral(problem.replace("`seed`", "Seed").replace("`day`", "Day"));

  const url = buildReplayUrl({ seed, day, difficulty });
  const who = interaction.member?.user?.username ?? interaction.user?.username ?? "someone";
  try {
    const { call } = client(env);
    const thread = await call("POST", `/channels/${forumId}/threads`, {
      name: `Bug · seed ${seed} · day ${day}`,
      auto_archive_duration: 10_080,
      applied_tags: [tagId],
      message: {
        content: `**${who}** reported a bug · replay: <${url}>`,
        embeds: [
          {
            color: 0xdc4c4c,
            title: `Bug report — seed ${seed}, day ${day}`,
            description,
            fields: [
              { name: "Difficulty", value: DIFFICULTY_BY_ID.get(difficulty).name, inline: true },
              { name: "Replay", value: `[Open the run](${url})` },
            ],
            footer: {
              text: "Played another pathogen or patient zero? Paste the full ?seed=… link below.",
            },
          },
        ],
        allowed_mentions: { parse: [] },
      },
    });
    return ephemeral(`Thread opened: <#${thread.id}>`);
  } catch (error) {
    return ephemeral(`The thread could not be opened: ${error.message}`);
  }
}

export async function handleInteraction(interaction, env) {
  if (interaction.type === PING) return { type: 1 };
  if (interaction.type === AUTOCOMPLETE) return autocomplete(interaction);
  if (interaction.type === COMMAND) {
    if (interaction.data?.name === "seed") return seedCommand(interaction);
    if (interaction.data?.name === "bug") return bugModal();
    return ephemeral("Unknown command.");
  }
  if (interaction.type === MODAL_SUBMIT) {
    if (interaction.data?.custom_id === BUG_MODAL) return submitBug(interaction, env);
    return ephemeral("Unknown form.");
  }
  return ephemeral("Unsupported interaction.");
}
