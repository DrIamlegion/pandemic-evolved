/**
 * The awards a country is holding, folded into one badge.
 *
 * Awards are pushed per region per day, and an award lives for two or three days, so the same country
 * routinely holds two at once — the growth award that spawned on day 40 and the milestone award that
 * spawned on day 41. The plate drew a `Map` keyed by region, which meant the newest of those two hid
 * the older one until it expired: the player could see one pill and collect one award, while a second
 * sat unclickable underneath it. One badge per country, showing what the country actually holds and
 * popping every award in it, is the shape the data already has.
 */
export interface AwardGroup {
  regionId: string;
  /** Everything this country is holding, so the badge says what a tap is worth. */
  amount: number;
  /** Oldest first: the ids the badge collects, in the order they were born. */
  ids: number[];
}

/** Any award-shaped record; kept structural so this module imports nothing. */
export interface AwardLike {
  id: number;
  regionId: string;
  amount: number;
}

export function groupAwards(bubbles: readonly AwardLike[]): AwardGroup[] {
  const groups = new Map<string, AwardGroup>();
  for (const bubble of bubbles) {
    const group = groups.get(bubble.regionId);
    if (group) {
      group.amount += bubble.amount;
      group.ids.push(bubble.id);
    } else {
      groups.set(bubble.regionId, { regionId: bubble.regionId, amount: bubble.amount, ids: [bubble.id] });
    }
  }
  return [...groups.values()];
}
