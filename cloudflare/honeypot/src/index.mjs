/**
 * The honeypot Worker: one cron invocation a minute, a second at 00:00 UTC, and an HTTP endpoint for
 * Discord's interactions. No server, no card, no storage.
 *
 * The pinned warning message is the only state the sweep keeps. The daily seed keeps none at all: it
 * is a function of the UTC date, and the channel itself is the double-post guard.
 *
 * Keep these modules dependency-free and avoid Node-only APIs: they run in workerd. This file also
 * exports nothing but the default handler: workerd reads every named export as a handler or a class
 * binding and refuses to start when it finds a constant (`Incorrect type for map entry …`), so the
 * harness imports the modules themselves.
 */

import { DAILY_CRON, dailySeed } from "./daily.mjs";
import { handleInteraction, verifyRequest } from "./interactions.mjs";
import { sweep } from "./sweep.mjs";

export default {
  async scheduled(controller, env) {
    const started = new Date().toISOString();
    const cron = controller?.cron ?? "";
    try {
      if (cron === DAILY_CRON) await dailySeed(env);
      else await sweep(env);
    } catch (error) {
      // A failed tick is only a failed tick: the next one is a minute away, and the gateway bot and
      // the GitHub Action can still reach the same channel.
      console.error(`${started} cron ${cron || "(manual)"} failed: ${error?.stack ?? error}`);
      throw error;
    }
  },

  async fetch(request, env) {
    // Nothing here needs an inbound request, so a plain GET explains itself instead of 404ing.
    if (request.method !== "POST") {
      return new Response(
        "pandemic-evolved honeypot: a sweep a minute, a daily seed at 00:00 UTC, /seed and /bug\n",
      );
    }
    const body = await request.text();
    let verified = false;
    try {
      verified = await verifyRequest(request, body, env.DISCORD_PUBLIC_KEY);
    } catch (error) {
      console.error(`signature check failed: ${error?.message ?? error}`);
    }
    if (!verified) return new Response("invalid request signature\n", { status: 401 });

    let interaction;
    try {
      interaction = JSON.parse(body);
    } catch {
      return new Response("bad request\n", { status: 400 });
    }
    try {
      const response = await handleInteraction(interaction, env);
      return new Response(JSON.stringify(response), { headers: { "content-type": "application/json" } });
    } catch (error) {
      console.error(`interaction ${interaction?.type} failed: ${error?.stack ?? error}`);
      return new Response(
        JSON.stringify({
          type: 4,
          data: { flags: 64, content: "Something went wrong on my side; try again in a minute." },
        }),
        { headers: { "content-type": "application/json" } },
      );
    }
  },
};
