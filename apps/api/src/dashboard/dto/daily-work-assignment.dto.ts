import { Type } from "class-transformer";
import { IsInt, IsISO8601, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateIf } from "class-validator";

export class DailyWorkAssignmentDto {
  @ValidateIf((dto: DailyWorkAssignmentDto) => dto.assigneeId !== null)
  @IsUUID("4")
  assigneeId!: string | null;

  /** Phone Work phase 2: one line for the assignee. Ignored when taking the task off. */
  @IsOptional()
  @ValidateIf((dto: DailyWorkAssignmentDto) => dto.note !== null)
  @IsString()
  @MaxLength(200)
  note?: string | null;

  /** Phone Work phase 2: when the manager wants it done (ISO, in the future, at most 60 days). */
  @IsOptional()
  @ValidateIf((dto: DailyWorkAssignmentDto) => dto.dueAt !== null)
  @IsISO8601({ strict: true })
  dueAt?: string | null;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  expectedVersion!: number;
}

export class DailyWorkPriorityDto {
  @ValidateIf((dto: DailyWorkPriorityDto) => dto.level !== null)
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(2)
  level!: 0 | 1 | 2 | null;

  @IsOptional()
  @ValidateIf((dto: DailyWorkPriorityDto) => dto.level !== null)
  @MaxLength(500)
  reason?: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  expectedVersion!: number;
}
/** W11 #145 (decision 7 Dec 2026): ask the branch's owners and managers for help with a task. */
export class DailyWorkEscalateDto {
  @IsString()
  @MaxLength(500)
  reason!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  expectedVersion!: number;
}

/**
 * W11 #145 (decision 7 Dec 2026): hide a task from my own list until `until` (ISO, at most 3 days;
 * a suggestion, at most 7).
 */
export class DailyWorkSnoozeDto {
  @IsISO8601({ strict: true })
  until!: string;
}
