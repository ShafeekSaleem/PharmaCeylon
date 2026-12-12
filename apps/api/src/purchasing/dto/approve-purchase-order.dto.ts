import { IsISO8601, IsOptional } from "class-validator";

/** N1 review S10: the order as the approver saw it. A changed order is refused, not approved. */
export class ApprovePurchaseOrderDto {
  @IsOptional()
  @IsISO8601({ strict: true })
  expectedUpdatedAt?: string;
}
