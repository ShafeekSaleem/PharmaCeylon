import { Type } from "class-transformer";
import {
  ArrayMaxSize, IsArray, IsIn, IsNumber, IsOptional, IsUUID, Max, Min, ValidateIf, ValidateNested,
} from "class-validator";

export const PRICE_MAX = 9_999_999;
/** `stock`: every batch held now and every delivery after. `deliveries`: only what arrives next. */
export const PRICE_SCOPES = ["stock", "deliveries"] as const;
export type PriceScope = (typeof PRICE_SCOPES)[number];

export class BranchPriceDto {
  @IsUUID()
  branchId!: string;

  /** Null: the branch goes back to the price for every branch. */
  @ValidateIf((o: BranchPriceDto) => o.sellingPrice !== null)
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: "Enter a price like 120 or 120.50" })
  @Min(0.01, { message: "A price has to be more than zero" })
  @Max(PRICE_MAX)
  sellingPrice!: number | null;
}

export class SetProductPricesDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: "Enter a price like 120 or 120.50" })
  @Min(0.01, { message: "A price has to be more than zero" })
  @Max(PRICE_MAX)
  sellingPrice?: number;

  /** Null clears the NMRA maximum. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: "Enter a price like 120 or 120.50" })
  @Min(0.01, { message: "The maximum has to be more than zero" })
  @Max(PRICE_MAX)
  maxRetailPrice?: number | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => BranchPriceDto)
  branchPrices?: BranchPriceDto[];

  @IsOptional()
  @IsIn(PRICE_SCOPES)
  applyTo?: PriceScope;

  /**
   * Which stock a changed maximum covers. Left out: a first maximum covers the stock held now, a
   * revised one only later deliveries. `stock` corrects a mistyped maximum.
   */
  @IsOptional()
  @IsIn(PRICE_SCOPES)
  maximumAppliesTo?: PriceScope;
}
