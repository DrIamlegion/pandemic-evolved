# Honeypot sweep as a Cloudflare Worker

The same sweep `node scripts/discord-honeypot.mjs --once` performs, on a Cloudflare cron every
minute: read the counter from the warning message pinned in `#🚨-honeypot`, delete what is still
there, soft-ban the authors, edit the pin. Workers Free needs no card and allows one-minute crons,
which is why this exists next to (not instead of) the gateway bot and the five-minute GitHub Action.

Nothing in the repository changed for it: the Node script, the GitHub workflow and the container
still work exactly as before.

## Deploy

```bash
cd cloudflare/honeypot
npx wrangler@4 login                          # opens the browser once
npx wrangler@4 secret put DISCORD_BOT_TOKEN   # paste the same bot token, never in this repo
npx wrangler@4 deploy
```

`wrangler.jsonc` already carries the guild id, the channel id and `* * * * *` as the schedule, so a
deploy is all it takes. Cloudflare accepts a new cron within a few minutes; check with
`npx wrangler@4 deployments` or the Triggers tab, and watch the first invocations in
`npx wrangler@4 tail`.

## Try it without touching the channel

```bash
cd cloudflare/honeypot
npx wrangler@4 dev --var DRY_RUN:1 --test-scheduled
curl "http://127.0.0.1:8787/__scheduled?cron=*+*+*+*+*"
```

`DRY_RUN` makes every ban, delete and edit a log line instead. Set it as a var in `wrangler.jsonc`
and redeploy to keep a deployed Worker in that mode.

## What the free plan allows

One invocation a minute is 1,440 runs a day, well inside the 100,000 requests a day; each run is
capped at 44 subrequests so a busy trap cannot spend more than the plan's 50, and it stops starting
new offenders after 20 seconds so a run always ends inside its own minute. If either limit is hit,
the rest of the offenders wait for the next minute — the gateway bot and the action would have caught
them anyway. The counter has no storage here: the pinned message is the state, so a cold start, a
skipped minute or a rollback cannot lose it. Each run adds its bans to a fresh read of the pin at
write time, so an edit made while it was working is not overwritten by a stale total.

## When to turn the other sweepers off

Running this, the gateway bot and the five-minute action at once is safe, because each reads the pin
before it writes and a banned member's messages are already gone. It is also unnecessary: with the
Worker deployed, `gh workflow disable discord-honeypot.yml` saves the extra runs, and the container
can stay off unless you want the instant gateway response.
