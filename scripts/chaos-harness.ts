/**
 * Entry for the chaos fuzzer. Vite bundles this with the app's own resolution rules, because the
 * simulation pulls in map data through d3-geo/topojson-client and a plain Node import of those would
 * not resolve the same modules the game runs.
 */
export {
  BUBBLE,
  CULTURE_REFUND,
  FIELD_SAMPLE,
  INCUBATOR,
  SPEED_MS,
  buyNode,
  cancelIncubation,
  collectFieldSample,
  expandIncubator,
  fireSpore,
  focusCulture,
  markCaseRead,
  popBubble,
  runCure,
  runOperation,
  sellNode,
  slotCapacity,
  slotCost,
  startGame,
  startIncubation,
  stepDay,
  totals,
} from "../src/game/sim";
export { SAVE_VERSION, deserializeRun, migrateSave, serializeRun } from "../src/game/storage";
export { DIFFICULTIES, NODES, NODE_BY_ID, PATHOGENS, nodeCost } from "../src/game/evolution";
export { REGIONS, REGION_BY_ID, TOTAL_POP } from "../src/game/regions";
export { CURE_ACTIONS } from "../src/game/cure";
export { OPERATIONS, opCost } from "../src/game/ops";
