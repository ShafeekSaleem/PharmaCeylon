import { Type } from "class-transformer";
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min } from "class-validator";

/** What a held write-off can be corrected to. Increases are never held. */
export const HELD_WRITE_OFF_KINDS = ["damaged", "expired", "lost", "correction"] as const;
export type HeldWriteOffKind = (typeof HELD_WRITE_OFF_KINDS)[number];

/**
 * An approver's correction to a held write-off, pinned to the preview they corrected. Omitted
 * fields keep what was entered. A change to what is written off (`qty`, `kind`,
 * `fromQuarantine`) needs a fresh approval; a note alone does not.
 */
export class CorrectHeldAdjustmentDto {
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @Matches(/^[0-9a-f]{64}$/)
  expectedDigest!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  qty?: number;

  @IsOptional()
  @IsIn(HELD_WRITE_OFF_KINDS)
  kind?: HeldWriteOffKind;

  @IsOptional()
  @IsBoolean()
  fromQuarantine?: boolean;

  /** Empty clears the note (not allowed for a correction, which must say what it is for). */
  @IsOptional()
  @IsString()
  @MaxLength(512, { message: "Keep the note under 512 characters" })
  note?: string;
}
