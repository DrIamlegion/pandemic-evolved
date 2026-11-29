# Phase 0 Research: Intel Strip Under the Map Column

**Feature**: `specs/001-intel-strip/spec.md` | **Date**: 2026-11-22

All decisions below were settled by measuring the running build (1024×650 and 1440×780),
not by reading the CSS.

## D1. How entries are selected for the strip

**Decision**: measure each headline's intrinsic text width, add them up in newest-first
order together with the gap, and keep the entries that fit in the strip's available width.
The first entry that does not fit whole is the one that gets shortened.

**Rationale**: the strip ends at the side rail, so "does it fit" is a per-entry arithmetic
question. A cumulative sum of intrinsic widths is the only form that stays correct when an
earlier entry has already been clamped.

**Alternatives considered**:

- *CSS-only edge fade*: one line of CSS, no measurement — but the last entry is cut
  mid-word, which is the defect Principle IV forbids.
- *Let the row shrink and ellipsize every entry* (`flex-shrink` on all): the browser then
  shortens all four headlines proportionally, so three whole reports become four fragments.
- *Fixed counts per breakpoint* (`nth-child`): couples the strip to the wording; measured
  earlier build still clipped 87px of the fourth line at 1440.

## D2. Measurement source

**Decision**: `element.scrollWidth` for intrinsic width, `list.clientWidth` for the budget,
minus 1px, with the gap read from the list's computed `column-gap`.

**Rationale**: `offsetLeft` is layout position, so a clamped predecessor pulls everything
after it left — an earlier implementation counted the line after a clamped one as fitting
and overran the edge by exactly 7px at 1440. `scrollWidth` keeps reporting the full text
even after `max-width` clamps the box, so a second pass measures the same thing. Client
rects would carry the 8px slide-in animation.

**Alternatives considered**: client rects (animation-sensitive), `offsetWidth` (drops to the
clamped width), hard-coding the 26px gap in script (duplicates the stylesheet).

## D3. How a shortened entry ends

**Decision**: `max-width` on that entry plus `overflow: hidden; text-overflow: ellipsis;`
so it closes with a real ellipsis, and `flex: 0 0 auto` so the row of hidden entries cannot
shrink it away.

**Rationale**: an ellipsis is a declared truncation; a fade or an edge is not. Without the
flex override the clamped entry measured 0px wide, because the trailing hidden entries keep
their width and the row overflows.

**Alternatives considered**: mask gradient (soft cut), `display: none` on trailing entries
(kills `scrollWidth`, which the measurement needs).

## D4. Minimum remainder

**Decision**: shorten only when at least 96px is left; below that the entry is omitted.

**Rationale**: measured case — seed 1 at 1440×780 leaves 85px after three whole entries
(926 available − 260 − 254 − 249 − 2×26 gap − 26); at 96px an ellipsis of 10–12 characters
appears. Below that it is a two-letter stub.

## D5. When the selection is recomputed

**Decision**: a `ResizeObserver` on the strip's list, plus a layout effect on the headline
list itself.

**Rationale**: the list is sized by the strip (its grid/flex parent), not by its children, so
its width does not change when headlines arrive — the observer catches window resizes, the
effect catches new headlines. The project loads no webfonts (no `@font-face`, no font link in
`index.html`, system font stacks only), so a late typeface cannot invalidate the numbers.

**Alternatives considered**: `window.resize` listener (misses container-driven width
changes), re-measuring on every render (layout thrash).

## D6. Hover disclosure

**Decision**: the native `title` attribute on the shortened entry only, carrying day and
full sentence.

**Rationale**: zero JS, zero layout, and it is the platform's own affordance. A custom
tooltip would need positioning inside the strip's overflow-hidden row.

**Trade-off**: the native tooltip cannot be asserted visually in a screenshot; it is verified
by comparing the attribute with the untruncated text.

## D7. Strip height

**Decision**: the band is the label chip's declared height plus twice a padding token, and
the map area reserves exactly that (`--ticker-h`).

**Rationale**: the band was 46px when it held two rows and had to become 30px for one; a
hand number next to a chip that is built from font size, padding and border drifts. Derived,
the map margin, the vignette offset and the globe's box follow the chip. Measured after the
change: band 30px, map area 78–620 at 1024, sphere bottom 555 (canvas 492 wide), legend bottom
387 — all clear.

## D8. Scope of the strip

**Decision**: real-world comparison entries are filtered out of the strip; the end-of-run
comparison is unaffected.

**Rationale**: the strip reports the run. The comparison belongs to the debrief, where it can
be read in full.

## Known gaps

- **The disclosure is pointer-only.** The shortened entry carries a native `title`, which the
  browser opens on hover but not on keyboard focus. The app's own `HelpTip` opens on focus; the
  strip does not have that option, because the tooltip would have to be positioned inside an
  overflow-hidden row. Keyboard access is a follow-up outside this spec's scope.
- **The sweep is horizontal.** Widths 1024–1600 were swept at one height (650); heights other
  than 650 and 780, and windows below the 1024 floor, are not covered.
- **The tooltip bubble is not asserted.** Only the attribute is compared with the untruncated
  text; how the platform paints the bubble is not part of these checks.
- **Seed-dependent wording.** The entry widths above belong to the fixture seeds named with
  them; different wording moves the numbers, not the rules.

## Open questions

None. Every NEEDS CLARIFICATION from Technical Context is resolved above.
