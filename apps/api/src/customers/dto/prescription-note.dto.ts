import { Transform } from "class-transformer";
import { IsNotEmpty, IsString, MaxLength } from "class-validator";

/** `POST /prescriptions/:id/notes`: a note for the team. Trimmed before it is checked. */
export class PrescriptionNoteDto {
  @Transform(({ value }) => (typeof value === "string" ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  body!: string;
}
