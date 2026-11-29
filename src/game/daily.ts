/**
 * The seed everyone plays on the same calendar day.
 *
 * Derived from the date alone, so a daily run needs no server to hand the same world to every
 * player: anyone opening the game today gets the seed below, and a shared link reproduces it.
 */
export function dailySeed(now: Date = new Date()): number {
  const days = Math.floor(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / 86_400_000,
  );
  // Knuth's multiplicative mix: consecutive days land far apart in the RNG stream, so today's
  // world is not a small edit of yesterday's.
  return (days * 2654435761) % 2 ** 31;
}

/** The date the seed belongs to, in the same UTC calendar the seed is derived from. */
export function dailyLabel(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}
