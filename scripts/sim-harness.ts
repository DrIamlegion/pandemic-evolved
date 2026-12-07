/**
 * Entry for the replay test. Vite bundles this with the app's own resolution
 * rules, because the simulation imports map data through d3-geo/topojson-client
 * and a plain Node import of those would not resolve the same modules the game
 * runs.
 */
export {
  SPEED_MS,
  SPORE_CHARGES,
  buyNode,
  fireSpore,
  governmentResponse,
  popBubble,
  refundFor,
  runCure,
  runOperation,
  sellNode,
  startGame,
  stepDay,
  totals,
} from "../src/game/sim";
export { configOf, readFixture, replayFixture, fixtureSearch } from "../src/game/fixture";
export { INSTITUTION, INSTITUTIONS, INSTITUTION_ORDER, institutionStance } from "../src/game/institutions";
export { NODES, NODE_BY_ID } from "../src/game/evolution";
export { opCost } from "../src/game/ops";
export { CURE } from "../src/game/cure";
export { PRIORITY_CURE, priorityFactor } from "../src/game/sim";
export { dailyLabel, dailyPlan } from "../src/game/daily";
export { geneEffects } from "../src/game/genes";
export { REGIONS as REGIONS_LIST, TOTAL_POP as REGIONS_TOTAL_POP } from "../src/game/regions";
export { scenarioFx } from "../src/game/scenarios";
export { loadProgress, medalCount, medalKey, recordWin } from "../src/game/progress";
export { sitrep } from "../src/game/sitrep";
export { titanDebrief, titanIntercept } from "../src/game/titanBrief";
export { finalActStatus, worldEpilogue } from "../src/game/finalAct";
export { CRISIS_DILEMMAS, nextDilemma, resolveDilemma } from "../src/game/dilemmas";
