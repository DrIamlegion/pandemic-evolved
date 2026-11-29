# pandemic-evolved

A Plague Inc–style browser game: React 19 + TypeScript + Vite, no backend. The
simulation runs in the tab; the screens read it.

## Commands

```bash
npm run dev     # vite dev server
npm run build   # tsc -b && vite build — the type check is part of the build
npm test        # the node:test suites in scripts/
npm run check   # test + build + ui:gate + the balance sweep
npm run ui:gate # contract gate: drives Chromium over the five screens
npm run inspect # the same run without the gate banner
npm run discord:setup # builds the community server from discord/server.json (needs DISCORD_BOT_TOKEN)
```

`npm run ui:gate` opens Start, both world chairs, the Laboratory and the EndScreen at
1440×900, screenshots each into `.inspector-out/`, and runs every check in
`ui-contract.json`. A `FAIL` prints the file, selector, current vs expected value and
the exact CSS/TSX fix, writes the same order to `.inspector-out/ui-fixes.md`, and exits
`1` until all five screens pass. The contract, not the script, owns the thresholds.

`npm run balance:<study>` (spread, lethality, treatment, traits, quota, clones,
care, walkover, probe, gap) runs one sweep per tuning axis; move a constant with a
sweep behind it, not on feel. `npm test` and `npm run build` before calling work
done.

`npm run balance` — the sweep inside `npm run check` — is a gate on calibration, not a
golden path: each cell is compared with the level that same arm reaches (`GATE` in
`scripts/lib/table.mjs`) and fails only below that level's band, so a losing seed on
normal is the calibrated result and not a red check.

## UI contract & live picker

`ui-contract.json` is the single source of truth for the five screens (`start`,
`world-pathogen`, `world-cure`, `lab`, `end`): route fixtures, wait selectors,
global checks (overflow, palette, fill) and per-screen geometry, typography and
structure. Each check names the owning `file`, a human `fix`, and optionally a safe
`apply` (selector + CSS declarations). `src/dev/uiContract.ts` runs the same contract
in the browser and under `scripts/ui-inspect.mjs`; change a threshold there first.

Ctrl/Cmd+Shift+I (or `?inspect=1`) opens the dev controller, collapsed to
`[ INSPECT ]`. **Pick Element** outlines any node on hover and selects it on click;
the live tab then edits its font size, width, padding, gap, radius and px-valued CSS
variables with sliders. **Save to styles.css** posts to the dev-only
`/__dev/save-css` endpoint, which replaces only the marked
`/* @ui-inspector:start */ … /* @ui-inspector:end */` block. **Auto-check &
generate fix** turns failing contract rows into a repair order, and **Apply safe
fixes** sends the contract's `apply` rules through the same endpoint.

## Reviewing a state without playing to it

`src/game/fixture.ts` reads a whole run out of the query string:

```
?seed=7&day=150&origin=usa&pathogen=bacteria&difficulty=normal
```

The run is fast-forwarded that many days and left paused; add `play=1` to keep it
running. The app and `scripts/replay.test.mjs` both replay through `replayFixture`,
so a link cannot mean one thing on screen and another in the suite.

## Layout

- `src/game/` — the run: `sim.ts` (`stepDay`), `types.ts`, `evolution.ts` (traits,
  pathogens, difficulties), `regions.ts` / `map.ts`, `format.ts`. No React import.
- `src/components/` — the screens; `App.tsx` composes them.
- `src/news/footage.ts` — which clip belongs to which kind of bulletin.
- `scripts/` — `*.test.mjs`, `*-harness.tsx` (they render the real components), sweeps.
- `public/` — served at the root (`/body-scan.webp`, `/news/…`).

## Conventions

- **The simulation decides; the UI never reads prose.** `milestone` and `topic` are
  set where the event is created (`pushMilestone` in `src/game/sim.ts`); components
  print `text` and branch on those flags, never on wording.
- **The run is a function of its seed and day count.** `Math.random` appears once,
  to pick a seed for a run given none; no clock is read for gameplay
  (`performance.now` only stamps bubbles). `scripts/replay.test.mjs` holds it.
- **Comments argue; they do not narrate.** Where a constant was tuned, name the
  sweep that measured it — the detection comment in `sim.ts` cites
  `npm run balance:treatment -- --axis=detection`.
- **Types are strict** (`strict`, `noUnusedLocals`, `noUnusedParameters`): delete the
  unused code, do not relax the flag.
- **Tests render the real thing**: the harnesses mount actual components, so a
  screen can only pass by rendering correctly.
- **Balance is frozen:** Do not tune simulation constants unless explicitly requested; keep the 222/288 gate and cure sweep green.
- **Tactical AAA visual language (frozen):** Keep the matte slate-gray palette (`--bg: #101317`, `--panel: #171c22`, `--panel-2: #1e242c`, `--dna: #e08244`, `--holo: #4b96e6`, `--cure: #3b82f6`, `--radius: 6px`), generous padding (`14-18px`), minimum `11px` labels, and the 3-tab `SidePanel` (`Status` / `Actions` / `Region`). Never reintroduce sci-fi corner brackets, neon text/box glows, `backdrop-filter` glass blur, or `#5ff0a8`/`#7fe7ff` cyan-green colors.
- **Footage** in `public/news/`: 1280×720, ~700 KB, no audio track, `moov` ahead of
  `mdat`, each clip beside a `.webp` still of the same name (the poster is derived
  from the clip name in `src/news/footage.ts`). Raw exports are masters in
  `.media-source/`, which is gitignored.
- `/*.png` in the root is gitignored review material, not project assets.
- Vite's ">500 kB chunk" warning (the 1.3 MB index chunk) is expected.
- `main` deploys to GitHub Pages through `.github/workflows/deploy.yml`. `base: "./"` keeps one
  `dist/` portable between a domain root and a project subpath, so a public file referenced from
  code goes through `src/assetUrl.ts`; a runtime string starting with `/` would break the subpath.
- A static build has no `/api/intel`: `INTEL_ENDPOINT` is empty unless `VITE_INTEL_ENDPOINT` names
  a deployed handler, and the desk then keeps the simulation's own bulletins. Do not add a request
  that would 404 in a player's console.
