/**
 * Mutation keys now live in `@pharmaceylon/shared` (M2 #398 Phase 0), so the web and the mobile
 * app build them the same way. This module keeps the web's existing import path.
 */
export { createIdempotencyKey, randomUuid } from "@pharmaceylon/shared";
