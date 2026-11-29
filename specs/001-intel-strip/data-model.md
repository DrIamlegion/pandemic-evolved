# Phase 1 Data Model: Intel Strip Under the Map Column

**Feature**: `specs/001-intel-strip/spec.md` | **Date**: 2026-11-22

The strip holds no persisted state. It derives everything from the run's headline feed and
its own measured width.

## Headline (input, owned by the game)

| Field | Type | Notes |
|---|---|---|
| `id` | string | Stable identity; the entry's render key |
| `day` | number | Run day the report belongs to; shown as the `D<n>` marker |
| `text` | string | One line of plain text, no markup |
| `kind` | `info` \| `warn` \| `good` \| `bad` \| `archive` | Tone; `archive` (real-world comparison) is excluded from the strip |

**Ordering**: newest first, as produced by the run.

**Validation**: `text` is non-empty and single-line; `day` is a positive integer.

## Strip Entry (derived, owned by the strip)

| Field | Type | Notes |
|---|---|---|
| `headline` | Headline | Source |
| `position` | index | Newest is 0 |
| `state` | `whole` \| `shortened` \| `omitted` | Derived per render |

**Rules**

- `state = whole` when the entry's intrinsic width, plus the preceding entries and their gaps,
  fits the available width.
- `state = shortened` for the first entry that does not fit, when the remainder is at least
  the readable minimum (96px). Its box is clamped to that remainder.
- `state = omitted` for every entry after that, and for the first non-fitting entry when the
  remainder is below the minimum. Omitted entries keep their layout width so the next
  measurement is identical.
- States are monotone: no `whole` entry can follow a `shortened` or `omitted` one.

## Fit (derived, the strip's only state)

| Field | Type | Notes |
|---|---|---|
| `shown` | number | Count of entries rendered whole |
| `cut` | number | Width in px given to the first non-fitting entry; `0` when none is shortened |

**Invariants** (all verified by measurement, not asserted by types):

1. `sum(width of whole entries) + gaps + cut <= available`, with `available = listWidth - 1`.
2. `cut === 0 || cut >= 96`.
3. The shortened entry's right edge lies within the strip, and the strip has no horizontal
   overflow beyond its own clip.
4. Recomputing with unchanged inputs yields the same `{shown, cut}`.

## State transitions

| From | Event | To |
|---|---|---|
| any | new headline appended | recompute `{shown, cut}` for the new feed |
| any | strip width changes (window resize, rail change) | recompute for the new budget |
| any | no headlines | `{shown: 0, cut: 0}` — label only |

## What the model deliberately does not hold

- No animation state, no scroll offset, no hover state: the strip is a static read-out.
- No persistence: a reload rebuilds the feed from the run (or the fixture URL).
