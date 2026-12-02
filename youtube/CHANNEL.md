# Pandemic: Evolved — YouTube channel kit

Everything here is rendered from the same mark as the favicon, the Discord guild icon and the bot
avatar (`public/favicon.svg`), in the project's frozen palette (`--bg #101317`, `--dna #e08244`,
`#d94848` for the containment rule).

| File | Size | Where it goes | Limit |
|---|---|---|---|
| `banner.png` | 2560×1440 | Channel → Customisation → Branding → Banner | 6 MB (this is 2.3 MB) |
| `avatar.png` | 800×800 | Branding → Picture | 4 MB (this is 229 KB) |
| `watermark.png` | 150×150, transparent | Branding → Video watermark | 1 MB (this is 11 KB) |
| `trailer-thumbnail.png` | 1280×720 | Thumbnail of the trailer video | 2 MB (this is 653 KB) |
| `banner-tv-safe.png` | 1546×423 | **Review only** — the area a TV actually shows. Do not upload. | — |

The banner keeps every word inside YouTube's 1546×423 safe area, so `banner-tv-safe.png` is exactly
what a television crops to. Nothing important lives outside it.

## Channel identity

**Name** (recommended): `Pandemic Evolved`
**Handle**: `@pandemicevolved` — if taken, `@pandemicevolvedgame`, then `@driamlegion`
**Category**: Gaming · **Language**: English · **Country**: your own (the game is English-only)
**Tagline** (channel description one-liner): *Two chairs, one outbreak — a free browser strategy sim.*

### About (paste as the channel description)

```
Pandemic: Evolved is a free browser outbreak simulation: no download, no account, no install.

Play the strain: evolve a pathogen across 34 regions, grow traits in the lab one dish at a time, and
outrun a cure programme that actually responds. Or take the other chair and play the world: fund the
labs, roll out doses, close borders, and beat the outbreak back. The other side is simulated, not
scripted — a strain win and a cure win are two different games on the same seed.

Every run is a seed, so a link replays it exactly. Race a friend, report a bug, or play today's
daily seed like everyone else.

▶ Play free: https://driamlegion.itch.io/pandemic-evolved
▶ Mirror: https://driamlegion.github.io/pandemic-evolved/
💬 Discord: https://discord.gg/u98XR5qXaf
🐛 Source & bugs: https://github.com/DrIamlegion/pandemic-evolved

No downloads. No sign-up. Nothing leaves the tab while you play.
```

### Links (Channel → Customisation → Links)

1. Play free — `https://driamlegion.itch.io/pandemic-evolved`
2. Play in browser — `https://driamlegion.github.io/pandemic-evolved/`
3. Discord — `https://discord.gg/u98XR5qXaf`
4. Source — `https://github.com/DrIamlegion/pandemic-evolved`

## In the Discord server

The server carries this channel as `#📺-youtube` (announcement type, so other servers can follow it),
pinned with the trailer link and linked from the welcome screen. `discord/server.json` is the blueprint
for that channel; `npm run discord:setup` applies it.

## Trailer upload (`docs/trailer.mp4`)

**Title**

```
Pandemic: Evolved — 25 second trailer (free browser outbreak sim)
```

**Description**

```
Two chairs. One outbreak. Pandemic: Evolved runs entirely in your browser tab — no download, no account.

▶ Play free: https://driamlegion.itch.io/pandemic-evolved
▶ Mirror: https://driamlegion.github.io/pandemic-evolved/
💬 Discord: https://discord.gg/u98XR5qXaf

Play the strain: evolve the pathogen, spread across 34 regions, outrun the cure.
Play the world: fund the labs, roll out doses, close borders.
Every run is a seed — the same link replays the same outbreak.

0:00 Title
0:03 Outbreak at 3× speed
0:08 Mutation matrix
0:13 Cure response
0:18 Daily seed
0:21 End card

Recorded in the game itself at 1920×1080.
```

**Tags** (comma separated, under 500 characters)

```
pandemic evolved, browser game, free game, plague inc, outbreak sim, strategy game, indie game,
web game, html5 game, no download, pandemic game, virus game, evolution game, daily seed
```

**Other settings**: Category *Gaming* · Audience **not made for kids** · Visibility: **Unlisted**
first, then Public once it plays correctly · Thumbnail: `trailer-thumbnail.png` · Language: English.

Then, in the channel's Customisation tab:

- **Channel trailer for people who haven't subscribed**: this video.
- **Featured video for returning subscribers**: this video (until a longer one exists).
- **Video watermark**: `watermark.png`, display *entire video*.

## What only you can do (needs your Google account)

1. Sign in at youtube.com → **Create a channel** (name + handle above).
2. Verify by phone to unlock custom thumbnails and uploads over 15 minutes.
3. Upload `avatar.png`, `banner.png`, `watermark.png`; paste the About text and the four links.
4. Upload `docs/trailer.mp4` with the title, description, tags and thumbnail above.
5. Set it as channel trailer + featured video; publish.
6. YouTube also gives a Shorts feed for free: the trailer's 8–21 s block (mutation matrix → daily
   seed) cropped to 9:16 would work as a first Short, if you want one.

## Next uploads worth making (not built yet)

- **60-second how to play** — one run from start screen to first mutation, real time, captioned.
- **Two chairs, one seed** — the same seed played as pathogen and as the world, split screen at the end.
- **Daily seed, day by day** — a short per day with the seed number in the title; the in-game daily
  seed and the Discord `#📅-daily-seed` post already agree on it.
