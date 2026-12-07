import type {
  Category,
  DifficultyDef,
  DifficultyId,
  DiseaseStats,
  EvolutionNode,
  GameMode,
  PathogenDef,
  PathogenId,
  TaxScope,
} from "./types";

/**
 * A clone culture is a live batch of virions, so it pays the moment it is set: it adds infectivity
 * straight away, like any other trait. A delayed payout was measured and always lost to the trait
 * it displaced — the run is decided in the days the DNA is spent, not in the days it arrives.
 */


export const CLONE_INFECTIVITY = 2;

/**
 * A culture needs days the outbreak does not have on brutal, so the whole line closes there. One
 * rule for the three nodes, spread onto them below, so nothing but the trait data says where and
 * why it is closed.
 */
const CLONE_CLOSURE: Pick<EvolutionNode, "closedOn" | "closedNote"> = {
  closedOn: ["brutal"],
  closedNote: "the cure moves too fast",
};

export const NODES: EvolutionNode[] = [
  // ---------------------------------------------------------------- transmission
  {
    id: "t_air1",
    name: "Air 1",
    category: "transmission",
    tier: 1,
    cost: 8,
    air: 1,
    infectivity: 4,
    desc: "Pathogen travels on airborne droplets. Enables flights between countries.",
  },
  {
    id: "t_air2",
    name: "Air 2",
    category: "transmission",
    tier: 2,
    cost: 15,
    requires: ["t_air1"],
    air: 2,
    infectivity: 7,
    desc: "Fine aerosol dispersal. Aircraft spread becomes far more likely.",
  },
  {
    id: "t_water1",
    name: "Water 1",
    category: "transmission",
    tier: 1,
    cost: 8,
    water: 1,
    infectivity: 4,
    desc: "Survives in drinking water. Opens sea routes between ports.",
  },
  {
    id: "t_water2",
    name: "Water 2",
    category: "transmission",
    tier: 2,
    cost: 15,
    requires: ["t_water1"],
    water: 2,
    infectivity: 7,
    desc: "Stable in salt water. Ships carry the disease almost anywhere.",
  },
  {
    id: "t_rodent",
    name: "Rodent 1",
    category: "transmission",
    tier: 1,
    cost: 7,
    infectivity: 4,
    land: 1,
    desc: "Rats carry the pathogen through cities and along trade roads.",
  },
  {
    id: "t_insect",
    name: "Insect 1",
    category: "transmission",
    tier: 1,
    cost: 9,
    infectivity: 5,
    land: 1,
    desc: "Mosquitoes and flies transmit the disease in warm regions.",
  },
  {
    id: "t_livestock",
    name: "Livestock 1",
    category: "transmission",
    tier: 1,
    cost: 8,
    infectivity: 5,
    land: 1,
    desc: "Jumps between farm animals and their handlers.",
  },
  {
    id: "t_bird",
    name: "Bird 1",
    category: "transmission",
    tier: 2,
    cost: 10,
    requires: ["t_air1"],
    air: 1,
    infectivity: 4,
    desc: "Infected birds follow migration routes across oceans.",
  },
  {
    id: "t_soil",
    name: "Soil-borne",
    category: "transmission",
    tier: 2,
    cost: 12,
    requires: ["t_rodent"],
    land: 1,
    infectivity: 6,
    desc: "Spores persist in soil for years, reinfecting farmland.",
  },
  {
    id: "t_bioaerosol",
    name: "Extreme Bioaerosol",
    category: "transmission",
    tier: 3,
    cost: 22,
    requires: ["t_air2", "t_water2"],
    air: 2,
    water: 1,
    infectivity: 12,
    desc: "The pathogen becomes a global aerosol event. Nothing is contained.",
  },

  // ------------------------------------------------------------------- symptoms
  //
  // The tree is priced with one exchange rate, taken from the measurements rather than picked: a
  // point of severity is worth about 0.29 points of lethality (Pulmonary Fibrosis at 13 severity and
  // 12 lethality lost 23 points of win rate when ablated; at 9/12 it lost 8.5; Total Organ Failure at
  // 20/30 lost 29.5), and infectivity is worth a little on top because it buys reach. Every symptom's
  // severity is now `3.2 + 0.29 * lethality + 0.15 * infectivity`, rounded, which took the plan's
  // total severity from 83 to 55:
  //
  //   fever 6→4  inflammation 9→4  anaemia 5→4  haemophilia 8→6  shock 14→9  coughing 3→4
  //   pneumonia 9→5  fibrosis 9→7  organ failure 20→12
  //
  // Before this, every node past the tier-1 transmitters was a net loss and a bot that bought its
  // traits late beat the bot that bought them the moment DNA landed. After it, `npm run balance:traits`
  // (100 seeds, westafrica) finds eight of the nine earning their keep by 16-31 points on average and
  // Total Organ Failure exactly neutral, which is what a payoff should be. The clock those cheaper
  // symptoms used to slow is now the difficulty's job (`RESEARCH.severity` and `cure.speed` in
  // `sim.ts`), and severity's grip on the world's mood is gone too (see `fearFactor`'s call site):
  // both were timing taxes that punished buying early.
  //
  // What it did to the profile gap, 200 seeds per origin (400 runs a cell), precise / human-limited,
  // with the cure clock fully decoupled from severity (`RESEARCH.severity` 0 in `sim.ts`):
  //
  //   flat stock   normal   bacteria 60.3 / 61.0  virus 60.8 / 55.0  fungus 49.8 / 51.3
  //                brutal   bacteria 94.0 / 97.5  virus 89.8 / 92.8  fungus 96.8 / 90.0
  //
  // The pool of record is `MEASURED` and the targets it is measured against are `TABLE`, both in
  // `scripts/lib/table.mjs`; `npm run balance:walkover -- --fixes=baseline` reprints the level against
  // the target for the origin it runs. Do not restate that shipped table here — it had two stale copies.
  //
  // The rows above are that round's, under the flat stock, where the gaps were +0.8 / -5.8 / +1.5 and
  // +3.5 / +3.0 / -6.8 against +22/+10/+8 when the tree was redesigned. Two levels were then trimmed on
  // their own column's resist (fungus normal 1.19 → 1.205, virus brutal 1.70 → 1.74), which is why what
  // it did to the profile gap was read as normal fungus 56.5 → 49.8 and brutal virus 93.8 → 89.8. The
  // priority cure superseded those gaps: it was re-derived against `TABLE`, so every shipped cell now
  // lands inside 2.0 points of it.
  //
  // Virus was the worst cell and it was reach, not the clock: `PATHOGENS.virus.transmissionCostMul`
  // 1 → 0.9 lets the plan's five transmitters land while the late buyer is still saving, and -11.0
  // becomes -5.8 with the level on the table. The spread multiplier is the other reach axis and does
  // not work (1.15 and 1.22 both stay at -9.0). Fungus on brutal is still out, and the last reach
  // lever left — its spores — is measured and rejected at the trait below: they cost DNA and delay
  // the fill they are supposed to buy, and the charge count is not even the binding constraint. Its
  // last untried axis, the daily bury cap, is measured and rejected at `deathCap` in the brutal block.
  // What the cell actually is: a cure race the late buyer loses by a handful of runs, not a fill race.
  {
    id: "s_nausea",
    name: "Nausea",
    category: "symptom",
    tier: 1,
    cost: 4,
    infectivity: 6,
    severity: 2,
    desc: "Mild stomach upset. Raises fluid transfer between hosts.",
  },
  {
    id: "s_coughing",
    name: "Coughing",
    category: "symptom",
    tier: 1,
    cost: 4,
    infectivity: 7,
    severity: 4,
    desc: "Hosts expel the pathogen with every breath.",
  },
  {
    id: "s_rash",
    name: "Rash",
    category: "symptom",
    tier: 1,
    cost: 4,
    infectivity: 3,
    severity: 5,
    desc: "Visible skin irritation. Adds pressure on clinics.",
  },
  {
    id: "s_fever",
    name: "Fever",
    category: "symptom",
    tier: 1,
    cost: 5,
    infectivity: 4,
    severity: 4,
    desc: "High temperature makes hosts shed more pathogen.",
  },
  {
    id: "s_insomnia",
    name: "Insomnia",
    category: "symptom",
    tier: 1,
    cost: 6,
    infectivity: 2,
    severity: 3,
    drug: 0,
    desc: "Sleepless hosts move around more, but the disease is harder to model.",
  },
  {
    id: "s_anaemia",
    name: "Anaemia",
    category: "symptom",
    tier: 1,
    cost: 6,
    infectivity: 2,
    severity: 4,
    desc: "Weakness and low blood oxygen. Slow, quiet damage.",
  },
  {
    id: "s_vomiting",
    name: "Vomiting",
    category: "symptom",
    tier: 2,
    cost: 8,
    requires: ["s_nausea"],
    infectivity: 9,
    severity: 6,
    desc: "Bodily fluids contaminate everything around the host.",
  },
  {
    id: "s_diarrhoea",
    name: "Diarrhoea",
    category: "symptom",
    tier: 2,
    cost: 8,
    requires: ["s_nausea"],
    infectivity: 8,
    severity: 5,
    desc: "Water sources downstream become infectious.",
  },
  {
    id: "s_pneumonia",
    name: "Pneumonia",
    category: "symptom",
    tier: 2,
    cost: 11,
    requires: ["s_coughing"],
    infectivity: 7,
    severity: 5,
    lethality: 4,
    desc: "Fluid fills the lungs. Productive coughing and a rising death toll.",
  },
  {
    id: "s_sweating",
    name: "Sweating",
    category: "symptom",
    tier: 2,
    cost: 7,
    requires: ["s_rash"],
    infectivity: 8,
    severity: 3,
    desc: "Soaked skin spreads pathogen on every shared surface.",
  },
  {
    id: "s_paranoia",
    name: "Paranoia",
    category: "symptom",
    tier: 2,
    cost: 12,
    requires: ["s_insomnia"],
    infectivity: 3,
    severity: 5,
    drug: 1,
    desc: "Hosts hide their illness and avoid testing. Research slows.",
  },
  {
    id: "s_inflammation",
    name: "Inflammation",
    category: "symptom",
    tier: 2,
    cost: 10,
    requires: ["s_fever"],
    severity: 4,
    lethality: 4,
    desc: "Massive immune response damages healthy tissue.",
  },
  {
    id: "s_haemophilia",
    name: "Haemophilia",
    category: "symptom",
    tier: 2,
    cost: 12,
    requires: ["s_anaemia"],
    severity: 6,
    lethality: 9,
    desc: "Blood stops clotting. Deaths from small injuries become common.",
  },
  {
    id: "s_fibrosis",
    name: "Pulmonary Fibrosis",
    category: "symptom",
    tier: 3,
    cost: 16,
    requires: ["s_pneumonia"],
    // Tree economics (see the note above the symptom list): severity must be worth no more than the
    // lethality and reach it buys, or the last traits of the plan are a liability and buying late
    // pays. Scarred lungs kill; they do not make the world better at studying you.
    severity: 7,
    lethality: 12,
    desc: "Lungs scar over permanently. Suffocation over weeks.",
  },
  {
    id: "s_lesions",
    name: "Skin Lesions",
    category: "symptom",
    tier: 3,
    cost: 13,
    requires: ["s_sweating"],
    infectivity: 5,
    severity: 10,
    desc: "Open wounds weep pathogen and invite secondary infection.",
  },
  {
    id: "s_seizures",
    name: "Seizures",
    category: "symptom",
    tier: 3,
    cost: 16,
    requires: ["s_paranoia"],
    severity: 11,
    lethality: 5,
    desc: "The pathogen targets the brain. Visible, terrifying, noticed.",
  },
  {
    id: "s_shock",
    name: "Haemorrhagic Shock",
    category: "symptom",
    tier: 3,
    cost: 19,
    requires: ["s_inflammation", "s_haemophilia"],
    severity: 9,
    lethality: 20,
    desc: "Systemic bleeding and organ collapse. Hospitals cannot keep up.",
  },
  {
    id: "s_insanity",
    name: "Insanity",
    category: "symptom",
    tier: 4,
    cost: 20,
    requires: ["s_seizures"],
    infectivity: 6,
    severity: 12,
    drug: 2,
    desc: "Infected hosts lose all inhibition and roam freely.",
  },
  {
    id: "s_organfailure",
    name: "Total Organ Failure",
    category: "symptom",
    tier: 4,
    cost: 28,
    requires: ["s_fibrosis", "s_shock"],
    // Tree economics (see the note above the symptom list). Total organ failure is the tree's payoff
    // and it has to read like one: 12 severity for 30 lethality, inside the exchange rate that makes
    // a marginal trait pay for itself.
    severity: 12,
    lethality: 30,
    desc: "Every major organ fails at once. The host dies within days.",
  },

  // ------------------------------------------------------------------ abilities
  {
    id: "a_cold1",
    name: "Cold Resistance 1",
    category: "ability",
    tier: 1,
    cost: 9,
    cold: 1,
    desc: "Pathogen survives freezing air. Spreads better in cold countries.",
  },
  {
    id: "a_cold2",
    name: "Cold Resistance 2",
    category: "ability",
    tier: 2,
    cost: 15,
    requires: ["a_cold1"],
    cold: 1,
    desc: "Antifreeze proteins. Cold climates become a strength.",
  },
  {
    id: "a_heat1",
    name: "Heat Resistance 1",
    category: "ability",
    tier: 1,
    cost: 9,
    heat: 1,
    desc: "Pathogen survives dehydration. Spreads better in hot countries.",
  },
  {
    id: "a_heat2",
    name: "Heat Resistance 2",
    category: "ability",
    tier: 2,
    cost: 15,
    requires: ["a_heat1"],
    heat: 1,
    desc: "Heat-shock proteins. Hot climates become a strength.",
  },
  {
    id: "a_drug1",
    name: "Drug Resistance 1",
    category: "ability",
    tier: 1,
    cost: 11,
    drug: 1,
    desc: "Resists antivirals. Slows the global cure by 12%.",
  },
  {
    id: "a_drug2",
    name: "Drug Resistance 2",
    category: "ability",
    tier: 2,
    cost: 20,
    requires: ["a_drug1"],
    drug: 1,
    desc: "Resists the second-line treatment. Slows the cure further.",
  },
  {
    id: "a_hard1",
    name: "Genetic Hardening 1",
    category: "ability",
    tier: 1,
    cost: 14,
    drug: 1,
    desc: "Rapid gene repair makes the pathogen harder to culture and study.",
  },
  {
    id: "a_hard2",
    name: "Genetic Hardening 2",
    category: "ability",
    tier: 2,
    cost: 21,
    requires: ["a_hard1"],
    drug: 1,
    desc: "The genome becomes almost unreadable to researchers.",
  },
  {
    id: "a_env",
    name: "Environmental Hardening",
    category: "ability",
    tier: 2,
    cost: 17,
    env: 1,
    infectivity: 4,
    desc: "Survives UV, chlorine and dryness. Better spread in every climate.",
  },
  {
    id: "a_biofilm",
    name: "Biofilm",
    category: "ability",
    tier: 2,
    cost: 12,
    drug: 1,
    infectivity: 3,
    desc: "Colonies shield each other. Harder to disinfect, harder to cure.",
  },

  // ---------------------------------------------------- pathogen signature traits
  {
    id: "a_bact_resilience",
    name: "Bacterial Resilience",
    category: "ability",
    tier: 2,
    cost: 14,
    only: "bacteria",
    env: 1,
    drug: 2,
    infectivity: 3,
    desc: "A hardened cell wall: spreads in every climate and gives the cure a harder target.",
  },
  {
    id: "a_viral_instability",
    name: "Viral Instability",
    category: "ability",
    tier: 2,
    cost: 12,
    only: "virus",
    mutation: 1,
    infectivity: 2,
    desc: "Deliberately unstable RNA. Mutations arrive far more often, with the severity they bring.",
  },
  {
    id: "a_fungal_spores",
    name: "Spore Burst",
    category: "ability",
    tier: 2,
    cost: 12,
    only: "fungus",
    air: 1,
    infectivity: 2,
    active: "spores",
    // Measured as a reach lever for the fungus profile gap, and it is not one. The harness had to be
    // taught to use it first (`SPORE_BUILD` and `fireSpores` in scripts/lib/balance.mjs): the bot
    // never bought this line and never fired a charge, which is why moving the charges earlier did
    // nothing at all — every row came back byte-identical. With the trait bought and fired, fungus on
    // normal goes from 40/48 to 0/3 (the 12 DNA and its surcharge delay the fill itself, and the
    // extra regions arrive after the cure is already at 100%) and brutal from 97/93 to 85/81 with its
    // gap unchanged at -4.0. Ten charges instead of six are identical to six on both origins: the
    // cooldown and the number of clean regions left are the binding constraint, not the charge count,
    // so there is no setting of this mechanic that buys reach. The gap on brutal fungus is therefore
    // left as the known property it is (see the symptom note above), not as an untested suspect.
    desc: "Six bursts. Each seeds a random uninfected region, and they cannot be recalled.",
  },

  // ------------------------------------------- deeper transmission ladder
  {
    id: "t_air3",
    name: "Air 3",
    category: "transmission",
    tier: 3,
    cost: 24,
    requires: ["t_air2"],
    air: 2,
    infectivity: 8,
    desc: "Pressurised cabins and ventilation systems become a delivery network.",
  },
  {
    id: "t_water3",
    name: "Water 3",
    category: "transmission",
    tier: 3,
    cost: 24,
    requires: ["t_water2"],
    water: 2,
    infectivity: 8,
    desc: "Sewage, ballast water and desalination plants all carry the pathogen.",
  },

  // --------------------------------------- symptom forks (transmutation)
  // Each fork is final: the two mutations of a symptom cannot coexist, so a
  // symptom line becomes a decision about what the pathogen becomes.
  {
    id: "s_bronchial",
    name: "Bronchial Necrosis",
    category: "symptom",
    tier: 2,
    cost: 12,
    requires: ["s_coughing"],
    excludes: ["s_pneumonia"],
    variant: true,
    infectivity: 4,
    severity: 12,
    lethality: 8,
    desc: "The airways die and slough away. Less contagious than pneumonia, far more final.",
  },
  {
    id: "s_hyperpyrexia",
    name: "Hyperpyrexia",
    category: "symptom",
    tier: 2,
    cost: 11,
    requires: ["s_fever"],
    excludes: ["s_inflammation"],
    variant: true,
    severity: 11,
    lethality: 5,
    desc: "Core temperature past 42°C. Proteins denature and organs cook from inside.",
  },
  {
    id: "s_necrosis",
    name: "Skin Necrosis",
    category: "symptom",
    tier: 3,
    cost: 14,
    requires: ["s_sweating"],
    excludes: ["s_lesions"],
    variant: true,
    infectivity: 5,
    severity: 12,
    lethality: 5,
    desc: "Flesh blackens and separates. Ghastly, infectious, and impossible to hide.",
  },
  {
    id: "s_haemoptysis",
    name: "Haemoptysis",
    category: "symptom",
    tier: 3,
    cost: 14,
    requires: ["s_pneumonia"],
    infectivity: 8,
    severity: 8,
    lethality: 5,
    desc: "Hosts cough blood into the air, carrying a heavier pathogen load with it.",
  },
  {
    id: "s_immune_evasion",
    name: "Immune Evasion",
    category: "symptom",
    tier: 3,
    cost: 16,
    requires: ["s_paranoia", "s_inflammation"],
    detect: 2,
    severity: 3,
    desc: "Antigenic decoys blind the immune response, so the world notices later.",
  },
  {
    id: "s_cytokine_storm",
    name: "Cytokine Storm",
    category: "symptom",
    tier: 4,
    cost: 22,
    requires: ["s_inflammation", "s_shock"],
    severity: 15,
    lethality: 18,
    desc: "The immune system floods the body with its own defences and drowns the host.",
  },
  {
    id: "s_coma",
    name: "Coma",
    category: "symptom",
    tier: 4,
    cost: 18,
    requires: ["s_insomnia", "s_seizures"],
    infectivity: 2,
    severity: 10,
    lethality: 4,
    desc: "Hosts stop moving entirely. Spread slows, but hospitals fill and never empty.",
  },
  {
    id: "s_prion",
    name: "Prion Cascade",
    category: "symptom",
    tier: 5,
    cost: 26,
    requires: ["s_insanity", "s_seizures"],
    infectivity: 3,
    severity: 16,
    lethality: 20,
    desc: "Misfolded proteins seed the brain. There is no recovery, only decline.",
  },
  {
    id: "s_systemic_necrosis",
    name: "Systemic Necrosis",
    category: "symptom",
    tier: 5,
    cost: 28,
    requires: ["s_necrosis", "s_shock"],
    severity: 20,
    lethality: 24,
    desc: "Tissue death spreads through every organ system at once. Nothing survives it.",
  },

  // ------------------------------------------ deeper ability ladders
  {
    id: "a_cold3",
    name: "Cold Resistance 3",
    category: "ability",
    tier: 3,
    cost: 20,
    requires: ["a_cold2"],
    cold: 2,
    desc: "Cryoprotectant coatings. Arctic and alpine populations are no refuge.",
  },
  {
    id: "a_heat3",
    name: "Heat Resistance 3",
    category: "ability",
    tier: 3,
    cost: 20,
    requires: ["a_heat2"],
    heat: 2,
    desc: "The capsid holds together in deserts and at the equator.",
  },
  {
    id: "a_drug3",
    name: "Drug Resistance 3",
    category: "ability",
    tier: 3,
    cost: 26,
    requires: ["a_drug2"],
    drug: 2,
    desc: "Efflux pumps clear every antiviral class the world can produce.",
  },
  {
    id: "a_hard3",
    name: "Genetic Hardening 3",
    category: "ability",
    tier: 3,
    cost: 28,
    requires: ["a_hard2"],
    drug: 2,
    env: 1,
    desc: "Error-correcting replication makes the genome effectively unsequenceable.",
  },
  {
    id: "a_metabolic",
    name: "Metabolic Overdrive",
    category: "ability",
    tier: 3,
    cost: 20,
    requires: ["a_biofilm"],
    dna: 0.25,
    desc: "Feverish replication burns through hosts and yields 25% more DNA from every award.",
  },
  {
    id: "a_camo",
    name: "Antigenic Camouflage",
    category: "ability",
    tier: 3,
    cost: 22,
    requires: ["a_hard1"],
    detect: 2,
    excludes: ["a_biofilm"],
    variant: true,
    desc: "The pathogen wears host proteins as a coat. Detection comes later, but biofilms are lost.",
  },
  {
    id: "a_thermal",
    name: "Thermal Shock",
    category: "ability",
    tier: 3,
    cost: 18,
    requires: ["a_cold1", "a_heat1"],
    env: 1,
    infectivity: 3,
    desc: "Rapid heat-shock cycling shrugs off the swing between climates.",
  },
  {
    id: "a_shift",
    name: "Antigenic Shift",
    category: "ability",
    tier: 4,
    cost: 30,
    requires: ["a_camo", "a_drug2"],
    detect: 3,
    drug: 1,
    desc: "Whole-surface rearrangement makes every existing test and antibody useless.",
  },

  // ------------------------------------------------------------------- cloning
  // Only a virus can be banked in culture: you keep a live copy of the genome and grow it beside
  // the outbreak, then tip it into the same host. Bought like any trait, so it is priced, recorded
  // and replayed like one. Brutal gives a culture no time to grow, so the line carries
  // `CLONE_CLOSURE` and `canBuy` honours `closedOn` rather than knowing about cloning itself.
  {
    id: "c_bank1",
    name: "Clone I",
    category: "cloning",
    tier: 1,
    cost: 4,
    infectivity: CLONE_INFECTIVITY,
    only: "virus",
    ...CLONE_CLOSURE,
    desc: `A dish of cloned virions, grown off the books and released into the host. +${CLONE_INFECTIVITY} infectivity.`,
  },
  {
    id: "c_bank2",
    name: "Clone II",
    category: "cloning",
    tier: 2,
    cost: 5,
    requires: ["c_bank1"],
    infectivity: CLONE_INFECTIVITY,
    only: "virus",
    ...CLONE_CLOSURE,
    desc: `A second incubator, fed from the first and tipping into the same host. +${CLONE_INFECTIVITY} infectivity.`,
  },
  {
    id: "c_bank3",
    name: "Clone III",
    category: "cloning",
    tier: 3,
    cost: 6,
    requires: ["c_bank2"],
    infectivity: CLONE_INFECTIVITY,
    only: "virus",
    ...CLONE_CLOSURE,
    desc: `A bench-scale production line feeding the same infection. +${CLONE_INFECTIVITY} infectivity.`,
  },

  // ------------------------------------------------- vaccine infiltration
  // The other way to fight a cure: not outrun it, but get into the programme that makes it. The
  // branch is its own section (`vaccine`) so the laboratory can read it as one ladder, and it
  // corrupts what the world already built — the rollout's cold chain, the antigen the labs
  // chase, the lot that leaves the plant — instead of adding a stat to the strain. Every node is
  // `manual`: the clock in a cure run buys reach and lethality, never this, so the measured cure
  // table is a table of the disease the world actually faces. Numbers are the branch's own dial,
  // chosen for the player's chair: a third of the rollout's conversions lost, a quarter of the lab
  // stock wasted, and one contaminated lot that hands five million protected people back to the
  // outbreak.
  {
    id: "n_vacc1",
    name: "Cold-Chain Drift",
    category: "vaccine",
    tier: 1,
    cost: 12,
    requiresAny: ["t_air1", "t_water1", "t_rodent", "t_insect", "t_livestock", "a_drug1"],
    vaccineSlow: 0.35,
    manual: true,
    desc: "The strain rides the vaccine's own logistics: lots arrive warm, the queue moves, and 35% of the people the rollout would have protected stay susceptible. Only where the outbreak is already active — there is nothing to drift into a country that has no cases.",
  },
  {
    id: "n_vacc2",
    name: "Antigenic Mimicry",
    category: "vaccine",
    tier: 2,
    cost: 20,
    requires: ["n_vacc1"],
    researchDrain: 0.25,
    manual: true,
    desc: "The strain wears the vaccine's own antigen, so every assay built to find it confirms the wrong thing. The world's research capacity counts for 25% less, and it needs a quarter more labs for the same progress.",
  },
  {
    id: "n_vacc3",
    name: "Batch Contamination",
    category: "vaccine",
    tier: 3,
    cost: 34,
    requires: ["n_vacc2"],
    shock: "contamination",
    manual: true,
    desc: "One contaminated lot leaves the plant and goes into the queues: 15% of the world's immunity falls ill again in a single day, and the lab and the regulator start asking who signed the release. A one-time shock, paid for once.",
  },
];

