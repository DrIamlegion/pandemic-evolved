/** Why each bare readout exists. One copy for both layouts, so the classic
 *  bar, the rail, and the theatre share the same plain-English explanations. */
export const READOUT_HELP = {
  travel:
    "Travel window: how much air and sea seeding still gets through. Every death narrows it, and it never reopens.",
  alert:
    "Regional alert: average vigilance across the world. It grows with the cure and the death toll, and at high alert clean countries seal their borders.",
  threat: "Threat: extinction risk, read from the share of the world's population already dead.",
  capacity:
    "Research capacity: the world's lab stock. It grows with healthy, wealthy populations and falls as deaths destroy it — the cure slows weeks later.",
  dna:
    "DNA points: earned by spreading into new countries and tapping pulsing helix badges on the map. Spend DNA in the Laboratory to evolve traits.",
  funds:
    "World funds: global response budget earned from healthy economies. Spend it on labs, vaccines, and border lockdowns.",
  infected:
    "Active infections worldwide. Evolve Transmission traits to spread faster by land, flights, and sea ports.",
  dead:
    "Total fatalities. High lethality wins for the pathogen, but killing hosts too early can burn out the outbreak before it spreads.",
  detection:
    "Detection risk: how close the world is to noticing your pathogen. Keep severity low early to spread quietly before cure research begins.",
  cure:
    "Global cure progress: if this reaches 100%, the world wins. Slow it with covert operations, resistance abilities, or severe disruption.",
  infectivity:
    "Infectivity: how quickly cases multiply inside a country and jump to neighbouring regions.",
  severity:
    "Severity: raises public fear and speeds up detection and cure funding, while also generating extra DNA.",
  lethality:
    "Lethality: turns infected hosts into deaths. Best ramped up after your strain has reached most of the world.",
  attention:
    "Global attention: how closely institutions are watching the outbreak. High attention speeds up government countermeasures.",
  immune:
    "Vaccinated / immune share of living people worldwide. Immune populations cannot be reinfected unless a new variant escapes.",
  credits:
    "Operation credits: earned as the outbreak pressures global institutions. Spend credits on covert sabotage once the cure programme starts.",
} as const;
