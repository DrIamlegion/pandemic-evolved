# Feature Specification: Intel Strip Under the Map Column

**Feature Branch**: `001-intel-strip`

**Created**: 2026-11-22

**Status**: Draft

**Input**: User description: "De INTEL-ticker onderaan de kaartkolom leesbaar maken: alleen hele regels, nooit over de sidebar, een ingekorte regel eindigt met een ellipsis en toont de volledige zin bij hover, en de strip loopt niet half leeg bij lange koppen. Moet kloppen op 1024 en 1440."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Read the latest outbreak intel while watching the map (Priority: P1)

A player keeps their eyes on the map while the run advances. Along the bottom edge of the map
column a single line of headlines reports what just happened — new outbreaks, mutations,
closures — newest first, so the player can catch up without opening a report or leaving the
map.

**Why this priority**: without it the only account of what happened is the full-screen report
card; the strip is the low-cost way to stay informed mid-run.

**Independent Test**: start any run and let it advance a few days with the strip in view; the
newest headlines appear from left to right, each one readable in full, and the strip never
covers the side rail.

**Acceptance Scenarios**:

1. **Given** a run in progress with at least two headlines, **When** the strip renders, **Then**
   the newest headline is the leftmost entry and each displayed entry is readable from its first
   to its last character.
2. **Given** a window exactly at the supported minimum width, **When** the strip renders, **Then**
   it ends at the side rail and no part of it is drawn over the rail.
3. **Given** a headline that is wider than the space left on the strip, **When** the strip
   renders, **Then** that entry is shortened and ends in an ellipsis rather than being cut by the
   edge.

---

### User Story 2 - Recover the rest of a shortened headline (Priority: P2)

The player sees an entry end in an ellipsis and wants the rest of that sentence. Pointing at the
entry reveals the complete headline — day included — without changing the layout or opening a
panel.

**Why this priority**: shortening is only acceptable if the full text stays reachable; otherwise
the player loses the report.

**Independent Test**: hover any entry that ends in an ellipsis and read the complete sentence in
the revealed text; compare it with the entry before shortening.

**Acceptance Scenarios**:

1. **Given** a shortened entry, **When** the player hovers it, **Then** the revealed text equals
   the full headline including its day marker.
2. **Given** an entry that is displayed whole, **When** the player hovers it, **Then** no extra
   text is offered.

---

### User Story 3 - The strip never hides the instruments (Priority: P3)

The strip shares the bottom of the screen with fixed instruments: the side rail, the globe and
its legend. Whatever the window size, the strip stays inside its band and those instruments stay
fully visible.

**Why this priority**: a strip that overlaps a readout trades one piece of information for
another; it must not happen at any supported size.

**Independent Test**: at the minimum and reference widths, in both map and globe view, check that
the strip's area does not intersect the side rail, the legend or the globe sphere.

**Acceptance Scenarios**:

1. **Given** the globe view at either supported width, **When** the strip renders, **Then** the
   sphere stays wholly above the strip and the legend stays clear of it.
2. **Given** a window resize between the two widths, **When** the layout settles, **Then** the
   strip still ends at the side rail and its contents are re-selected for the new width.

---

### Edge Cases

- A single headline wider than the entire strip: it is shortened to the strip's full width and
  still ends in an ellipsis, never in a hard cut.
- Very little space left after the last whole entry (less than the readable minimum): that entry
  is omitted entirely rather than shown as a stub of two or three characters.
- No headlines yet at the very start of a run: only the strip label is shown, with no orphaned
  separator or gap.
- A paused or finished run: the headlines stay as they are; the strip does not change.
- A late-loading typeface changes the measured widths after first paint: the selection matches
  the final widths.
- Repeated resizes between the two widths produce the same selection each time (no flicker
  between "fits" and "shortened").

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The strip MUST present the most recent outbreak headlines in reverse-chronological
  order while a run is in progress.
- **FR-002**: The strip MUST occupy a band of its own at the bottom of the map column and MUST NOT
  draw any content over the side rail.
- **FR-003**: The strip MUST NOT intersect the globe, its legend, or the map surface's own
  readouts at any supported width.
- **FR-004**: The strip MUST display an entry only when the whole entry fits in the remaining
  space.
- **FR-005**: When the next entry does not fit whole, the strip MUST display as much of it as fits
  and end it with an ellipsis.
- **FR-006**: When the remaining space is below the readable minimum, the strip MUST omit that
  entry instead of showing a stub.
- **FR-007**: The strip MUST reveal the complete text of a shortened entry on hover, including its
  day marker.
- **FR-008**: The strip MUST support exactly one line of text; it MUST NOT wrap or grow the band.
- **FR-009**: The strip MUST re-select its entries when the available width changes, without
  requiring a reload.
- **FR-010**: The strip's behaviour MUST NOT depend on the wording of any particular headline,
  seed or game state.
- **FR-011**: Real-world comparison entries MUST NOT appear in the strip.

### Key Entities

- **Headline**: one report produced by the run — a day marker, a message, and a tone that marks
  it as information, warning, good or bad news. Ordered newest first.
- **Strip entry**: the rendered form of a headline — full, shortened with an ellipsis, or not
  shown.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In no supported configuration does a displayed entry end without its final character
  or an ellipsis; verified across at least three different runs (different headline lengths) at
  1024 and at 1440 wide.
- **SC-002**: For runs with long headlines, at least 90% of the strip's width is occupied by text
  (previously 59% with a single entry and empty space beside it).
- **SC-003**: Zero intersection between the strip's area and the side rail, the legend, or the
  globe sphere, at both supported widths and in both map and globe view.
- **SC-004**: 100% of shortened entries reveal their complete headline text on hover; entries shown
  whole reveal nothing extra.
- **SC-005**: After resizing between the two widths, repeated measurements give identical
  selections — no entry alternates between shown, shortened and hidden.

## Assumptions

- Desktop browser, pointer and keyboard, minimum window 1024×650; phone layouts are out of scope.
- The strip belongs to the classic layout; the alternative full-bleed layout carries its own
  single news line and is unaffected.
- Headlines are single-line plain text; the strip does not format, link or expand them.
- The band is a fixed, layout-reserved height; the strip never pushes the map or the rail.
- Real-world comparison content is out of scope for the strip (the end-of-run screen keeps its
  own comparison).
