import {
  SUPPORT_MANAGER_HELD_REASONS,
  type SupportManagerHeldReason,
} from "../../terminals/support-queue-predicates";
import { Type } from "class-transformer";
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from "class-validator";

export class SalesQueuePageDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class ListIncidentNotesQueryDto extends SalesQueuePageDto {
  @IsOptional()
  @IsIn(["open", "held", "reviewed"])
  status?: "open" | "held" | "reviewed";

  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsIn(["receivedAt", "recordedAt"])
  sort?: "receivedAt" | "recordedAt";
}

export class ListPaymentRecoveryQueryDto extends SalesQueuePageDto {
  @IsOptional()
  @IsIn([...SUPPORT_MANAGER_HELD_REASONS])
  heldReason?: SupportManagerHeldReason;

  @IsOptional()
  @IsIn(["receivedAt", "recordedAt"])
  sort?: "receivedAt" | "recordedAt";
}

export class ListCollectedMoneyQueryDto extends SalesQueuePageDto {
  @IsOptional()
  @IsUUID()
  shiftId?: string;

  /** `unresolved` (default) is what still needs a manager; `resolved` is what one has closed. */
  @IsOptional()
  @IsIn(["unresolved", "resolved", "all"])
  status?: "unresolved" | "resolved" | "all";
}

export class ReviewIncidentNoteDto {
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  note!: string;
}

export class ResolveCollectedMoneyDto {
  /** `refunded_to_customer`: refunded on the card machine or provider portal, with its reference.
   * `applied_to_sale`: the customer was charged for this sale after all. */
  @IsIn(["refunded_to_customer", "applied_to_sale"])
  kind!: "refunded_to_customer" | "applied_to_sale";

  @IsString()
  @MinLength(1)
  @MaxLength(500)
  note!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  refundReference?: string;

  @IsOptional()
  @IsUUID()
  saleId?: string;
}