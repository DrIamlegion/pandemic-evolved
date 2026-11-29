# Implementation Plan: Intel Strip Under the Map Column

**Branch**: `001-intel-strip` | **Date**: 2026-11-22 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-intel-strip/spec.md`

## Summary

One line of run intel along the bottom of the map column: whole headlines while they fit, the
first one that does not shortened to the remaining space and closed with an ellipsis, the rest
omitted without losing the strip's fullness. The shortened entry carries its full sentence in a
native hover title. The strip owns a reserved band, so it can never cover the side rail, the
legend or the globe.

Technical approach: measure intrinsic text widths in the component, hold the result in one small
piece of state (`shown`, `cut`), and let CSS do the clamping (`max-width` + `text-overflow`) and
the band arithmetic (`--ticker-h` derived from the label chip). Research in
[research.md](./research.md); entities in [data-model.md](./data-model.md); verification in
[quickstart.md](./quickstart.md).

**Current build**: FR-001 … FR-011 are implemented and measured. This plan records the design,
the constitution gates, and the work that remains: re-verifying every requirement across three
seeds at both widths with the fixture URLs, and confirming the empty-feed and hover cases. No
structural change is planned unless a verification step fails.

## Technical Context

**Language/Version**: TypeScript 5.9, React 19.1, Vite 7.1

**Primary Dependencies**: `react`, `react-dom` (strip); the rest of the app's stack — `three`,
`react-globe.gl`, `d3-geo`, `topojson-client`, `world-atlas` — is untouched by this feature

**Storage**: none. The strip reads the run's in-memory headline feed; no persistence, no
network. (`localStorage` holds only the layout preference, which this feature does not read.)

**Testing**: `node --test` over `scripts/*.test.mjs` covers game and globe-framing logic that
runs without a DOM; the strip is verified by measuring the running app at 1024×650 and
1440×780, per Principle II

**Target Platform**: desktop browsers at 1024×650 and up; no mobile layout

**Project Type**: client-side web application (single project)

**Performance Goals**: the strip re-measures only when the feed or the strip's width changes —
one `ResizeObserver` callback per resize frame, no per-frame layout reads; a measurement pass
reads `scrollWidth`/`clientWidth` of at most four entries and one computed style

**Constraints**: band fixed at the label chip height plus two paddings (30px today); the strip
ends at the side rail (396px inset, 360px under 1120px wide); no webfonts; a single global
stylesheet owns the visual system

**Scale/Scope**: four entries maximum; two reference widths; one component and one stylesheet
block

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Gate | Status | Evidence |
|---|---|---|---|
| I. Desktop-only surface (1024px floor) | No mobile layout, behaviour defined at 1024 and up | PASS | Measured at 1024×650 and 1440×780; the strip is positioned from the rail width, so its budget follows the rail |
| II. Measured, not eyeballed | Every geometry claim backed by bounding boxes / scroll sizes | PASS | Band 620–650 at 1024 and 750–780 at 1440; list 547/927; whole entries 323 + shortened 197 (edge 646) and 323 + 286 + shortened 265 (edge 1026) |
| III. Readable content is never covered | Overlay space reserved by layout; no two overlays in one corner | PASS | `.map-area` reserves `--ticker-h`; strip ends at the rail; legend bottom 387 and sphere bottom 555/679 above the strip; the pause badge was moved out of the toggle corner in the same period |
| IV. Deliberate truncation only | Whole entries or ellipsis + hover; never a hard edge cut | PASS | `is-cut` entry clamps with `text-overflow: ellipsis`; `title` equals the untruncated sentence; no entry overruns the edge (0px overflow measured) |
| V. No unrequested scope | Nothing built beyond the request | PASS | One component, one stylesheet block; no new dependencies, routes, tests or docs in the product code |

No violations, so Complexity Tracking stays empty.

**Post-design re-check**: unchanged — the design adds no dependency, no new directory and no
second owner for the band; the phase-1 artifacts describe the same structure.

## Project Structure

### Documentation (this feature)

```text
specs/001-intel-strip/
├── spec.md              # Feature specification
├── plan.md              # This file
├── research.md          # Phase 0 decisions (measurement, truncation, depth of state)
├── data-model.md        # Phase 1 entities and invariants
├── quickstart.md        # Phase 1 validation scenarios
├── checklists/
│   └── requirements.md  # Spec quality checklist (all items pass)
└── tasks.md             # Phase 2 output (/speckit.tasks — not created here)
```

`contracts/` is deliberately absent: the strip exposes no interface to other systems — it is an
internal read-out of the run's headline feed, and its only consumer is the component that
renders it.

### Source Code (repository root)

```text
src/
├── App.tsx                    # renders <NewsTicker news={st.news} /> in the classic shell only
├── components/
│   └── NewsTicker.tsx         # selection, truncation, hover title (the feature)
├── styles.css                 # .ticker / .ticker-label / .ticker-list / .ticker-item(.is-cut)
│                              # and the band tokens (--ticker-h, --ticker-label-h, --ticker-pad)
└── game/
    └── sim.ts                 # produces the headline feed (untouched)

scripts/
└── *.test.mjs                 # node --test suites (game, globe framing) — no DOM
```

**Structure Decision**: single project. The feature lives entirely in
`src/components/NewsTicker.tsx` plus its block in `src/styles.css`; `App.tsx` only mounts it.
No new directories, no shared state, no changes to the simulation.

## Complexity Tracking

> No constitution violations; nothing to justify.
