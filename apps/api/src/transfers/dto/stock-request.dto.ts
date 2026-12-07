import { Type } from "class-transformer";
import { IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from "class-validator";
import { STOCK_REQUEST_MAX_QTY, STOCK_REQUEST_TEXT_MAX } from "@pharmaceylon/shared";

export class CreateStockRequestDto {
  /** The branch asked to send. The asking branch is the caller's current branch. */
  @IsUUID()
  fromBranchId!: string;

  @IsUUID()
  productId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(STOCK_REQUEST_MAX_QTY)
  qty!: number;

  @IsOptional()
  @IsDateString()
  neededBy?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(STOCK_REQUEST_TEXT_MAX)
  note?: string | null;
}

export class DeclineStockRequestDto {
  @IsString()
  @MinLength(1)
  @MaxLength(STOCK_REQUEST_TEXT_MAX)
  reason!: string;
}

export class ListStockRequestsQueryDto {
  @IsIn(["in", "out"])
  direction!: "in" | "out";

  /** `open` (default) or `recent`: open ones plus those answered in the last 30 days. */
  @IsOptional()
  @IsIn(["open", "recent"])
  scope?: "open" | "recent";
}
