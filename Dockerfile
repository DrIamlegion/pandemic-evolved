# The honeypot, and nothing else: one Node process, no build step, no dependencies, no port.
# Node 22 rather than 20 because the bot uses the global WebSocket, which Node 20 only exposes behind
# --experimental-websocket; the simulation and the game are not part of this image.
FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app

# Only the two files the bot reads. The blueprint is here for the guild name and the channel name that
# the environment variables override on a host.
COPY --chown=node:node discord/server.json ./discord/server.json
COPY --chown=node:node scripts/discord-honeypot.mjs ./scripts/discord-honeypot.mjs

# The state file lives beside the blueprint and is disposable: on start the bot recovers the counter
# from the pinned message, so a fresh container never resets it to zero.
USER node

CMD ["node", "scripts/discord-honeypot.mjs"]
