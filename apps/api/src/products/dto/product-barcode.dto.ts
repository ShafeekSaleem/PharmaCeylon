import { Type } from "class-transformer";
import { IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from "class-validator";

export class AddProductBarcodeDto {
  @IsString()
  @MinLength(1, { message: "Scan or type a barcode" })
  @MaxLength(64, { message: "That barcode is too long" })
  code!: string;

  /** Sellable units one scan stands for. 10 for a box of ten strips. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  quantity?: number;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  label?: string | null;

  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;

  /** Another product has this code and the person said to take it from there. */
  @IsOptional()
  @IsBoolean()
  moveHere?: boolean;
}

export class UpdateProductBarcodeDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  quantity?: number;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  label?: string | null;

  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}
