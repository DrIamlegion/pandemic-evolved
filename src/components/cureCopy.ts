import type { CureActionId } from "../game/cure";

/**
 * How one response lever is addressed on screen. The simulation owns the cost, the gate and the
 * effect (`cure.ts`); this is only the order the player gives and the line it is billed to, kept in
 * one place so the classic rail and the open layout's strip cannot drift apart.
 */
export const CURE_COPY: Record<CureActionId, { verb: string; name: string; badge: string }> = {
  lab: { verb: "FUND PROTOCOL", name: "FUND THE LABS", badge: "+10 CAPACITY" },
  rollout: { verb: "ROLL OUT DOSES", name: "VACCINATE TARGET", badge: "TARGET REGION" },
  lockdown: { verb: "ENFORCE LOCKDOWN", name: "CLOSE BORDERS", badge: "TARGET REGION" },
};

/** Budgets are printed in millions to one decimal, as the orders are: $6.0M, not $6m. */
export const money = (millions: number) => `$${millions.toFixed(1)}M`;
