import { IsOptional, IsString, MaxLength } from "class-validator";

/** `POST /sales/:id/receipt-reprints`: a counter printed the receipt again. */
export class ReceiptReprintDto {
  /** The counter's own name for itself, shown in the sale's activity. */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  counterLabel?: string;
}
