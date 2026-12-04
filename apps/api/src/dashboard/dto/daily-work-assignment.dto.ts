import { Type } from "class-transformer";
import { IsInt, IsOptional, IsUUID, Max, MaxLength, Min, ValidateIf } from "class-validator";

export class DailyWorkAssignmentDto {
  @ValidateIf((dto: DailyWorkAssignmentDto) => dto.assigneeId !== null)
  @IsUUID("4")
  assigneeId!: string | null;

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