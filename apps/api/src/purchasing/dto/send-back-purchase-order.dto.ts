import { Transform } from "class-transformer";
import { IsISO8601, IsNotEmpty, IsOptional, IsString, MaxLength } from "class-validator";

/** Phone Phase 2: the longest question (and answer) a send back carries. */
export const SEND_BACK_TEXT_MAX = 500;

const trim = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value);

/**
 * Phone Phase 2 "Send back with a question": the approver's question (required) and the order
 * as they saw it, refused like Approve if it changed since.
 */
export class SendBackPurchaseOrderDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: "Say what you want to ask" })
  @MaxLength(SEND_BACK_TEXT_MAX)
  question!: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  expectedUpdatedAt?: string;
}

/** Sending a sent back order for approval again, with an optional answer to the question. */
export class ResubmitPurchaseOrderDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(SEND_BACK_TEXT_MAX)
  answer?: string;
}
