import { Transform, Type } from "class-transformer";
import { IsString, MaxLength, MinLength, ValidateNested } from "class-validator";
import { ApproverCoSignDto } from "./approver-cosign.dto";

/** `POST /sales/:id/void-approvals`: a manager approves voiding this sale with their till PIN. */
export class SaleVoidApprovalDto {
  /** Why the sale is voided. The signed void must carry exactly this reason. */
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;

  @ValidateNested()
  @Type(() => ApproverCoSignDto)
  coSign!: ApproverCoSignDto;
}
