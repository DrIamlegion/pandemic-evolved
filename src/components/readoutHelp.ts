/** Why each bare percentage exists. One copy for both layouts, so the classic
 *  bar and the theatre cannot drift apart the way their readouts once did. */
export const READOUT_HELP = {
  travel:
    "Travel window: how much air and sea seeding still gets through. Every death narrows it, and it never reopens.",
  alert:
    "Regional alert: average vigilance across the world. It grows with the cure and the death toll, and at high alert clean countries seal their borders.",
  threat: "Threat: extinction risk, read from the share of the world's population already dead.",
  capacity:
    "Research capacity: the world's lab stock. It grows with healthy, wealthy populations and falls as deaths destroy it — the cure slows weeks later.",
} as const;
