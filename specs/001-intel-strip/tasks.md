---
description: "Task list for the intel strip feature"
---

# Tasks: Intel Strip Under the Map Column

**Input**: Design documents from `/specs/001-intel-strip/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [quickstart.md](./quickstart.md)

**Tests**: No test framework is requested by the specification and none is added (Principle V).
Every task below is a check with a pass/fail outcome measured on the running app at a named
width (Principle II). A failing check escalates to a code change inside the story that owns it.
Bookkeeping without a failure condition is not a task.

**Organization**: phases follow the spec's user stories so each one verifies on its own. The one
piece of code — a dev-only geometry auditor — is foundational, because both cross-cutting checks
(collisions, width sweep) use it.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependencies)
- **[Story]**: US1 / US2 / US3 from `spec.md`
- Every task names the file it measures, touches or asserts against

## Path Conventions

Single project: `src/`, `specs/001-intel-strip/`.

---

## Phase 1: Setup

- [x] T001 Start the app (`npm run dev`) and record the baseline for 1024×650 and 1440×780 from `/specs/001-intel-strip/quickstart.md` (band 620–650 / 750–780, list 547 / 927, entries 323+197 / 323+286+265) in "Recorded results" below; a baseline that does not match means the build under test is not the one the plan measured

---

## Phase 2: Foundational (blocking for the sweeps)

- [x] T002 Create `src/dev/uiAudit.ts`: `__uiAudit()` returns the rectangles of `.ticker`, `.sidebar`, `.map-area`, `.map-legend`, `.globe-wrap`, `.map-sys`, `.news-report`, `.theatre-toggles`, `.paused-badge`, `.tc-news`, `.tc-bl`, `.tc-tl`, `.tc-tr`, `.tc-br`, the active layout, the band height, the reserved-canvas flag, the sphere's computed bottom/right (from `src/globeFrame.ts`), a pairwise intersection list and a `pass` boolean with the failing reason. No dependency may be added (Principle V)
- [x] T003 Wire it in `src/main.tsx` behind `import.meta.env.DEV`; `npm run build` must leave `uiAudit` out of `dist/` (grep `dist/` for `__uiAudit`)
- [x] T004 [P] Export the sweep width list from `src/dev/uiAudit.ts` (1024, 1060, 1120, 1200, 1280, 1366, 1440, 1600) so the sweeps and the results table name the same set

**Checkpoint**: `__uiAudit()` answers in the console; the sweep can start.

---

## Phase 3: User Story 1 — Read the latest intel while watching the map (Priority: P1) 🎯 MVP

**Goal**: whole headlines newest-first, the first that does not fit shortened with an ellipsis,
never a hard cut, strip not half empty.

**Independent Test**: seed 7 at 1024 and 1440 — every displayed entry is whole or ends in an
ellipsis, and the width is occupied.

- [x] T005 [US1] At 1024×650, for seeds 1, 2, 7 and 23: no displayed entry's right edge exceeds the list's right edge, and every displayed entry is either whole or `is-cut` (quickstart Scenario A); record per seed — asserts `data-model.md` `StripEntry.state` and `Fit.cut`
- [x] T006 [US1] Repeat T005 at 1440×780
- [x] T007 [US1] At 1440×780 with seed 1 (86px left after three entries): no `is-cut` element exists and the fourth entry is hidden — asserts the `data-model.md` `Fit.cut` lower bound (96px)
- [x] T008 [US1] At both widths: `.ticker` `scrollHeight === clientHeight`, the band is exactly `--ticker-h` tall, and the band height is unchanged after more headlines arrive
- [x] T009 [US1] At 1024 and 1440 with the longest-headline seed: occupied text width ≥ 90% of the list width (SC-002); record the percentage

**Checkpoint**: US1 verified on its own; the strip is deliverable.

---

## Phase 4: User Story 2 — Recover the rest of a shortened headline (Priority: P2)

- [x] T010 [US2] At 1024×650: the shortened entry's `title` equals its day marker plus its text, and every whole entry has `title === null` (Scenario C)
- [x] T011 [US2] Repeat T010 at 1440×780, including seed 1 where nothing is shortened — then no element in the strip may carry a `title`
- [x] T012 [US2] Confirm `/specs/001-intel-strip/research.md` "Known gaps" names both the pointer-only disclosure and the widths not swept; a missing entry fails

**Checkpoint**: US2 verified; the loss of a shortened line is recoverable with the mouse.

---

## Phase 5: User Story 3 — The strip never hides the instruments (Priority: P3)

**Goal**: from the 1024 floor to 1600, the strip stays in its band and no two pieces of chrome
overlap.

- [x] T013 [US3] With `__uiAudit()`, at 1024 and 1440 in classic flat and classic globe: zero intersections in the pair list, strip right edge equal to the rail's left edge, `.map-area` bottom equal to the strip top (Scenario D)
- [x] T014 [US3] Sweep 1024 → 1600 in the classic globe layout: at every width the sphere's bottom is above the strip top, `reserved === reservedExpected`, and the reserved canvas's right edge is left of the legend; record the tightest width and its clearance
- [x] T015 [US3] Sweep 1024 → 1600 in classic flat: the legend and its column never enter the band, and the strip's right edge follows the rail (360px under 1120, 396px from 1120 up)
- [x] T016 [US3] Sweep 1024 → 1600 in the open layout: pause badge, toggles, speed cluster, news line and corner cards produce zero intersections at every width; record any width that fails
- [x] T017 [US3] Resize 1024 → 1440 → 1024 twice: the selection returns to the same `{shown, cut}` each time and the auditor's rectangles return to baseline (SC-005)
- [x] T018 [US3] If T013–T016 report any intersection or clearance failure, fix it in `src/styles.css` using the band/inset tokens (never a new magic number) and re-run only the failing width; log the fix and re-measured numbers below

**Checkpoint**: three layouts are collision-free across the supported width range.

---

## Phase 6: Polish & Cross-Cutting Concerns

- [x] T019 [P] Run the gates: `npx tsc --noEmit -p .`, `npm test`, `npm run build`; `dist/` still contains no `__uiAudit`
- [x] T020 Results table below is complete: one row per executed check (FR/SC, width, numbers, pass/fail) and every FAIL row has either a fix under T018 or a named limitation — an executed check without a row fails

---

## Recorded results

_Seed 7, day 120, virus/brutal, viewport height 650. Measured with `__uiAudit()` on 2026-11-22._

### Width sweep, three layouts (T013–T016)

The height is fixed at 650 for this sweep: the band is 30px, the map area gives it up exactly
(area bottom = strip top = 620). The sphere is framed to the canvas, so its size depends on the
width as well: at 1024 the reserved canvas is 492px wide, which pins the radius at 206.1 (bottom
555.1); from 1060 up the radius is 213.5 (bottom 562.5).

| Width | Classic flat | Classic globe | Open | Rail = strip right | Legend left | Sphere right | Gap sphere → legend | Reserved / needs it |
|---|---|---|---|---|---|---|---|---|
| 1024 | PASS | PASS | PASS | 664 | 492 | 452.1 | 39.9 | yes / yes |
| 1060 | PASS | PASS | PASS | 700 | 528 | 477.5 | 50.5 | yes / yes |
| 1120 | PASS | PASS | PASS | 760 | 588 | 507.5 | 80.5 | yes / yes |
| 1200 | PASS | PASS | PASS | 804 | 632 | 615.5 | 16.5 | no / no |
| 1280 | PASS | PASS | PASS | 884 | 712 | 655.5 | 56.5 | no / no |
| 1366 | PASS | PASS | PASS | 970 | 798 | 698.5 | 99.5 | no / no |
| 1440 | PASS | PASS | PASS | 1044 | 872 | 735.5 | 136.5 | no / no |
| 1600 | PASS | PASS | PASS | 1204 | 1032 | 815.5 | 216.5 | no / no |

Every width: zero collisions in the pair list, strip right edge equal to the rail's left edge,
`--ticker-h` = 30 with the map area reserving it, and the reserved-canvas flag equal to what the
framing maths asks for. The open layout has no strip and no legend, so only the theatre chrome is
compared there — zero intersections at every width.

### Tall and short windows (beyond the plan)

The plan only swept widths, so the vertical axis was measured too, three layouts at every size:

| Viewport | Classic flat | Classic globe | Open | Sphere bottom / strip top | Sphere→legend gap |
|---|---|---|---|---|---|
| 1024×640 | PASS | PASS | PASS | 550.1 / 610 | 39.9 |
| 1024×700 | PASS | PASS | PASS | 580.1 / 670 | 39.9 |
| 1024×800 | PASS | PASS | PASS | 630.1 / 770 | 39.9 |
| 1024×900 | PASS | PASS | PASS | 680.1 / 870 | 39.9 |
| 1440×640 | PASS | PASS | PASS | 553.6 / 610 | 140.4 |
| 1440×900 | PASS | PASS | PASS | 786.0 / 870 | 38.0 |
| 1600×1000 | PASS | PASS | PASS | 875.4 / 970 | 78.6 |

No collision, no clip and no chrome overlap at any of them, and the band stays 30px.

### Auditor correction found by the vertical sweep

The first 1024×800 run reported `sphereClearsLegend: sphere right 518.6 vs legend left 492` — an
overlap that was not on screen. The auditor fitted the camera to the whole map area (664px) while
`GlobeView` fits it to the canvas it draws into (492px once the legend's column is reserved), so it
overstated the sphere by exactly the width the canvas had given up. `fitAltitude(g.w, g.h)` now
matches the component; the 1024 row above and the 1024 heights were re-measured. Nothing in the
layout changed for this — the drawn sphere was always the smaller one.

### Tightest width (T014) — found, then fixed (T018)

The gap narrows where the reserved canvas turns itself off, because the sphere then uses the
full area while the legend slides right with the rail breakpoint. First probe, before the fix:

| Width | Reserved | Sphere right | Legend left | Gap |
|---|---|---|---|---|
| 1160 | yes | 509.5 | 592 | 82.5 |
| **1168** | no | 599.5 | 600 | **0.5** |
| 1172 | no | 601.5 | 604 | 2.5 |
| 1180 | no | 605.5 | 612 | 6.5 |

The hand-over at 1168px was the tightest point in the supported range: nothing overlapped, but the
sphere came within half a pixel of the legend, which reads as touching. **T018 fix**: the
reservation now carries a clearance (`LEGEND_CLEARANCE = 12` in `src/globeFrame.ts`, used by
`reservesColumn`), so the column stays reserved until the sphere really is that far from the card.
Re-measured:

| Width | Reserved | Sphere right | Legend left | Gap |
|---|---|---|---|---|
| 1168 | yes | 513.5 | 600 | 86.5 |
| 1188 | yes | 523.5 | 620 | 96.5 |
| **1196** | no | 613.5 | 628 | **14.5** |
| 1200 | no | 615.5 | 632 | 16.5 |

The hand-over moved from 1168px to about 1191px and the minimum clearance over 1024–1600 went
from 0.5px to 14.5px. The rest of the sweep is untouched: 1024 re-measured after the change at
sphere 459.5 / legend 492, and the unreserved widths from 1200 up have the same numbers as the
table above.

### Gates (T019)

| Check | Outcome | Numbers |
|---|---|---|
| `npx tsc --noEmit -p .` | PASS | exit 0 |
| `npm test` | PASS | 45 pass, 0 fail (5.7s) |
| `npm run build` | PASS | exit 0, 7.4s, existing chunk-size warning only |
| dev auditor in `dist/` | PASS | no `__uiAudit` anywhere in `dist/` |

### Strip content, per seed (T001, T005–T012)

List edge is the strip's right edge; `cut` is the shortened entry with its width in px; the
column gap is 26px. Occupancy is (whole entries + shortened entry + gaps) ÷ list width.

| Seed | Viewport | List | State | Occupancy | Title on the shortened entry |
|---|---|---|---|---|---|
| 7 (day 120) | 1024×650 | 547 (edge 646) | whole 323 · **cut 197** (right 645) · hidden · hidden | 99.6% | yes, equals day marker + text |
| 7 (day 120) | 1440×780 | 927 (edge 1026) | whole 323 · whole 286 · **cut 265** (right 1026) · hidden | 99.7% | yes, equals day marker + text |
| 23 (day 120) | 1024×650 | 547 (edge 646) | whole 293 · **cut 227** (right 645) · hidden · hidden | 99.8% | yes, equals day marker + text |
| 23 (day 120) | 1440×780 | 927 | whole 293 · whole 245 · whole 240 · hidden | 89.5% | none (nothing shortened) |
| 2 (day 40) | 1024×650 | 547 (edge 646) | whole 276 · **cut 244** (right 646) · hidden · hidden | 99.8% | yes |
| 2 (day 40) | 1440×780 | 927 | whole 276 · whole 267 · whole 266 · hidden | 92.9% | none |
| 1 (day 40) | 1024×650 | 547 | whole 260 · whole 254 · hidden · hidden | 98.5% | none |
| 1 (day 40) | 1440×780 | 927 | whole 260 · whole 254 · whole 249 · hidden | 87.9% | none |

- **T005/T006**: no displayed entry's right edge passes the list edge in any row; every displayed
  entry is whole or `is-cut`.
- **T007**: seed 1 at 1440×780 leaves 85px for the fourth entry — under the 96px minimum, so it
  is hidden and no ellipsis stub appears (no `is-cut`, no `title`).
- **T008**: band 30px and `.ticker` `scrollHeight === clientHeight === 30` at every width and seed
  measured, before and after new headlines.
- **T009**: the longest-headline seed 7 fills 99.6% (1024) and 99.7% (1440) of the list.
- **T010/T011**: the shortened entry's `title` is exactly the day marker plus the sentence; every
  whole entry has `title === null`, and where nothing is shortened (seeds 1, 2 and 23 at 1440) the
  strip carries no `title` at all.
- **T012**: `research.md` now has a "Known gaps" section with the pointer-only disclosure and the
  widths/heights not swept.

### Resize stability (T017)

Seed 23, 1440×780 ↔ 1024×650, two round trips: the state reproduces exactly —
`whole 293 · whole 245 · whole 240 · hidden` at 1440 and `whole 293 · cut 227 · hidden · hidden`
at 1024, each time. The 1px nudge from Scenario E on the 1024 list (547 → 546) moved the
shortened entry 227 → 226 with no overrun, and clearing the width restored 227; nothing
alternated between states.

### Fix applied (T018)

`src/globeFrame.ts`: `reservesColumn` adds `LEGEND_CLEARANCE` (12px) to the space the sphere needs,
so the column is reserved until the sphere clears the legend by that margin. No new magic number in
the styles; the constant sits next to the framing constants it belongs with, and the dev auditor
reads the same function so its expectation follows automatically. Re-measured widths above; gates
re-run after the change.

### Not covered

- Heights other than 650 and 780, and windows below the 1024 floor (out of scope by decision).
- The native tooltip's painted bubble (asserted through the attribute instead).
- The 1168px near-touch recorded above: not a failure, left as a follow-up.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (T001)**: first — the baseline establishes that the running build is the measured one
- **Foundational (T002–T004)**: blocks the auditor-based checks (T013–T017); the snippet checks (T005–T012) run without it
- **User stories (Phase 3–5)**: after the tasks they cite; US1 and US2 are independent of the auditor and of each other
- **Polish (T019–T020)**: after the chosen checks

### Within Each Story

- Measure against the `data-model.md` invariants, record the numbers, and do not fix pre-emptively
- A failure is fixed in the story that owns it, and only the failing width is re-measured

### Parallel Opportunities

- T004 is independent of T002's test run
- T005–T012 (snippet checks) run in parallel with T002–T004 (auditor)
- Once the auditor exists, the three sweeps T014–T016 can run independently
- T019 is independent of T020's table, once checks are recorded

---

## Parallel Example: User Story 3

```bash
# After T002–T004, the three layouts can be swept independently:
Task: "Sweep 1024–1600 in the classic globe layout with __uiAudit()"
Task: "Sweep 1024–1600 in the classic flat layout with __uiAudit()"
Task: "Sweep 1024–1600 in the open layout with __uiAudit()"
```

---

## Implementation Strategy

### MVP first

1. T001 — baseline
2. T005–T009 — US1 verified, which is the feature's whole point
3. **STOP and VALIDATE**: if US1 holds, the strip is deliverable as it is

### Incremental delivery

1. US1 verified → whole lines, filled strip
2. US2 verified → shortened line recoverable
3. Auditor + US3 → collisions and the whole width range become measurable
4. Polish → gates and a results table where every FAIL is either fixed or named

### Scope guard

The only new code is the dev-only auditor (T002–T004). Everything else is a measurement, a
record, or a fix driven by a failed measurement.

---

## Notes

- A check that cannot be expressed as a rectangle, a width, a height or a count is not a task
- The sweeps close the known gap "only 1024 and 1440 were ever measured"
- Stop at each checkpoint; sweeping widths before US1 holds buys nothing
