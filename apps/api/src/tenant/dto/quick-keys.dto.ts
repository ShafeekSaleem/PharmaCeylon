import { ArrayMaxSize, IsArray, IsInt, IsUUID, Min } from "class-validator";

/** Up to six products for Ctrl + 1–6, in key order, naming the version the form loaded (0 = never saved). */
export class UpdateQuickKeysDto {
  @IsInt()
  @Min(0)
  expectedVersion!: number;

  @IsArray()
  @ArrayMaxSize(6)
  @IsUUID("all", { each: true })
  productIds!: string[];
}
