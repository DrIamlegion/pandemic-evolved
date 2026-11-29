/**
 * Entry for the storage tests. Vite bundles this with the app's resolution rules, the same way the
 * feature harness does, because the storage module reads the trait tables through `evolution.ts`.
 */
export { startGame, stepDay } from "../src/game/sim";
export {
  CAREER_KEY,
  CAREER_VERSION,
  SAVE_KEY,
  SAVE_VERSION,
  clearRun,
  deserializeRun,
  emptyCareer,
  loadCareer,
  loadRun,
  migrateSave,
  outcomeOf,
  parseSeed,
  runSummaryLine,
  saveRun,
  serializeRun,
  tallyRun,
} from "../src/game/storage";
