import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import type { CatalogSource } from "@prisma/client";
import { AddProductBarcodeDto } from "./product-barcode.dto";
import { SetProductPricesDto } from "./product-price.dto";
import { ProductRelationsDto } from "./product-relations.dto";

const CATALOG_SOURCES: CatalogSource[] = ["NMRA", "MANUAL", "SUPPLIER", "CSV_IMPORT", "BARCODE"];

/** Codes added and removed in one edit. Removals happen first, so a code can change its quantity. */
export class EditBarcodesDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID("4", { each: true })
  remove?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => AddProductBarcodeDto)
  add?: AddProductBarcodeDto[];
}

export class UpdateProductDto extends ProductRelationsDto {
  /** Saved with the rest of the edit or not at all. Needs `products.price`. */
  @IsOptional()
  @ValidateNested()
  @Type(() => SetProductPricesDto)
  prices?: SetProductPricesDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => EditBarcodesDto)
  barcodeChanges?: EditBarcodesDto;

  /** How many tablets or capsules one unit holds: 10 in a strip of 10. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  unitHolds?: number | null;

  @IsOptional()
  @IsIn(CATALOG_SOURCES)
  /**
   * @deprecated Provenance, not an attribute. Accepted and ignored — how a record came into
   * the catalog is not something an edit can change.
   */
  source?: CatalogSource;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  barcode?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  name?: string;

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

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  isActive?: boolean;
}
