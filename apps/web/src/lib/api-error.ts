/**
 * The API error contract now lives in `@pharmaceylon/shared` (M2 #398 Phase 0), so the web, the
 * desktop counter and the mobile app read a refusal the same way. This module keeps the web's
 * existing import path.
 */
export {
  ApiError,
  COUNTER_BOUNDARY_MESSAGES,
  counterBoundaryMessage,
  isCounterBoundaryCode,
  parseApiError,
  parseApiErrorBody,
  type CounterBoundaryCode,
} from "@pharmaceylon/shared";