/** The cloning line, in order. The bench reads the first unbought one as its next job. */
export const CLONE_IDS = ["c_bank1", "c_bank2", "c_bank3"] as const;
const CLONE_SET = new Set<string>(CLONE_IDS);

export const NODE_BY_ID: Record<string, EvolutionNode> = Object.fromEntries(
  NODES.map((n) => [n.id, n]),
);

export const CATEGORY_LABEL: Record<Category, string> = {
  transmission: "Transmission",
  symptom: "Symptoms",
  ability: "Abilities",
  cloning: "Cloning",
  vaccine: "Vaccine Infiltration",
};

export const PATHOGENS: Record<PathogenId, PathogenDef> = {
  bacteria: {
    id: "bacteria",
    name: "Bacteria",
    tagline: "Stable · adaptable",
    description:
      "Easy to control. Cheap to evolve and steady on the map — the classic way to learn the world.",
    color: "#5b9e7f",
    infectivity: 3,
    spreadMul: 1,
    dnaMul: 1.3,
    mutationDays: 0,
    transmissionCostMul: 1,
    winTitle: "The last cell divides",
  },
  virus: {
    id: "virus",
    name: "Virus",
    tagline: "Unstable · fast",
    description:
      "Mutates on its own, gifting symptoms you did not choose — and the severity that comes with them.",
    color: "#e0a06a",
    infectivity: 4,
    spreadMul: 1.12,
    dnaMul: 1.1,
    mutationDays: 15,
    // Reach, as timing rather than speed. The virus cell on normal was the profile gap's worst home
    // (-11.0 at 200 seeds per origin): the bot that buys its traits late loses there, and the reason
    // is not how fast a region fills but when the reach arrives. `spreadMul` is the level knob — it
    // barely moved the gap (1.12 → 1.15 → 1.22 stayed at -9.0) and cost brutal virus 6 points of lead
    // (+7.0, p=0.04). What moves it is the price of reach: at 0.9 the plan's five transmitters land
    // while the late buyer is still saving, and the gap goes -11.0 → +4.0 with the level held at
    // 57/61 against the table's 59.0 (100 seeds, westafrica; `npm run balance:walkover --
    // --fixes=vtr90,vtr82,vsp122`). Cheaper still (0.82) holds the gap (+2.0) but drops the level to
    // 47 and pushes brutal virus to 98/99. Pooled over both origins at 200 seeds (400 runs a cell)
    // 0.9 lands 60.8 precise / 55.0 human-limited: -5.8, down from -11.0, with the level on the table.
    transmissionCostMul: 0.9,
    winTitle: "The world goes quiet",
  },
  fungus: {
    id: "fungus",
    name: "Fungus",
    tagline: "Slow · airborne",
    description:
      "Slow to take hold, but once it does it gets everywhere, and spores take to the air cheaply. Play the long, quiet game.",
    color: "#9a8fc0",
    // Lowest infectivity in the game, so it never starts quickly — but it keeps spreading where it
    // has landed far longer than the others. Without that reach it plateaued around 93% dead and
    // was cured every single run; with 1.35 it wins half of normal, but also 97–98% of brutal,
    // where the death-capped grind rewards whichever pathogen fills every region — a walkover.
    //
    // 1.30 is the last value before that curve steps. Fungus against bacteria on brutal, pooled
    // over 200 seeds on westafrica and usa: 93% vs 91% at 1.30 (+2.5 pt, p=0.19), 94% at 1.31
    // (+3.3 pt, p=0.08), 97% at 1.32 (+6.0 pt, p<0.001), 95% at 1.33 (+4.0 pt, p=0.03), 97% at
    // 1.35 (+6.5 pt, p<0.001). Normal climbs with the same values, 36% → 40% → 47% → 47% → 52%
    // (virus 52–59%, bacteria 80–82%), because both modes reward filling every region: any value
    // that lifts normal past 40% lifts brutal into a significant lead too. So 1.32 and 1.33 are
    // out, and 1.31 — which does clear the bar — buys nothing measurable over 1.30 (36% → 40%,
    // p=0.31) while sitting one step from the cliff. The tie goes to the value already here.
    //
    // Reproduce with `npm run balance:spread -- --seeds=200 --difficulty=normal,brutal
    // --values=1.3,1.31,1.32,1.33,1.35 --origin=westafrica` (and usa). That sweep also
    // records why lowering brutal's late breakdown or raising base infectivity does not fix
    // brutal: both move the same axis and widen it.
    //
    // Reach was the last thing tried against the fungus profile gap, since with the clock fixed the
    // late buyer's loss could only be reach. It is not reach either. Below 1.30 the gap barely moves
    // and the level falls off a cliff: 1.28 holds brutal at -6.3 (against -6.8) while taking normal
    // from 56.5 to 47.5, and 1.26 puts normal at 36%. Cheaper transmission is not available to fungus
    // at all — its plan front-loads it, so 0.72 of the cost takes normal to 0-3% and 0.64 to 1-3% —
    // and a point of innate infectivity (2 → 3) lifts both cells instead of separating them: with the
    // shipped clock, the reference genes and both origins, `precise` goes 53.8 → 62.3 on normal and
    // 94.5 → 96.3 on brutal, while the gap against cadence goes -0.8 (p=0.87) → -6.5 (p=0.03) on normal
    // and stays -6.5 on brutal. The flat-clock reading that brutal fell six points is dead — the cure
    // brake took that column's headroom — so the point buys overshoot on normal and a walkover on
    // brutal. Reproduce with `npm run balance:gap -- --difficulty=normal,brutal --pathogens=fungus
    // --origins=westafrica,usa --seeds=200 --genes=atp,teracyte,aerocyte,aquacyte --infectivity=3`.
    // Its second gap is where its spores are: fill is all fungus has to win with, which is exactly the
    // axis a late buyer is behind on.
    //
    // Innate lethality is the obvious other axis, and it is measured too — `npm run
    // balance:lethality`. It cannot decouple the modes either: a lost normal run ends at 94.3–94.4%
    // dead on both origins, six tenths of a point under the 95% win line, so the run is decided at
    // the wire and the smallest kill rate that finishes those losses finishes brutal's as well. One
    // tenth of a point of base lethality already puts fungus at 96.3% on brutal against bacteria's
    // 90.8% (+5.5 pt, p=0.002) while normal only moves 36% → 39.8% (p=0.27); a quarter point lifts
    // normal to 46% and brutal to +6.0 pt (p<0.001), the same lead that ruled out reach 1.32.
    // Brutal has seven points of headroom and normal needs twenty, so the pathogen carries no innate
    // lethality — the sweep injects the value into the derived stat instead of leaving a field here
    // that every pathogen would set to the same zero.
    //
    // The cure side is where the balance was finally corrected, and not here: `CARE` in sim.ts fades
    // a region's treatment as its dead pile up, which takes fungus on normal from 36% to 49% (virus
    // 59%, bacteria 88%) while brutal stays a coin flip against bacteria (+3.3 pt, p=0.07). Nothing
    // is left in this table for it, because the mechanism is not about the pathogen at all — it is
    // about the world that pathogen leaves behind. Reproduce with `npm run balance:care`.
    infectivity: 2,
    spreadMul: 1.3,
    dnaMul: 1,
    mutationDays: 0,
    transmissionCostMul: 0.8,
    winTitle: "The spores settle",
  },
};

