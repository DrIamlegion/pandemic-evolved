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
  CARE,
  CULTURE_REFUND,
  FIELD_SAMPLE,
  LAB_PROTOCOL,
  VECTOR_TRAITS,
  alignSequence,
  alignmentPuzzle,
  breachBlocked,
  breachContainment,
  breachTarget,
  buyNode,
  cancelIncubation,
  collectFieldSample,
  markCaseRead,
  incubationDays,
  isLocked,
  refundFor,
  runInfiltration,
  runOperation,
  sellNode,
  startGame,
  startIncubation,
  stepDay,
  survivingCare,
  titrateCulture,
  titrationReading,
  titrationTarget,
} from "../src/game/sim";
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
