import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import {
  WORK_ROUTINE_MONTH_DAY_MAX,
  WORK_TODO_NOTE_MAX,
  WORK_TODO_TITLE_MAX,
} from "@pharmaceylon/shared";

/** Phone Work phase 4: `POST /dashboard/work/todos`. */
export class CreateWorkTodoDto {
  @IsString()
  @MaxLength(WORK_TODO_TITLE_MAX)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(WORK_TODO_NOTE_MAX)
  note?: string;

  /** When it should be done (ISO, in the future, at most 60 days ahead). */
  @IsOptional()
  @IsISO8601({ strict: true })
  dueAt?: string;

  /** Someone else at the branch (owners and managers only). */
  @IsOptional()
  @IsUUID("4")
  assigneeId?: string;
}

/** Phone Work phase 4: `POST /dashboard/work/routines` (owners and managers). */
export class CreateWorkRoutineDto {
  @IsString()
  @MaxLength(WORK_TODO_TITLE_MAX)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(WORK_TODO_NOTE_MAX)
  note?: string;

  @IsOptional()
  @IsUUID("4")
  assigneeId?: string;

  /** ISO days of the week, 1 = Monday. Send these or `monthDay`, not both. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(7)
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(7, { each: true })
  weekdays?: number[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(WORK_ROUTINE_MONTH_DAY_MAX)
  monthDay?: number;
}
