# Quickstart Validation: Intel Strip Under the Map Column

**Feature**: `specs/001-intel-strip/spec.md` | **Plan**: `plan.md` | **Date**: 2026-11-22

## Prerequisites

- Node with the project dependencies installed (`node_modules/` present; the project ships no
  webfonts, so nothing else is fetched at runtime).
- The game runs on a desktop browser; the window must be at least 1024px wide.

## Setup

```bash
npm run dev            # Vite on http://127.0.0.1:5173
```

Use the fixture query to boot a reproducible run instead of playing up to it:

```text
http://127.0.0.1:5173/?seed=7&day=120&origin=usa&pathogen=virus&difficulty=brutal
```

`seed` picks the headline wording and length; `day` picks how much has happened. Seeds 1 and 2
give short headlines, seed 7 gives the longest ones measured so far.

Keys: `G` toggles the globe, `L` toggles the classic/open layout.

## Scenario A — whole lines only, strip filled (FR-004, FR-005, SC-001, SC-002)

1. Open the fixture above at 1024×650.
2. Measure the strip and its list:

```js
const list = document.querySelector('.ticker-list');
[...list.children].map(n => ({
  w: Math.round(n.getBoundingClientRect().width),
  full: n.scrollWidth,
  cut: n.classList.contains('is-cut'),
  right: Math.round(n.getBoundingClientRect().right),
  hidden: getComputedStyle(n).visibility === 'hidden',
  title: n.getAttribute('title'),
}));
```

**Expected at 1024** — one whole entry (323px) and one shortened to 197px ending at 645 of a
646px edge, the rest hidden, and the shortened entry carries a `title`.

3. Resize to 1440×780 and repeat.

**Expected at 1440** — three entries: 323 and 286 whole, the third shortened to 265px ending at
1025 of a 1026px edge, the fourth hidden with a `title` on the shortened one.

## Scenario B — short headlines do not grow a stub (FR-006)

1. Open `?seed=1&day=40&origin=usa&pathogen=virus&difficulty=brutal` at 1440×780.
2. Run the snippet from Scenario A.

**Expected** — three whole entries (260, 254, 249), the fourth hidden with no `title`, and
`is-cut` absent: 85px remains (926 available − 260 − 254 − 249 − 2×26 gap − 26), below the 96px
minimum, so no ellipsis stub appears.

## Scenario C — hover reveals the full sentence (FR-007, SC-004)

1. At either width, hover the entry that ends in an ellipsis.
2. Compare its `title` with the entry's own text content, day marker included
   (`b.textContent + ' ' + textContent.slice(b.textContent.length)`).

**Expected** — identical strings. An entry shown whole has `title === null`.

## Scenario D — no instrument is covered (FR-002, FR-003, SC-003)

1. Press `G` for the globe view at 1024 and at 1440.
2. Compare rectangles: strip, side rail, legend, globe canvas.

```js
const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.x, y: b.y, right: b.right, bottom: b.bottom }; };
({ strip: r('.ticker'), legend: r('.map-legend'), rail: r('.sidebar'), globe: r('.globe-wrap') })
```

**Expected** — strip starts exactly where the map area ends (620 at 1024, 750 at 1440) and ends
exactly at the rail's left edge; the legend's bottom (387) and the sphere's bottom (555 at 1024,
679 at 1440) stay well above the strip. The sphere is framed to the canvas: at 1024 the legend's
column is reserved, so the canvas is 492px wide and the sphere is smaller (radius 206 vs 265).

## Scenario E — resizing settles (FR-009, SC-005)

1. Narrow the list by 1px via its inline style, then clear it, measuring after each frame.

**Expected** — seed 7 goes 265 → 264 → 265; seed 1 stays at three whole entries throughout. No
entry alternates between states.

## Gates

```bash
npx tsc --noEmit -p .    # 0
npm test                 # node --test, game and framing logic
npm run build            # tsc -b && vite build
```

## Not covered here

- The native `title` tooltip's painted bubble (verified through the attribute instead).
- The open/theatre layout, which renders its own single news line rather than the strip.
- Heights other than 650 and 780, and any window below the 1024 floor.
