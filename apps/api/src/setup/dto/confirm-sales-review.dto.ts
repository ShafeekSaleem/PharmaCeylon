import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn } from "class-validator";
import {
  SALES_REVIEW_SECTIONS,
  type SalesReviewSectionKey,
} from "@pharmaceylon/shared";

export class ConfirmSalesReviewDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(SALES_REVIEW_SECTIONS.length)
  @IsIn(SALES_REVIEW_SECTIONS, { each: true })
  sections!: SalesReviewSectionKey[];
}
