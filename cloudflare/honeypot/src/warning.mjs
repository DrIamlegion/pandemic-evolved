/**
 * The pinned warning message: the same text the Node script posts, so the three sweepers can read and
 * edit each other's message. `warningPayload()` here is byte-identical to `warningPayload()` in
 * `scripts/discord-honeypot.mjs`; change both or the regex stops matching.
 */

export const COUNTER_PATTERN = /Soft bans triggered:\**\s*(\d+)/;

export function warningPayload(count) {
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

/** The counter as the pin carries it twice: the plain line in `content` and the bold one in the embed. */
export function countersIn(message) {
  const content = COUNTER_PATTERN.exec(message?.content ?? "");
  let embed = null;
  for (const entry of message?.embeds ?? []) {
    const match = COUNTER_PATTERN.exec(entry.description ?? "");
    if (match) {
      embed = match;
      break;
    }
  }
  return {
    plain: content ? Number(content[1]) : null,
    embed: embed ? Number(embed[1]) : null,
  };
}
