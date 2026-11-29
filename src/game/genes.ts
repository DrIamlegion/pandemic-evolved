import type { DiseaseStats, GeneDef, GeneEffects, GeneId } from "./types";

/** How many genes a run may carry. Plague Inc's five slots, for the same reason:
 *  a choice you cannot exhaust. */
export const GENE_SLOTS = 5;

/**
 * Measured twice. First at the values this shipped with (+8 DNA, +25% DNA income, +1 on each travel
 * stat), where a five-gene loadout made every cell a walkover: normal bacteria 60.3% -> 100%, brutal
 * never below 99.8%. Those effects were 0 to +38 points per gene, so they now aim at 1-3 each, read on
 * westafrica normal bacteria, 200 seeds, precise, against a gene-free 61.5%
 * (`npm run balance:gap -- --pathogens=bacteria --difficulty=normal --origins=westafrica --seeds=200
 * --genes=<id>`):
 *
 *   atp 64.0 (+2.5)        teracyte 63.0 (+1.5)     aerocyte 65.0 (+3.5)    aquacyte 65.0 (+3.5)
 *   cryophile 62.5 (+1.0)  thermophile 65.5 (+4.0)  darwinist / creationist 61.5 (no effect on
 *   bacteria, which do not mutate on their own)
 *
 * Cytochrome and Metabolic are gone rather than rescaled, because neither can be small. DNA income is a
 * cliff: +2% was worth +26 points and +0.2% was worth nothing. Instant bubble collection is a binary
 * that skips the one-day bank delay in `collectDueBubbles`, measured at +9 — it buys timing on every
 * award, and timing is the thing that compounds. A gene on either channel is invisible or decisive; the
 * channel would have to change, not the number.
 *
 * Five small genes still add up: the loadout is +13.2 on normal bacteria, which is why the tables in
 * `scripts/lib/table.mjs` are recorded with it (`REFERENCE_GENES`) and not gene-free.
 *
 * For how this compares with Ndemic's genes (single-digit DNA effects, five slots, unlocked by winning)
 * and with their cost tax, see `docs/plague-inc-reference.md`.
 */
export const GENES: Record<GeneId, GeneDef> = {
  atp: {
    id: "atp",
    name: "ATP Boost",
    category: "dna",
    desc: "+1 DNA at the start. Opens the first minutes of every run.",
  },
  darwinist: {
    id: "darwinist",
    name: "Darwinist",
    category: "mutation",
    desc: "Unstable pathogens mutate 15% more often.",
  },
  creationist: {
    id: "creationist",
    name: "Creationist",
    category: "mutation",
    desc: "No spontaneous mutations. Nothing you did not choose.",
  },
  teracyte: {
    id: "teracyte",
    name: "Teracyte",
    category: "travel",
    desc: "+1 land transmission from the first day.",
  },
  aerocyte: {
    id: "aerocyte",
    name: "Aerocyte",
    category: "travel",
    desc: "+0.1 air transmission. Flights leave sooner.",
  },
  aquacyte: {
    id: "aquacyte",
    name: "Aquacyte",
    category: "travel",
    desc: "+0.1 water transmission. Ports open sooner.",
  },
  cryophile: {
    id: "cryophile",
    name: "Cryophile",
    category: "climate",
    desc: "+0.5 cold resistance, before a single trait is bought.",
  },
  thermophile: {
    id: "thermophile",
    name: "Thermophile",
    category: "climate",
    desc: "+0.1 heat resistance, before a single trait is bought.",
  },
};

export const GENE_ORDER: GeneId[] = [
  "atp",
  "darwinist",
  "creationist",
  "teracyte",
  "aerocyte",
  "aquacyte",
  "cryophile",
  "thermophile",
];

export const GENE_CATEGORY_LABEL: Record<GeneDef["category"], string> = {
  dna: "DNA",
  mutation: "Mutation",
  travel: "Travel",
  climate: "Climate",
};

export function emptyGeneEffects(): GeneEffects {
  return { startDna: 0, mutationMul: 1, land: 0, air: 0, water: 0, cold: 0, heat: 0 };
}

/** What a set of chosen genes does. Unknown or surplus ids are ignored. */
export function geneEffects(ids: readonly string[]): GeneEffects {
  const fx = emptyGeneEffects();
  for (const raw of ids.slice(0, GENE_SLOTS)) {
    const id = raw as GeneId;
    if (!GENES[id]) continue;
    switch (id) {
      case "atp":
        fx.startDna += 1;
        break;
      case "darwinist":
        fx.mutationMul *= 1.15;
        break;
      case "creationist":
        fx.mutationMul = 0;
        break;
      case "teracyte":
        fx.land += 1;
        break;
      case "aerocyte":
        fx.air += 0.1;
        break;
      case "aquacyte":
        fx.water += 0.1;
        break;
      case "cryophile":
        fx.cold += 0.5;
        break;
      case "thermophile":
        fx.heat += 0.1;
        break;
    }
  }
  return fx;
}

/** Base stats plus the genes' passive bonuses. */
export function withGenes(stats: DiseaseStats, fx: GeneEffects): DiseaseStats {
  return {
    ...stats,
    infectivity: stats.infectivity,
    severity: stats.severity,
    land: stats.land + fx.land,
    air: stats.air + fx.air,
    water: stats.water + fx.water,
    cold: stats.cold + fx.cold,
    heat: stats.heat + fx.heat,
  };
}

/** Selecting a gene fills a free slot, or drops it if it is already chosen. */
export function toggleGene(current: readonly GeneId[], id: GeneId): GeneId[] {
  if (current.includes(id)) return current.filter((g) => g !== id);
  if (current.length >= GENE_SLOTS) return [...current];
  return [...current, id];
}