export const DIFFICULTIES: Record<DifficultyId, DifficultyDef> = {
  casual: {
    id: "casual",
    name: "Casual",
    blurb: "Cure research runs 30% slower.",
    // The world's easy chair (`CURE_WORLD.response`: casual → normal): the outbreak keeps casual's
    // pace, but the response reacts on normal's schedule.
    cureBlurb:
      "The world's easy chair: the outbreak keeps its casual pace, but the response reacts on normal's schedule — the days you need to act at all.",
    cure: { speed: 0.7, ramp: 1 },
    detection: 1.35,
    collapse: { rescue: 1, capacity: 1 },
    deathCap: 0,
    cureResist: {},
    spread: { base: 1, late: 1 },
  },
  normal: {
    id: "normal",
    name: "Normal",
    blurb: "The intended outbreak.",
    cureBlurb:
      "The intended response: the outbreak and the programme run at the same pace, and what you fund decides the race.",
    // The cure clock, which is now the whole clock (`RESEARCH.severity` is 0), calibrated with
    // `cureResist` below at 200 seeds per origin.
    cure: { speed: 4.85, ramp: 1 },
    detection: 1,
    collapse: { rescue: 1, capacity: 1 },
    deathCap: 0,
    // The clock is the difficulty's job (`RESEARCH.severity` in `sim.ts` is 0), so it is set here and
    // trimmed per pathogen: three pathogens cannot be held at three different win rates by one shared
    // speed, and the curve is steep enough that each column has its own step. Measured at 200 seeds on
    // both origins (400 runs a cell) on the flat stock: bacteria 60.3%, virus 60.8%, fungus 49.8%
    // precise, against the table this game had before the tree redesign (63.5 / 59.0 / 48.8). The
    // fungus column was trimmed
    // to that table last (1.19 → 1.205, level 56.5 → 49.8) and its profile gap stayed inside ±3
    // (-0.8 → +1.5).
    //
    // The virus column had a dead spot: 1.44, 1.50 and 1.52 all land on 70-71% because the mutation
    // it gifts hands the strain severity the build never bought, so the cure is decided before the
    // resist matters. Bracketed wide it moves hard — 1.2 gives 87%, 1.68 gives 58.8%, 1.8 gives 46%,
    // 2.4 gives 5% — so the fix was to jump the plateau, not to tune inside it.
    cureResist: { bacteria: 1.32, virus: 2.62, fungus: 1.205 },
    spread: { base: 1, late: 1 },
  },
  brutal: {
    id: "brutal",
    name: "Brutal",
    blurb: "Cure research runs 73% faster and detection comes sooner; the world can only bury 1% of its people a day, so the die-off becomes a quota, and as the cure closes in the last precautions break down.",
    // The hard chair (`CURE_WORLD.response`: brutal → casual, lifted by `labsToOwn` funded labs): the
    // outbreak keeps brutal's aggression while the world's own programme starts at casual's rate.
    cureBlurb:
      "The hard chair: the outbreak keeps brutal's aggression, but the world's own programme runs at casual's rate until your labs close the gap.",
    // `ramp` is how fast the programme accelerates once it is running, so a lower ramp is time the late
    // buyer still has at the end — the one knob that could move the fungus gap without touching the
    // disease. Measured on 400 runs a cell (200 seeds, both origins), brutal fungus, level in points
    // against the table's 94.8:
    //   ramp 1.5         precise 99.0 / human-limited 96.5   gap -2.5   level +4.2
    //   ramp 1.6                 98.0 /             94.3        -3.8        +3.2
    //   ramp 1.8 (ships)         96.8 /             90.0        -6.8        +2.0
    //   ramp 1.9                 95.5 /             86.5        -9.0        +0.7
    // The gap and the level move together, in opposite directions: every setting that brings the gap
    // inside ±3 lifts the cell off its table, and 1.5 lifts the rest of brutal with it (bacteria 94.0 →
    // 99.5, virus 89.8 → 98.0 — three walkovers). A ramp cannot buy the gap without buying wins for the
    // slow profile too, so 1.8 stays and the fungus gap is the known property recorded above.
    cure: { speed: 8.4, ramp: 1.8 },
    detection: 0.75,
    collapse: { rescue: 0.3, capacity: 0.85 },
    // The daily bury cap is brutal's real ceiling — every lost run ends at 94.3-95.0% dead, so it
    // decides which profile wins the fill race. It was the last axis tried on the fungus gap and it is
    // a difficulty constant, not a fungus lever, measured at 200 seeds per origin (400 runs a cell):
    // raising it hands the race to both profiles and leaves fungus exactly where it was (human-limited
    // 90.0% at 0.008, 0.010, 0.012 and 0.014 alike, while bacteria climbs 94.0 → 98.5 and virus
    // 89.8 → 97.5 at 0.012, both ~99 at 0.014), and lowering it is the one setting that narrows the
    // fungus gap at all (−6.8 → −4.3) by dragging bacteria to 68.5 and virus to 54.5. Fungus's losing
    // runs are decided by the cure, not by how fast the world can bury, so nothing here ships.
    deathCap: 0.01,
    // Calibrated the same way, at 200 seeds per origin (400 runs a cell): bacteria 94.0%, virus
    // 89.8%, fungus 96.8% precise against 91.5 / 88.5 / 94.8. Virus was the last column trimmed and
    // it is the one where level and gap fight: measured on 400 runs a point, its resist walks the
    // level down and the gap up — 1.70: 93.8% / +0.8, 1.72: 92.8% / +1.5, 1.74: 89.8% / +3.0, 1.75:
    // 87.8% / +3.8, 1.78: 85.8% / +3.8. 1.74 is where the level is as close as the gap allows: 1.25
    // points above the table with the gap exactly on the ±3 line, +2.5 west and +3.5 east and neither
    // significant (p=0.39 / 0.20).
    //
    // "88.5 with the gap inside ±3" was then searched for and is not reachable with a constant. Five
    // families at 200 seeds per origin (400 runs a cell), each at the resist where its level lands,
    // level / gap against the table's 88.5:
    //   cureResist.virus 1.75            87.8 / +3.8
    //   cure.speed 8.2 at 1.70           95.3 / +0.5   (bacteria 95.3 / +2.8, fungus 97.8 / -4.8)
    //   detection 0.72 at 1.72           92.0 / +1.5   (bacteria gap +3.5, fungus unchanged)
    //   mutationDays 14 at 1.74          94.5 / +1.5   (13: 96.0 / +2.5, 12: 98.5 / +1.3)
    //   collapse.rescue 0.35 at 1.74     74.0 / +7.8   (0.38 at 1.72: 64.5 / +6.0)
    //   spreadMul 1.08                   84.8 / +6.0   (1.05: 79.0 / +6.5, 1.02: 74.3 / +10.5)
    // Every row that reaches the level pays gap and every row that buys gap pays level: at 88.5 the
    // best gap on any family is about +3.5 (interpolating 1.74 → 1.75), and the resist ladder is the
    // most gap-efficient lever at every level it was compared at (at 94.5 the resist gives +0.8 where
    // mutation gives +1.5; at 84.8 the resist gives about +3.9 where spread gives +6.0). The cause is
    // the cell, not the lever: here the gap is a function of the level — the tighter the cure race,
    // the more the late buyer's quiet cure is worth — which is also why brutal fungus reads the mirror
    // image (-6.8 at 96.8). Reverting to 1.70 honors the gap (+0.8) but puts the level at 93.8%, 5.3
    // above its table and in the band where the other two brutal columns already sit (94.0 / 96.8), so
    // the trim stays. Reproduce with `npm run balance:walkover -- --seeds=200 --difficulty=brutal
    // --fixes=bv175,sv82,dv72,mu14,rv35,vsp108`.
    cureResist: { virus: 1.74, bacteria: 1.27, fungus: 1.21 },
    // Every attempt to pull the table down at once cost more than it bought — 1.34 / 1.88 / 1.21 took
    // bacteria to 80.8% and virus to 69.5% and widened both gaps to +12.2 / +9.0 — so each column is
    // trimmed on its own resist or not at all.
    spread: { base: 1.05, late: 3.0 },
  },
};

