<h1 align="center">Pandemic: Evolved <sub>v1.6.0</sub></h1>

<p align="center"><strong>Evolve a pathogen, outrun the cure — the whole outbreak runs in your browser tab.</strong></p>

<p align="center">
  <a href="https://driamlegion.github.io/pandemic-evolved/"><img alt="▶ Play Live in Browser" src="https://img.shields.io/badge/%E2%96%B6_Play_Live-in_Browser-e08244?style=for-the-badge&labelColor=101317"></a>
  <a href="https://github.com/DrIamlegion/pandemic-evolved/releases/latest"><img alt="📱 Download the Android APK" src="https://img.shields.io/badge/%F0%9F%93%B1_Android-APK-4b96e6?style=for-the-badge&labelColor=101317"></a>
  <a href="https://driamlegion.github.io/pandemic-evolved/"><img alt="⚡ Install as a full-screen PWA" src="https://img.shields.io/badge/%E2%9A%A1_Install-PWA_App-3b82f6?style=for-the-badge&labelColor=101317"></a>
  <a href="https://discord.gg/u98XR5qXaf"><img alt="💬 Join the Discord" src="https://img.shields.io/badge/%F0%9F%92%AC_Join_the-Discord-5865F2?style=for-the-badge&labelColor=101317"></a>
  <a href="https://github.com/DrIamlegion/pandemic-evolved/issues/new/choose"><img alt="🐛 Report a Bug" src="https://img.shields.io/badge/%F0%9F%90%9B_Report-a_Bug-1e242c?style=for-the-badge&labelColor=101317"></a>
</p>

<p align="center">
  <a href="https://driamlegion.github.io/pandemic-evolved/"><img src="docs/hero.webp" alt="An outbreak on the world map, infections lit across four continents while the cure program reads 75%" width="900"></a>
</p>

<p align="center"><sub>A brutal virus run, live: day 161 to 175, 2.8 → 4.6 billion infected, and the cure program climbing from 75% to 88% underneath it.</sub></p>

