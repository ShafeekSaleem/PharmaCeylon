import { Type } from "class-transformer";
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min,
  ValidateIf, ValidateNested,
} from "class-validator";
import { PRICE_MAX, PRICE_SCOPES, type PriceScope } from "./product-price.dto";

/** One screen of the grid, or one step of a percentage change, in one request. */
export const QUICK_EDIT_MAX_ROWS = 50;

export class QuickEditRowDto {
  @IsUUID()
  productId!: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: "Enter a price like 120 or 120.50" })
  @Min(0.01, { message: "A price has to be more than zero" })
  @Max(PRICE_MAX)
  sellingPrice?: number;

  /** The price on the screen when it was typed over, null for none. A newer price isn't undone. */
  @IsOptional()
  @ValidateIf((row: QuickEditRowDto) => row.priceWas !== null)
  @Type(() => Number)
  @IsNumber()
  priceWas?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "Enter a whole number" })
  @Min(0)
  @Max(1_000_000)
  reorderLevel?: number;

  /** Empty removes the main barcode. */
  @IsOptional()
  @IsString()
  @MaxLength(64, { message: "That barcode is too long" })
  barcode?: string;
}

export class QuickEditDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(QUICK_EDIT_MAX_ROWS)
  @ValidateNested({ each: true })
  @Type(() => QuickEditRowDto)
  rows!: QuickEditRowDto[];

  @IsOptional()
  @IsIn(PRICE_SCOPES)
  applyTo?: PriceScope;

  /** How the prices were worked out, kept in the price history. */
  @IsOptional()
  @IsIn(["quick_edit", "percent"])
  source?: "quick_edit" | "percent";
}

export class MakeBarcodesDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @IsUUID("4", { each: true })
  productIds!: string[];
}

export class UnknownBarcodeDto {
  @IsString()
  @MaxLength(64)
  code!: string;
}
