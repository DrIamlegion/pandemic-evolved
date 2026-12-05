/**
 * Entry for the evolution tests. Vite bundles this with the app's resolution
 * rules, the same way the feature harness does, because the simulation pulls in
 * map data through d3-geo/topojson-client.
 */
export {
  CLONE_INFECTIVITY,
  NODES,
  NODE_BY_ID,
  blockedBy,
  complexitySurcharge,
  deriveStats,
  isClosedOn,
  nodeCost,
} from "../src/game/evolution";
export {
  BREACH,
  BUBBLE,
  CARE,
  CULTURE_REFUND,
  FIELD_SAMPLE,
  INCUBATOR,
  LAB_PROTOCOL,
  VECTOR_TRAITS,
  alignSequence,
  alignmentPuzzle,
  benchCulture,
  breachBlocked,
  breachContainment,
  breachTarget,
  buyNode,
  cancelIncubation,
  collectFieldSample,
  expandIncubator,
  focusCulture,
  markCaseRead,
  incubationDays,
  isLocked,
  popBubble,
  refundFor,
  runInfiltration,
  runOperation,
  sellNode,
  slotCapacity,
  slotCost,
  startGame,
  startIncubation,
  stepDay,
  survivingCare,
  titrateCulture,
  titrationReading,
  titrationTarget,
} from "../src/game/sim";
export { deserializeRun, migrateSave, serializeRun } from "../src/game/storage";
export { OPERATIONS, opCost, operationBlocked } from "../src/game/ops";
export { caseFile } from "../src/game/casefile";
export {
  AUDIT_ROSTER,
  FREQUENCIES,
  INFILTRATION,
  PROTOCOL_FOR,
  bandFor,
  infiltrationChallenge,
  infiltrationSolution,
  resolveInfiltration,
} from "../src/game/institutions";
export { SYNERGIES, activeSynergies, synergyOf } from "../src/game/evolution";
export { HEX_H, layoutLattice } from "../src/game/lattice";