export const EMPTY_STATS: DiseaseStats = {
  infectivity: 0,
  severity: 0,
  lethality: 0,
  air: 0,
  water: 0,
  land: 0,
  cold: 0,
  heat: 0,
  drug: 0,
  env: 0,
  vaccine: 0,
  research: 0,
  mutation: 0,
  detect: 0,
  dna: 0,
};

/**
 * Genome complexity: every trait already evolved makes the next one dearer.
 * This is the rule that stops a run from simply buying the whole tree — the more
 * specialised the pathogen becomes, the more each further change costs.
 * Virus pays the most because an unstable genome is expensive to steer.
 *
 * The same rule exists in Plague Inc: Evolved at +1 per trait, but scoped to the
 * section the trait belongs to and removable with a Stasis gene at the price of
 * infectivity; ours is global and not purchasable. The two scales and what they
 * imply are compared in `docs/plague-inc-reference.md`.
 *
 * `scope` is that geometry difference as a switch, so the sweeps can price the same
 * plan both ways. Measured, the scope is a difficulty lever, not a waiting lever:
 * `npm run balance:gap -- --difficulty=normal,brutal --origins=westafrica,usa
 * --seeds=200 --tax=global,section` cuts a 22-trait build's tax from 139/231/176 to
 * 45/74/58 and lifts five of six cells to 100%, which erases the cadence's value
 * instead of testing it. The scope is an arm, nothing ships from it.
 */
