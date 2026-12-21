import { IsNotEmpty, IsString, MaxLength } from "class-validator";

/** `POST /sales/:id/notes`: a note added to a finished sale. */
export class SaleNoteDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  body!: string;
}
