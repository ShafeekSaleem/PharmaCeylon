import { randomUUID } from "expo-crypto";
import { createIdempotencyKey } from "@pharmaceylon/shared";

/**
 * A mutation key built from the platform's secure random source (React Native has no
 * `crypto.randomUUID`). Keep the key for every retry of the same decision.
 */
export function newIdempotencyKey(scope: string, resourceId: string): string {
  return createIdempotencyKey(scope, resourceId, randomUUID);
}