export const COMPLEXITY_PER_TRAIT: Record<PathogenId, number> = {
  bacteria: 0.6,
  virus: 1,
  fungus: 0.75,
};

export function complexitySurcharge(
  purchased: Record<string, true>,
  pathogen: PathogenId,
  scope: TaxScope = "global",
  /** The section being priced; only read when `scope` is "section". */
  section?: Category,
): number {
  // Cultures are lab stock, not genome: a dish in the incubator does not make the strain itself
  // harder to steer, so it must not raise the price of every trait still to come.
  const traits = Object.keys(purchased).filter((id) => {
    if (CLONE_SET.has(id)) return false;
    if (scope === "global") return true;
    return NODE_BY_ID[id]?.category === section;
  }).length;
  return Math.round(traits * COMPLEXITY_PER_TRAIT[pathogen]);
}

/** What a trait costs right now: base price plus the genome-complexity surcharge. */
export function nodeCost(
  node: EvolutionNode,
  pathogen: PathogenId,
  purchased: Record<string, true> = {},
  scope: TaxScope = "global",
): number {
  const mul = node.category === "transmission" ? PATHOGENS[pathogen].transmissionCostMul : 1;
  return Math.round(node.cost * mul) + complexitySurcharge(purchased, pathogen, scope, node.category);
}

