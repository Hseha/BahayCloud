export { runPreflight, isPreflightPassed, preflightGate, assertPreflightGate } from './gate.js';
export {
  discoverTrackedFiles,
  filterTrackedFiles,
  isDocumentationOnlyPath,
  isThirdPartyDependencyPath,
  normalizeTrackedPath,
  validateTrackedFiles,
} from './discovery.js';
export { runDetectors, PROHIBITED_PATTERN_DETECTORS } from './detectors.js';
