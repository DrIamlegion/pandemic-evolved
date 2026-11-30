/**
 * The game's own vocabulary, and the one place the bot writes a link.
 *
 * The lists mirror `src/game/evolution.ts` (`PATHOGENS`, `DIFFICULTIES`) and `src/game/regions.ts`
 * (`REGIONS`); the harness compares the region table with that file, because a link naming a region
 * the game does not know fails loudly in `startGame`. The URL is the shape `readFixture` in
 * `src/game/fixture.ts` parses: seed first, then the run's settings, then the day to fast-forward to.
 */

export const PLAY = "https://driamlegion.github.io/pandemic-evolved/";

export const PATHOGENS = [
  { id: "bacteria", name: "Bacteria", emoji: "🦠" },
  { id: "virus", name: "Virus", emoji: "🧬" },
  { id: "fungus", name: "Fungus", emoji: "🍄" },
];

export const DIFFICULTIES = [
  { id: "casual", name: "Casual", emoji: "🧪" },
  { id: "normal", name: "Normal", emoji: "☣️" },
  { id: "brutal", name: "Brutal", emoji: "☠️" },
];

export const REGIONS = [
  { id: "usa", name: "United States" },
  { id: "canada", name: "Canada" },
  { id: "mexico", name: "Mexico" },
  { id: "centam", name: "Central America" },
  { id: "caribbean", name: "Caribbean" },
  { id: "brazil", name: "Brazil" },
  { id: "andes", name: "Andean States" },
  { id: "southcone", name: "Southern Cone" },
  { id: "uk", name: "United Kingdom" },
  { id: "westeurope", name: "Western Europe" },
  { id: "iberia", name: "Iberia" },
  { id: "centraleurope", name: "Central Europe" },
  { id: "balkans", name: "Balkans" },
  { id: "nordics", name: "Nordic Countries" },
  { id: "easterneurope", name: "Eastern Europe" },
  { id: "russia", name: "Russia" },
  { id: "turkey", name: "Turkey & Caucasus" },
  { id: "middleeast", name: "Middle East" },
  { id: "iran", name: "Iran" },
  { id: "centralasia", name: "Central Asia" },
  { id: "pakistan", name: "Pakistan" },
  { id: "india", name: "India" },
  { id: "bangladesh", name: "Bengal & Indochina" },
  { id: "china", name: "China" },
  { id: "seasia", name: "Southeast Asia" },
  { id: "japan", name: "Japan" },
  { id: "koreas", name: "Korean Peninsula" },
  { id: "northafrica", name: "North Africa" },
  { id: "westafrica", name: "West Africa" },
  { id: "centralafrica", name: "Central Africa" },
  { id: "eastafrica", name: "East Africa" },
  { id: "southafrica", name: "Southern Africa" },
  { id: "oceania", name: "Oceania" },
  { id: "greenland", name: "Greenland" },
];

export const PATHOGEN_BY_ID = new Map(PATHOGENS.map((entry) => [entry.id, entry]));
export const DIFFICULTY_BY_ID = new Map(DIFFICULTIES.map((entry) => [entry.id, entry]));
export const REGION_BY_ID = new Map(REGIONS.map((entry) => [entry.id, entry]));

/** The link the game's own share card would write for this run, minus the cosmetic disease name. */
export function buildReplayUrl({ seed, origin, pathogen, difficulty, day }) {
  const params = new URLSearchParams();
  params.set("seed", String(seed));
  if (origin) params.set("origin", origin);
  if (pathogen) params.set("pathogen", pathogen);
  if (difficulty) params.set("difficulty", difficulty);
  if (day !== undefined && day !== null) params.set("day", String(day));
  return `${PLAY}?${params.toString()}`;
}

/** Returns a reason string for a bad value, or null when the run the caller asked for is playable. */
export function checkRun({ seed, origin, pathogen, difficulty, day }) {
  if (!Number.isInteger(seed) || seed < 1 || seed > 2_147_483_647) return "`seed` must be a whole number of 1 or more.";
  if (origin && !REGION_BY_ID.has(origin)) return `\`${origin}\` is not a region the game knows.`;
  if (pathogen && !PATHOGEN_BY_ID.has(pathogen)) return `Unknown pathogen \`${pathogen}\`.`;
  if (difficulty && !DIFFICULTY_BY_ID.has(difficulty)) return `Unknown difficulty \`${difficulty}\`.`;
  if (day !== null && day !== undefined && (!Number.isInteger(day) || day < 0)) return "`day` must be 0 or more.";
  return null;
}