/**
 * Whether the run has time for this trait at all. A culture has to grow before it pays, and brutal
 * does not leave the days for it; the fact lives on the trait, so nothing in the simulation has to
 * know that cloning is the one line that closes.
 */
export function isClosedOn(node: EvolutionNode, difficulty: DifficultyId): boolean {
  return (node.closedOn ?? []).includes(difficulty);
}

/**
 * The traits that rule this one out — either it names them, or they name it.
 * Purchasing any of them is final: transmutation forks are one-way.
 */
export function blockedBy(node: EvolutionNode, purchased: Record<string, true>): string[] {
  const blockers: string[] = [];
  for (const id of node.excludes ?? []) if (purchased[id]) blockers.push(id);
  for (const other of NODES) {
    if (purchased[other.id] && (other.excludes ?? []).includes(node.id)) blockers.push(other.id);
  }
  return blockers;
}

export function deriveStats(
  purchased: Record<string, true>,
  pathogen: PathogenId,
): DiseaseStats {
  const stats: DiseaseStats = { ...EMPTY_STATS, infectivity: PATHOGENS[pathogen].infectivity };
  for (const id of Object.keys(purchased)) {
    const node = NODE_BY_ID[id];
    if (!node) continue;
    stats.infectivity += node.infectivity ?? 0;
    stats.severity += node.severity ?? 0;
    stats.lethality += node.lethality ?? 0;
    stats.air += node.air ?? 0;
    stats.water += node.water ?? 0;
    stats.land += node.land ?? 0;
    stats.cold += node.cold ?? 0;
    stats.heat += node.heat ?? 0;
    stats.drug += node.drug ?? 0;
    stats.env += node.env ?? 0;
    stats.vaccine += node.vaccineSlow ?? 0;
    stats.research += node.researchDrain ?? 0;
    stats.mutation += node.mutation ?? 0;
    stats.detect += node.detect ?? 0;
    stats.dna += node.dna ?? 0;
  }
  return stats;
}

