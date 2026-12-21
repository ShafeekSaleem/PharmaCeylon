import { IsNotEmpty, IsString, MaxLength } from "class-validator";

/** `GET /sales/history/batch-trace`: the batch number as printed on the pack. */
export class BatchTraceQueryDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  batchNo!: string;
}
