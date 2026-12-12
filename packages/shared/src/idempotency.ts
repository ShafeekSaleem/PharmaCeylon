/**
 * Client mutation keys, shared by the web back office and the mobile app (M2 #398 Phase 0).
 * Moved here from `apps/web/src/lib/idempotency.ts`.
 *
 * The API accepts an `Idempotency-Key` header on mutating money paths and checks UUID shape
 * where one is required (payment evidence IDs), so every client builds keys the same way.
 */

/** Formats 16 random bytes as a v4 UUID (sets the version and variant bits). */
export function uuidFromBytes(input: Uint8Array): string {
  if (input.length < 16) throw new RangeError("A UUID needs 16 random bytes");
  const bytes = input.slice(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

type CryptoLike = {
  randomUUID?: () => string;
  getRandomValues?: <T extends Uint8Array>(array: T) => T;
};

/**
 * A random v4 UUID. `crypto.randomUUID` exists only in secure contexts (HTTPS or localhost), so a
 * branch reaching the web over plain HTTP on its LAN builds one from `getRandomValues`, which
 * every browser has. React Native has neither by default, so the mobile app passes its own
 * generator to `createIdempotencyKey` instead of relying on this.
 */
export function randomUuid(): string {
  const source = (globalThis as { crypto?: CryptoLike }).crypto;
  if (typeof source?.randomUUID === "function") return source.randomUUID();
  if (typeof source?.getRandomValues === "function") {
    return uuidFromBytes(source.getRandomValues(new Uint8Array(16)));
  }
  throw new Error("No secure random source: pass a UUID generator to createIdempotencyKey");
}

/**
 * Creates a client mutation key that stays below the API's 128-character limit.
 * Callers must retain the returned value for every retry of the same logical
 * operation and replace it only after that operation succeeds.
 */
export function createIdempotencyKey(
  scope: string,
  resourceId: string,
  uuid: () => string = randomUuid,
): string {
  return `${scope}-${resourceId}-${uuid()}`;
}
