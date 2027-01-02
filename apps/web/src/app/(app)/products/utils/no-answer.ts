import { ApiError } from "@/lib/api-error";

/** The connection dropped, or a gateway gave up waiting: the save may have gone through. */
export function noAnswer(error: unknown): boolean {
  return !(error instanceof ApiError) || [502, 503, 504].includes(error.status);
}