/**
 * Genetic synergies: two traits that do more together than the sum of their own lines. A pair only
 * counts once both halves were **grown in the player's own culture** (`st.incubated`), which is why
 * the calibrated sweeps — instant `buyNode`, no cultures — read exactly the numbers the gate was
 * measured on. Every bonus is in the same units the traits use: points of infectivity, severity and
 * lethality, and fractions for the vaccine and research dials.
 */
export interface Synergy {
  id: string;
  name: string;
  /** The two halves, in `NODE_BY_ID` terms. */
  a: string;
  b: string;
  infectivity?: number;
  severity?: number;
  lethality?: number;
  air?: number;
  water?: number;
  /** Share of the rollout the pair keeps from protecting people. */
  vaccine?: number;
  /** Share of the world's research capacity the pair wastes. */
  research?: number;
  /** What the pair buys, in one line and the run's own numbers. */
  line: string;
}

export const SYNERGIES: Synergy[] = [
  {
    id: "aerosol",
    name: "Aerosol Vector",
    a: "t_air2",
    b: "s_coughing",
    infectivity: 2,
    air: 1,
    line: "+2 infectivity, +1 air: the cough rides the fine aerosol.",
  },
  {
    id: "hydro",
    name: "Hydro-Contamination",
    a: "t_water2",
    b: "s_diarrhoea",
    infectivity: 2,
    water: 1,
    line: "+2 infectivity, +1 water: the gut sheds into the supply.",
  },
  {
    id: "mutagen",
    name: "Mutagenic Shield",
    a: "a_drug1",
    b: "a_hard1",
    severity: 1,
    vaccine: 0.06,
    line: "+1 severity, +6% rollout lost: the hardened genome shrugs off the first-line dose.",
  },
  {
    id: "sterile",
    name: "Sterile Vector",
    a: "t_insect",
    b: "s_anaemia",
    infectivity: 1,
    lethality: 1,
    line: "+1 infectivity, +1 lethality: the vector feeds while the blood fails.",
  },
  {
    id: "avian",
    name: "Avian Pulmonary Load",
    a: "t_bird",
    b: "s_pneumonia",
    severity: 2,
    air: 1,
    line: "+2 severity, +1 air: the flock carries it straight into the lungs.",
  },
  {
    id: "necrotic",
    name: "Necrotic Interface",
    // Paired with Haemophilia rather than Skin Lesions: `s_necrosis` excludes `s_lesions` on a
    // one-way fork, so pairing the two made this synergy impossible to unlock.
    a: "s_haemophilia",
    b: "s_necrosis",
    severity: 2,
    lethality: 1,
    line: "+2 severity, +1 lethality: open tissue that never closes.",
  },
  {
    id: "coldchain",
    name: "Cold-Chain Escape",
    a: "n_vacc1",
    b: "a_drug2",
    vaccine: 0.1,
    line: "+10% rollout lost: the warm lots and the second-line dose fail together.",
  },
  {
    id: "mimicry",
    name: "Antigenic Smokescreen",
    a: "n_vacc2",
    b: "s_immune_evasion",
    research: 0.1,
    vaccine: 0.05,
    line: "+10% research wasted, +5% rollout lost: every assay confirms the wrong strain.",
  },
];

/** Every pair this trait is one half of — what the dossier's SYNERGY LINK section lists. */
export function synergyOf(nodeId: string): Synergy[] {
  return SYNERGIES.filter((s) => s.a === nodeId || s.b === nodeId);
}

/**
 * The pairs currently live: both halves owned, both grown, and the run on the pathogen's own chair.
 * The cure chair plays the world, so a synergy of the strain is not its reading.
 */
export function activeSynergies(
  purchased: Record<string, true>,
  incubated: Record<string, true>,
  mode: GameMode,
): Synergy[] {
  if (mode !== "pathogen") return [];
  return SYNERGIES.filter(
    (s) => purchased[s.a] && purchased[s.b] && incubated[s.a] && incubated[s.b],
  );
}
