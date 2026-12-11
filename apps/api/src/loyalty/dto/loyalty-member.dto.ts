import { IsDateString, IsInt, IsOptional, IsString, IsUUID, MaxLength, MinLength } from "class-validator";

export class EnrolMemberDto {
  /** The wording shown to the customer, exactly; it must be the current wording. */
  @IsString()
  @MaxLength(1000)
  consentText!: string;

  /** Where they signed up, from the web. A counter login always uses its own branch. */
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class LeaveProgrammeDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class AdjustPointsDto {
  /** Signed: positive adds points, negative removes them. */
  @IsInt()
  points!: number;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;

  /** Makes a retry safe: the same id posts once. Required unless an Idempotency-Key header is sent. */
  @IsOptional()
  @IsUUID()
  requestId?: string;
}

export class SetTierOverrideDto {
  @IsUUID()
  tierId!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;

  @IsDateString()
  until!: string;
}
