import { Transform } from "class-transformer";
import { IsOptional, IsString, MaxLength } from "class-validator";

/** The longest reason a rejection keeps (the phone's reason chips plus a short note fit well under it). */
export const REJECT_REASON_MAX = 300;

/**
 * M2 #398 Phase 3: an optional reason on Reject (refunds, purchase orders, transfers), so the
 * person who asked can learn why. Write-offs already take one. Blank is treated as no reason.
 */
export class RejectReasonDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MaxLength(REJECT_REASON_MAX)
  reason?: string;
}

/** The reason to keep, or null when none was given. */
export function rejectReason(dto: RejectReasonDto | undefined | null): string | null {
  const value = dto?.reason?.trim();
  return value ? value : null;
}
