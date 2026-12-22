import { Transform } from "class-transformer";
import { IsNotEmpty, IsString, MaxLength } from "class-validator";

/** `POST /sales/:id/notes`: a note added to a finished sale. Trimmed before it is checked. */
export class SaleNoteDto {
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  body!: string;
}
