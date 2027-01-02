import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import type { CatalogSource } from "@prisma/client";
import { AddProductBarcodeDto } from "./product-barcode.dto";
import { PRICE_MAX } from "./product-price.dto";
import { ProductRelationsDto } from "./product-relations.dto";

const CATALOG_SOURCES: CatalogSource[] = ["NMRA", "MANUAL", "SUPPLIER", "CSV_IMPORT", "BARCODE"];

export class CreateProductDto extends ProductRelationsDto {
  /** The shop's own code. Left out or blank: the server makes the next one. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  sku?: string;

  /**
   * Catalog record origin. Defaults to MANUAL — NMRA-specific fields (schedule, regType,
   * dossierNo, registrationNo/Date) are only required/expected when source = NMRA, so retail
   * items (chocolate, diapers, shampoo, …) never need to fake pharmaceutical regulatory data.
   */
  @IsOptional()
  @IsIn(CATALOG_SOURCES)
  /**
   * @deprecated Provenance, not an attribute — the server sets it from the code path that
   * created the record (MANUAL here, NMRA / CSV_IMPORT in the importers). Still accepted so an
   * older client doesn't break, but the value is ignored.
   */
  source?: CatalogSource;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  barcode?: string | null;

  /** More codes for the same product, such as the one on its box. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => AddProductBarcodeDto)
  extraBarcodes?: AddProductBarcodeDto[];

  /** What one unit sells for at every branch. Needs `products.price`. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: "Enter a price like 120 or 120.50" })
  @Min(0.01, { message: "A price has to be more than zero" })
  @Max(PRICE_MAX)
  sellingPrice?: number;

  /** The NMRA maximum retail price of one unit. Needs `products.price`. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: "Enter a price like 120 or 120.50" })
  @Min(0.01)
  @Max(PRICE_MAX)
  maxRetailPrice?: number;

  @IsString()
  @MinLength(1, { message: "Give the product a name" })
  @MaxLength(512)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  brandName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  genericName?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  manufacturer?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  dosageForm?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  strength?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  unit?: string | null;

  /** How many tablets or capsules one unit holds: 10 in a strip of 10. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  unitHolds?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  packSize?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  packType?: string | null;

  /** Units in one purchasing pack — what buying and receiving do their arithmetic with. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  unitsPerPack?: number;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  packLabel?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  storage?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  shelfLife?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  taxCategory?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  imageUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  registrationNo?: string | null;

  @IsOptional()
  @IsDateString()
  registrationDate?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  schedule?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  regType?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  dossierNo?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  countryOfOrigin?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(256)
  localAgent?: string | null;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  isControlled?: boolean;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  requiresPrescription?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  reorderLevel?: number;
}
