# The honeypot Worker

Three jobs in one Worker, on Workers Free with no card and no storage:

| When | What |
| --- | --- |
| every minute (`* * * * *`) | the honeypot sweep: release stuck soft bans, delete what is in `#🚨-honeypot`, soft-ban the authors, keep the pinned counter |
| 00:00 UTC (`0 0 * * *`) | the daily seed in `#📅-daily-seed` |
| on demand (`POST /`) | Discord's interactions endpoint: `/seed` and `/bug` |

The sweep is the same pass `node scripts/discord-honeypot.mjs --once` makes, minus the filesystem. The
pinned warning message is the only state it keeps, so an invocation cannot lose the count to a cold
start and a missed minute costs nothing. The daily seed keeps no state either: it is a function of the
UTC date, and the channel itself is the double-post guard.

Nothing else in the repository changed for it: the Node script, the GitHub workflow and the container
still work exactly as before.

## Deploy

```bash
cd cloudflare/honeypot
npx wrangler@4 login                          # opens the browser once
npx wrangler@4 secret put DISCORD_BOT_TOKEN   # paste the same bot token, never in this repo
npx wrangler@4 deploy
node register-commands.mjs                    # once: registers /seed and /bug in the guild
```

`wrangler.jsonc` carries the guild id, the three channel ids, the forum's `Bug` tag id, the
application's public key and both crons, so a deploy is all it takes. Cloudflare accepts a new cron
within a few minutes; check with `npx wrangler@4 deployments` or the Triggers tab, and watch the first
invocations in `npx wrangler@4 tail`.

## Slash commands

`node register-commands.mjs` PUTs the two declarations in `src/commands.mjs` as **guild** commands, so
they appear in the server within seconds; `--global` registers them everywhere instead, which Discord
can take an hour to roll out. The PUT is a bulk overwrite: running it twice leaves exactly these two.

Discord only talks to an HTTPS endpoint whose signature it can verify, so copy the Worker's URL into
**Developer Portal → General Information → Interactions Endpoint URL**:

```
https://pandemic-evolved-honeypot.pandemic-evolved.workers.dev/
```

Saving that field makes Discord send a signed `PING`; the Worker answers with `{"type":1}` and the
portal reports that the endpoint was validated. Every request is verified with Ed25519
(`X-Signature-Ed25519` over `<timestamp><body>`, checked against `DISCORD_PUBLIC_KEY`), so the public
URL cannot be driven by anyone else.

- `/seed seed:12345 pathogen:virus difficulty:brutal origin:brazil day:184` answers with the canonical
  replay link — the shape `src/game/fixture.ts` parses — in a card. Every option but `seed` is
  optional; `origin` autocompletes the 34 regions, since a choice list stops at 25.
- `/bug` opens a form (seed, day, difficulty, what happened) and turns the answer into a thread in
  `#🧬-seeds-and-runs` tagged **Bug**, with the replay link pre-filled.

Both answers are ephemeral: the commands help one person and do not post in the channel.

## The pinned counter

The warning message carries the count twice, as a plain line in `content` and as a bold line in the
embed. Both must agree, because three programs read and write that message. A sweep that finds them
disagreeing rewrites it with the higher of the two, and every write sets both from one number, so the
pin cannot drift into "plain 3, embed 0" again.

Every ban, unban and delete carries `X-Audit-Log-Reason: honeypot soft ban`. A soft ban is a ban
followed by an unban, and if the unban call fails the member stays banned; the next sweep reads the
newest ban/unban entry per member from the audit log and releases a ban that is still ours. A ban a
moderator placed has a different reason and is never touched.

## Try it without touching the channel

```bash
cd cloudflare/honeypot
npx wrangler@4 dev --var DRY_RUN:1 --test-scheduled
curl "http://127.0.0.1:8787/__scheduled?cron=*+*+*+*+*"   # the sweep, logged only
curl "http://127.0.0.1:8787/__scheduled?cron=0+0+*+*+*"   # the daily seed, logged only
```

`DRY_RUN` makes every ban, delete, edit and post a log line instead. Set it as a var in
`wrangler.jsonc` and redeploy to keep a deployed Worker in that mode.

## What the free plan allows

One invocation a minute is 1,440 runs a day and the daily seed is one more, well inside the 100,000
requests a day; each run is capped at 44 subrequests so a busy trap cannot spend more than the plan's
50, and it stops starting new offenders after 20 seconds so a run always ends inside its own minute. If
either limit is hit, the rest of the offenders wait for the next minute — the gateway bot and the
action would have caught them anyway. Each run adds its bans to the highest count the pin holds at
write time, so an edit made while it was working is not overwritten by a stale total.

## When to turn the other sweepers off

Running this, the gateway bot and the five-minute action at once is safe, because each reads the pin
before it writes and a banned member's messages are already gone. It is also unnecessary: with the
Worker deployed, `gh workflow disable discord-honeypot.yml` saves the extra runs, and the container
can stay off unless you want the instant gateway response.