> **Mobile Touch HUD & Full-Screen PWA are in Public Beta.** As of v1.4 the phone shell — bottom sheet, thumb-sized controls, installable full-screen app — is playable but still moving. Portrait phones get a dismissible line recommending landscape, where the plate is widest; portrait itself plays the same run. Touch viewports show a `MOBILE BETA` badge next to the version on the start screen; anything that misfits is worth a [bug report](https://github.com/DrIamlegion/pandemic-evolved/issues/new/choose).
>
> **Play it:** [GitHub Pages](https://driamlegion.github.io/pandemic-evolved/) · [itch.io](https://driamlegion.itch.io/pandemic-evolved) — the itch build is the same `dist/` packaged for an HTML5 embed.
>
> **On a phone:** install it as a [PWA](https://driamlegion.github.io/pandemic-evolved/) from the browser's *Add to Home Screen* — full-screen, offline after the first load — or [download the Android APK](https://github.com/DrIamlegion/pandemic-evolved/releases/latest). The APK is a Capacitor wrapper around the same `dist/`, rebuilt and signed on every `v*` tag.

## What's new in v1.4

- **Awards wait for you.** A DNA bubble holds the map for two days (three on a touch screen), the
  clock stops while the lab, the strain dossier, the field manual or the report card is open, and an
  award nobody taps is still banked when its window runs out.
- **Helix badges.** Every award carries the strain's two-strand helix and its `+N` in one pill, on a
  44×44 touch target.
- **A wider incubation matrix.** The lab grows one dish and can buy two more (+16, then +34 DNA) to
  run three cultures at once; the workbench header reads `INCUBATION SLOTS X / Y`.
- **A first-run field briefing.** Four steps — inspect a region, harvest an award, open the lab,
  counter the cure — shown once per browser, replayable from `TUTORIAL` in the instrument bar.
- **Phones.** Portrait gets a dismissible "rotate for the widest map" line, and the rotate line, dish
  chips, briefing buttons and award targets all keep the 44 px floor.

[v1.4.0 release notes](https://github.com/DrIamlegion/pandemic-evolved/releases/tag/v1.4.0)

## What's new in v1.5

- **A SitRep line in the instrument bar.** One sentence, both chairs: the worst region on the map and
  the next order worth giving — bank the awards before detection, fund the labs before vaccinating,
  close a border the alert has already priced.
- **Before → after on every card.** Funding the labs reads `RESEARCH CAPACITY 45 → 55` and
  `CURE PACE ×1.00 → ×1.18`; a covert order reads `CURE PROGRESS 43.1% → 33.1%`; a trait reads
  `SEVERITY 12 → 15`. Both numbers come from the simulation that will apply them.
- **The map answers back.** An order ripples where it landed — the plate's centre when it spends on
  the whole world — and a `BSL-4 ACTION ECHO` strip names what just happened and what it moved.
- **One DNA label, not two.** A field sample wears a vial and its amount; the bracketed `[DNA +3]`
  callout is gone, so only the helix pill reads as an award.
- **Android.** A Capacitor build is published as a signed `.apk` on every tag, and the start screen
  says when a newer release exists.

[v1.5.0 release notes](https://github.com/DrIamlegion/pandemic-evolved/releases/tag/v1.5.0)

## What's new in v1.5.1

- **One badge per country, and no award lost to a full plate.** Two awards in the same country used to
  draw over each other; they now share one helix pill whose amount is their sum and whose tap banks
  both. An award that arrives while the 18-wide plate is full is banked the day it overflows instead
  of being dropped.
- **A new run starts clean.** The Action Echo, the news desk's cursor and the live intel report belong
  to the run that wrote them, so a restart, a resume or a replay cannot show the previous run's.
- **Saves are hardened.** A v1.3 dish is repaired — price, clock, days left — instead of resuming as
  `NaN`; counters added after that save default to zero; a corrupted purse or region is refused
  instead of resumed with a free genome; and a save written before `live` resumes as a player's run,
  with the longer award clock and field samples, rather than on the balance sweeps' one-day clock.
- **The bench and the tree agree.** A trait cannot be devolved while a child is growing, the bench
  cannot be widened or refunded after the run is decided, a trait already on the bench cannot be
  bought outright, and a free mutation never picks a trait a dish is already growing.
- **A chaos gate.** `npm run test:chaos` plays 520 seeded runs with double taps, mid-run saves, v1.3
  payloads and resets, then thrashes the built app on a desktop window and a phone in both
  orientations.

[v1.5.1 release notes](https://github.com/DrIamlegion/pandemic-evolved/releases/tag/v1.5.1)

## What's new in v1.5.2

- **Cure-mode unlocks fixed.** Winning as the Cure chair now unlocks genes and difficulties as intended,
  and losing as the Cure chair no longer grants progression rewards.
- **Reachable Necrotic Interface synergy.** `Necrotic Interface` now pairs Haemophilia with Necrosis
  instead of two mutually exclusive symptom branches, so the synergy can actually be unlocked in play.
- **Fork incubation and devolution guards.** Mutually exclusive fork siblings can no longer bypass their
  lock through a second incubation dish, traits required by downstream `requiresAny` children can no
  longer be devolved when they are the sole remaining prerequisite, and post-game actions cannot
  modify a finished run.
- **UI, daily-seed and storage hardening.** Opening `#lab` in Cure mode no longer freezes the simulation,
  the daily seed plan now works without `crypto.subtle` (pure-JS SHA-256 fallback), `localStorage` and
  `sessionStorage` failures degrade gracefully, legacy saves with invalid difficulty are repaired on
  load, and crash telemetry keeps full `Error.stack` traces.

[v1.5.2 release notes](https://github.com/DrIamlegion/pandemic-evolved/releases/tag/v1.5.2)

## What's new in v1.6.0

- **1-click start & clearer onboarding.** The Start Screen opens with a **`▶ QUICK START`** button,
  one-tap origin chips, an inline map launch bar, and hides the empty service record until you finish
  a run. Speed controls now read `❚❚ / ×1 / ×2 / ×3`, the `PAUSED` badge is clickable, and Day-1 runs
  open with a live **`FIRST STEPS`** card.
- **Effortless DNA collection.** Map DNA pickups stay pinned at fixed coordinates (zero hover jitter
  or duplicate country labels), carry wider click hitboxes above tooltips, and can be swept in one
  click via the **`BANK ALL +X DNA [B]`** button on the SITREP bar.
- **On-demand tooltips & tactile cards.** Hover, focus, or tap top-bar vitals, status bars, or the
  operations header for plain-English floating explanations, with clearer ready vs. locked card cues.
- **Final Act, World Epilogue & Rival AI Debrief.** Late-game runs surface a **Final Act** escalation
  chip and live **Titan Rival Intercepts** (`TitanDirector` / `ApexStrain`), and the End Screen adds a
  **World Epilogue** (distinguishing **Total Eradication** from **Endemic Equilibrium**) plus a
  post-run AI debrief.
- **Mid-to-endgame Crisis Dilemmas & 18-Medal Mastery Grid.** Six deterministic chair-specific
  decision points pause the clock with clear trade-offs during live runs, and the Start Screen adds
  an expandable **BSL-4 Mastery** grid (`18` medals across both chairs, all three classes, and all
  three difficulties).
- **Persistent Android APK signing.** Release APKs are now signed with a persistent release keystore
  so Android updates from v1.6.0 onward install in-place without wiping local saves or medals.

[v1.6.0 release notes](https://github.com/DrIamlegion/pandemic-evolved/releases/tag/v1.6.0)

## Take It & Make It Your Own (Open Base)

**Pandemic: Evolved is an open base, not a locked product.** Everything that makes the game run — the seeded simulation, the evolution trees, the cure-side economy, the MapLibre theatre, the procedural sound, the phone shell — lives in this repository under the MIT licence, and it is here to be forked, modded, reskinned, gutted or expanded into a game that has nothing to do with outbreaks. Clone it, change the numbers, rename the pathogen, keep the bones and ship it as your own. No permission needed, no conversation first, no credit line beyond the licence notice.

The parts that took the longest are the parts you are most free with. `src/game/` imports no React, so the whole engine can be lifted out and driven by your own UI; `src/components/` never reads prose from the simulation, so a reskin is styling and copy rather than surgery. Want a zombie outbreak, a fungal plague on Mars, or a corporate-acquisition simulator wearing the same HUD? Fork it and make it yours.

### Quick Modding Map

| To change | Start in | What is there |
|---|---|---|
| **Pathogen classes, traits, evolution trees** | `src/game/evolution.ts` | `PATHOGENS` (bacteria / virus / fungus / bio-weapon stat lines), `NODES` (every trait: category, tier, cost, prerequisites, stat effects, synergies) and `DIFFICULTIES`. A new branch or pathogen added here reaches the lab bench, the tooltips and the AI by itself. |
| | `src/game/genes.ts`, `src/game/unique.ts` | The five-slot gene loadout, and each pathogen's unique power and its scaling. |
| **Covert operations, cure pacing, balance constants** | `src/game/cure.ts` | The world's purse and prices in one object, `rolloutShare`, `CURE_WORLD`, `ERADICATION`, `BURNOUT`. |
| | `src/game/ops.ts`, `src/game/institutions.ts` | The five covert orders, what they cost and what blocks them; the three institutions that run the cure and their alert/hardening rules. |
| | `src/game/sim.ts` | `stepDay`, and the tuning objects it reads: `RESEARCH`, `TRANSMISSION`, `CARE`, `DNA_BONUS`, `WIN`, `SPEED_MS`. |
| **Incubation matrix and map awards** | `src/game/sim.ts` | `INCUBATOR` (`base` 1, `max` 3, `costs` 16/34), `slotCapacity`, `slotCost`, `expandIncubator`, `benchCulture` / `focusCulture`, and the `cultures` array on `GameState`. Awards read `BUBBLE` (`lifeDays` 2, `touchLifeDays` 3) through `bubbleLife`; the `st.live` split keeps the calibrated sweeps on the one-day clock. `pushBubble` banks a player's overflow (`st.live`) instead of dropping it. |
| | `src/components/SidePanel.tsx`, `src/components/GenomeLattice.tsx` | The `INCUBATION SLOTS X / Y` row with the dish chips, the bench lens and the `+ DISH` button; the per-cell culture ring and the dossier's slot state. |
| | `src/game/awards.ts` | `groupAwards`: awards from the same country merge into one badge — summed amount, oldest first — and every id in the group pops on one tap. |
| | `DnaMark` in `src/components/MapView.tsx`, `.map-bubble` in `src/styles.css` | The award badge: a two-strand helix plus `+N` in one pill, and the 44 px target under a coarse pointer. |
| **Directives, previews and map echoes** | `src/game/sitrep.ts`, `src/game/preview.ts`, `src/components/DeltaList.tsx` | The HUD's one-line directive for both chairs, and the before → after rows each card prints. `cureDeltas` / `operationDeltas` / `traitDeltas` compute the after-value with the same expression the order uses; `deltaSummary` is the one-line form the map echo shows. |
| | `src/components/MapView.tsx`, `src/game/echo.ts` (`.map-echo` in `src/styles.css`) | The ripple an order leaves on the plate and the `BSL-4 ACTION ECHO` readout. `raiseEcho` / `settleEcho` / `echoFor` bind an echo to the run object that raised it, so a restart, a resume or a replay cannot draw the previous run's; `App.tsx` raises one after a successful `runCure` / `runOperation`. |
| **Android build** | `capacitor.config.ts`, `android/`, `.github/workflows/android-apk.yml` | The Capacitor wrapper (`webDir: dist`, https scheme), the Gradle project, and the tag-triggered workflow that builds, signs (debug keystore), renames to `pandemic-evolved-vX.Y.Z.apk` and attaches it to the release. |
| **First-run briefing and mobile hints** | `src/game/tutorial.ts`, `src/components/TutorialCard.tsx` | `TUTORIAL_STEPS` (four steps of copy), the `pandemic.briefing.v1` flag that makes it once per browser, and the card itself. Add a step here and the card numbers itself. |
| | `src/components/RotateHint.tsx`, `src/styles.css` (`max-width: 639px` portrait block) | The portrait rotate line, its `pandemic.rotate.v1` dismissal, and the media query that decides where it can appear at all. |
| **Country/region data and MapLibre map styling** | `src/game/regions.ts` | The playable regions: population, climate, humidity, wealth, density, air and sea travel. `REGION_BY_ID` and the ISO member codes map them onto country shapes. |
| | `src/game/map.ts`, `src/components/MapView.tsx` | TopoJSON → region outlines, camera framing and zoom floors, travel arcs, and the MapLibre style layers, colours and label rules. |
| **HUD components and mobile layout** | `src/components/TopBar.tsx`, `src/components/SidePanel.tsx`, `src/components/TheatreChrome.tsx` | The readouts, the sidebar and the classic/theatre chrome. |
| | `src/styles.css` | The frozen palette, every colour in one `:root` block, plus all breakpoints — including the phone shell and the bottom sheet behind the mobile beta. |

### Run your fork

```bash
npm install
npm run dev      # Vite dev server; open the printed http://127.0.0.1:5173
npm run build    # tsc -b && vite build into dist/
```

No backend, no database, no API key and no account. Rename it in `index.html` and `src/config.ts` (`APP_VERSION`, the repository and Discord links) and the build stops calling itself Pandemic: Evolved. The full command list — tests, the balance sweeps, `npm run check` — is under [Run it locally](#run-it-locally).

## Why play

- **Two chairs, one outbreak** — play the strain (evolve, spread across 34 regions, outrun the cure) or play the world (fund labs, roll out doses, close borders). The other side is simulated, not scripted, and a strain win and a cure win are two different games on the same seed.
- **A strain dossier, not a shopping list** — DNA is earned and every trait you own raises the price of the next. Traits are *grown* in 3–7 days, one dish at a time, and only grown traits form the eight **genetic synergies** that pay on top of both parents' own lines.
- **Every run is a link** — one seed and a day counter decide the whole run, so a shared URL replays exactly: the same outbreak for a head-to-head race, for a bug report, or for the balance sweep that measured the same game.
- **Zero downloads, zero accounts** — React 19, TypeScript and Vite in a single tab, no backend, no install, no sign-up. Nothing is sent anywhere while you play; the start screen's only request is one unauthenticated check of the latest GitHub release, and a browser that blocks it loses nothing but a one-line badge.

## Try a featured seed

Every link below opens a run that is already playing — no menu, no setup. Seeds are the run: the same one always spreads the same way.

| Seed | Setup | What you walk into | Open |
|---|---|---|---|
| **#12** | Normal · Bacteria · United States | The straightforward start: the classic strain, one origin country, a lab bench waiting for its first trait. | **[▶ Play seed #12](https://driamlegion.github.io/pandemic-evolved/?seed=12&origin=usa&pathogen=bacteria&difficulty=normal&play=1&name=NOVEL%20PATHOGEN)** |
| **#7** | Normal · Virus · United Kingdom · response | The other chair: you are the world, the virus is simulated, and the cure only moves as fast as the labs you fund. | **[▶ Play seed #7](https://driamlegion.github.io/pandemic-evolved/?seed=7&origin=uk&pathogen=virus&difficulty=normal&mode=cure&play=1&name=NOVEL%20PATHOGEN)** |
| **#3** | Brutal · Virus · West Africa | Hard mode: detection is early, the cure programme is fast, and the outbreak has to outrun a clock that does not stall. | **[▶ Play seed #3](https://driamlegion.github.io/pandemic-evolved/?seed=3&origin=westafrica&pathogen=virus&difficulty=brutal&play=1&name=NOVEL%20PATHOGEN)** |

Seeds #7 and #3 open a virus directly. On the start screen a virus is locked until you win a run as bacteria — the seed links rebuild a run rather than a menu, so they skip that unlock. Build your own the same way: `?seed=12345&origin=brazil&pathogen=bacteria&difficulty=normal&play=1`.

## Screens

<p align="center">
  <a href="https://driamlegion.github.io/pandemic-evolved/"><img src="docs/start.webp" alt="Start screen: the pathogen chair, a pathogen and an origin country" width="268"></a>
  <a href="https://driamlegion.github.io/pandemic-evolved/"><img src="docs/spread.webp" alt="Loop: the outbreak spreading worldwide from day 5 to day 90" width="268"></a>
  <a href="https://driamlegion.github.io/pandemic-evolved/"><img src="docs/map.webp" alt="The world map mid-outbreak, with the laboratory in the sidebar" width="268"></a>
</p>

<p align="center"><sub>Start, the first ninety days, and the world map with the toolbox open.</sub></p>

A Plague Inc–style outbreak simulation that runs entirely in the browser tab: React 19, TypeScript,
Vite, no backend. One seed and a day counter decide the whole run, which is why every shared link
replays exactly, and why the balance sweeps can measure the same game a player is playing.

## Community

Runs, seeds and bug reports also live on Discord: **https://discord.gg/u98XR5qXaf**.
`#how-to-play` has the short guide, `#seeds-and-runs` collects replay links, every issue opened
here is mirrored into `#🐛-bug-reports`, and published releases are posted in `#announcements`.

## The two chairs

| Chair | You are | You win when |
|---|---|---|
| **The pathogen** | The strain. Evolve traits, spread across 34 regions, outrun the cure. | The world collapses before the cure completes. |
| **The world** | The response. Fund labs, roll out doses, close borders. | The cure completes, or the outbreak burns out on its own. |

Both chairs play the same outbreak and the same seed: the other side is simulated, not scripted.

## The BSL-4 workbench

- **DNA** is earned by infections and milestones. Every trait you own raises the surcharge on the
  next one, so a genome is a set of choices rather than a shopping list.
- **Mutation matrix** — four rooms (transmission, symptoms, abilities, vaccine) plus the pathogen's
  own unique power. Prerequisites gate the deeper tiers.
- **Incubation matrix** — a trait you pick in the lab is *grown*, not bought: 3–7 days depending on
  tier and pathogen, half the DNA back if you abandon it. The matrix starts with one dish and widens
  twice (+16 and +34 DNA) to three, so a late run can grow two or three traits at once; the workbench
  header reads `INCUBATION SLOTS X / Y` and the bench lens picks which dish the protocols tune. Only
  grown traits can form the eight **genetic synergies**, which pay on top of the traits' own lines.
- **Awards on the map** — an infection's DNA lands as a bubble marked with the strain's helix, worth
  two days on the plate (three on a touch screen). The clock is held while the lab or a card is open,
  so nothing expires under your hands, and an award nobody taps is still banked when its days run out.
- **Sequence alignment** (genome plate, optional) — match three base pairs to the target sequence and
  the culture lands a day earlier.
- **Media titration** (optical plate, optional) — bring pH and temperature into a ≥ 92% resonance
  window for two extra DNA out of the sample.
- **Clone bank** — a virus can spend DNA on clone cultures for straight infectivity.

## Covert operations & the dossier

Credits (earned as the world dies) buy operations against the three bodies that run the cure: the
**research consortium**, the **health regulator** and the **world news network**.

Each order opens a short protocol — signal alignment, audit redaction or data scrubbing — generated
from the run's seed and day. A **clean execution** adds 25% to the effect and suppresses the alert it
would have raised; a bypass or a wrong answer runs the order anyway and adds a trace. Alert prices
the next operation against that body, and a hardened institution turns counter-intelligence on you.

Everything the run does becomes evidence: cultures, pairs, countermeasures and covert orders land in
the **STRAIN DOSSIER** (laboratory footer, or the summary plate on the result card).

## Saves, career, seeds & sharing

- The active run autosaves to `localStorage` (debounced, plus a write when the tab closes). The start
  screen offers **CONTINUE SAVED RUN** with the pathogen, chair, day and origin; it resumes paused.
- A finished run clears the save and lands in the **SERVICE RECORD**: runs, wins, losses and the
  fastest winning day, per pathogen and per chair.
- The world can be random, today's **Daily** seed, or a number you type. The result card copies
  `Seed #12345 · Virus · Brutal · Day 184`, and the replay/challenge links carry the same run.
- `?seed=7&day=150&origin=usa&pathogen=bacteria&difficulty=normal&mode=cure` rebuilds any state, for
  review or bug reports. Without `play=1` it opens paused.

## Field manual & audio

The first run on a browser opens a four-step **field briefing** (inspect a region, harvest an award,
open the lab, counter the cure); `TUTORIAL` in the instrument bar replays it, and `Esc` closes it.
`?` opens the four-tab **field manual** from any screen; `Esc` closes it. The sound is synthesized at
runtime (no audio files): relay clicks, sample pings, lock-in chords, low warning pulses and news
ticks. `AUDIO: ON` / `MUTED` sits in the setup header, the HUD and the lab topbar, and `M` toggles it.
The engine starts on your first gesture and stays silent in a browser that blocks audio.

## Keyboard

| Key | Action |
|---|---|
| `Space` | Pause / resume |
| `1` `2` `3` | Speed 1×, 2×, 3× |
| `0` | Pause |
| `L` / `E` | Open the laboratory |
| `Shift+L` | Classic ↔ theatre layout |
| `M` | Mute / unmute |
| `?` | Field manual |
| `Esc` | Close the top layer: manual, dossier, laboratory, news desk |
| Arrow keys (map) | Roving cursor between regions |

Shortcuts stay quiet while an input, select or textarea has focus, and whenever Ctrl/Cmd/Alt is held.

## Run it locally

```bash
npm install
npm run dev      # Vite dev server; open the printed http://127.0.0.1:5173
npm run build    # tsc -b && vite build into dist/
npm run preview  # serve the production build
npm run check    # test + build + ui:gate + the calibration sweep
```

The seed links above work against the dev server too — same `?seed=…` query, `http://127.0.0.1:5173/?seed=12&origin=usa&pathogen=bacteria&difficulty=normal&play=1`.

Deploying is static hosting: point itch.io (HTML5), Vercel, Netlify or GitHub Pages at the contents
of `dist/`. There is no server, no database and no key to configure.

## Hosting: GitHub Pages (or any static host)

`vite.config.ts` sets `base: "./"`, so one `dist/` works at a domain root and under GitHub Pages'
project subpath (`https://<user>.github.io/<repo>/`). Every public file is addressed through
`src/assetUrl.ts`, because a path built at runtime cannot be rewritten by the bundler.

`.github/workflows/deploy.yml` runs `npm ci`, `npm test` and `npm run build` on every push to `main`
(and on demand from the Actions tab), then publishes `dist/` with `actions/upload-pages-artifact`
and `actions/deploy-pages`. Enable it once under **Settings → Pages → Build and deployment →
Source: GitHub Actions**, or with:

```bash
gh api -X POST repos/:owner/:repo/pages -f build_type=workflow
```

A static host has no `/api/intel`, so the live news desk is opt-in there: in a production build the
endpoint is empty and the desk keeps the simulation's own bulletins — no failed request in the
console. To host the desk as well, deploy `api/intel.ts` (Vercel, Cloudflare Workers) and build with
`VITE_INTEL_ENDPOINT=https://your-host/api/intel`. The model key stays server-side in
`GEMINI_API_KEY`; never prefix it with `VITE_`, which would inline it into the bundle.

## Build, test & balance

```bash
npm test          # node:test suites in scripts/ (determinism, features, balance math, UI)
npm run build     # type check is part of the build
npm run ui:gate   # drives Chromium over the five screens, 5/5 must pass
npm run test:chaos     # 520 seeded simulation runs + a three-profile Playwright thrasher
npm run check     # test + build + ui:gate + the calibration sweep (222/288)
npm run balance:cure   # the cure-side sweep; every row must report 0 timeouts
```

`npm run test:chaos` is the adversarial gate. `chaos:sim` drives both chairs, every pathogen class
and difficulty, with double taps near zero DNA, a full and emptying incubation bench, mid-run
save/reload, v1.3 and malformed payloads, and resets into new runs, checking the purses, every
country's population, the bench and a fresh run's emptiness after every action and tick. `chaos:ui`
serves `dist/` and thrashes it on a desktop window and a phone in both orientations. A failing
simulation run prints its seed and its last actions; `npm run chaos:sim -- --seed=<N> --verbose`
replays exactly that run.

`npm run check` is a calibration gate, not a golden path: each cell is compared with the level that
same arm reaches, so a losing normal seed is the calibrated result rather than a failed check.
Balance constants live in `src/game/*` and are frozen — they move only with a sweep behind them
(`npm run balance:<study>`, see `AGENTS.md`).

## Self-Healing Pipeline

The repository watches itself and repairs itself on GitHub's runners, so nothing in it depends on a
laptop being open:

```
nightly-chaos.yml ──▶ auto-bug issue ──▶ auto-repair.yml ──▶ fix PR ──▶ ci-gate.yml ──▶ main
  (03:00 UTC)          (deduped)            (LLM agent)        (branch)    (five gates)  (Pages)
```

1. **Detect — `.github/workflows/nightly-chaos.yml`.** Each night derives a fresh seed range from the
   calendar and the run number, plays 520 seeded simulations and thrashes the built app on a desktop
   window and a phone. A clean night files nothing.
2. **Queue — `auto-bug` issues.** `scripts/chaos-report.mjs` files at most three issues per night,
   one per distinct failure, each carrying its replay command and an `<!-- auto-bug-signature: … -->`
   marker. A bug that survives a repair attempt costs one issue, not one per night.
3. **Repair — `.github/workflows/auto-repair.yml`.** Labelling an open issue `auto-bug` starts a cloud
   coding agent on `main`: it replays the seed, makes a minimal root-cause fix plus a regression test,
   runs `npx tsc -b`, `npm test`, `npm run balance` and `npm run build`, and pushes `fix/auto-bug-<n>`
   with a pull request that closes the issue. One run per issue, and none if a fix is already open.
   A closed issue never starts the agent, and closing an issue cancels any repair still running.
   When the model's daily quota is spent, a watchdog stops the agent at the provider's first
   refusal and the issue comment names that cause.
4. **Verify — `.github/workflows/ci-gate.yml`.** Every pull request runs the five gates and `main`
   requires the `gate` check, so a repair merges only when the suite, the calibration sweep, the
   build and the phone audit pass on its own commit. Admins are not exempt.

In the tab, a render or window crash is caught by `ErrorBoundary` / `CrashBanner` and offered as a
pre-filled issue labelled `auto-bug`, so a player's crash enters the same queue as the fuzzer's.

**Turning the bot on:** add exactly one model key under *Settings → Secrets and variables → Actions* —
`GEMINI_API_KEY`, `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` — then apply the `auto-bug` label. With no key
configured the workflow comments once on the issue and exits green, so an unset secret never shows up
as a red build. A repository variable `AUTO_REPAIR_MODEL` (`provider/model`) pins the model; add
`AUTO_REPAIR_TOKEN` (a fine-grained PAT) if you want the bot's push itself to start the gate.
Alternatively, assign **@copilot** to an `auto-bug` issue and let the Copilot coding agent open the fix.

## Layout

```
src/game/        the run: sim.ts (stepDay), types.ts, evolution.ts, regions.ts, storage.ts, …
src/audio/       the procedural sound engine (soundscape.ts)
src/components/  the screens; App.tsx composes them
src/dev/         the contract runner and live inspector (dev builds only)
scripts/         *.test.mjs, render harnesses and the balance sweeps
public/          served at the root (map art, micrograph, news clips)
docs/            ui-status.md — screens, style, measurements and the test contracts
```

`src/game/` imports no React, and `src/components/` never reads prose from the simulation: events
carry `milestone` and `topic` flags, and the screens branch on those.

## License

MIT — see [LICENSE](LICENSE). You may use, modify, and redistribute this code, including
commercially, as long as the copyright notice and permission notice stay with it.
