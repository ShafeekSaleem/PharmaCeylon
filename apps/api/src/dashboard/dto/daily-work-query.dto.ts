import { Transform, Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Max,
  Min,
} from "class-validator";
import {
  DAILY_WORK_KINDS,
  DAILY_WORK_TASK_STAGES,
  DAILY_WORK_URGENCIES,
  WORK_CATEGORIES_FOR_FILTER,
  DAILY_WORK_SCOPE_BRANCH_IDS_MAX,
  type DailyWorkKind,
  type DailyWorkTaskStage,
  type DailyWorkUrgency,
  type WorkCategory,
  type WorkFilter,
} from "@pharmaceylon/shared";

/** A list param sent comma-separated or repeated (`a,b` or `x=a&x=b`). */
function parseList(value: unknown): string[] | undefined {
  if (value == null || value === "") return undefined;
  if (Array.isArray(value)) return value.map(String);
  return String(value)
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

export class DailyWorkQueryDto {
  @IsOptional()
  @IsIn(["branches"])
  scope?: "branches";

  @IsOptional()
  @Transform(({ value }) => parseList(value))
  @IsUUID("4", { each: true })
  @ArrayMaxSize(DAILY_WORK_SCOPE_BRANCH_IDS_MAX)
  branchIds?: string[];

  /**
   * W11 #145: overview filters, applied on the server (`scope=branches` only; 400 otherwise).
   * Each is a list; a row matches when it is in any listed value.
   */
  @IsOptional()
  @Transform(({ value }) => parseList(value))
  @IsIn(WORK_CATEGORIES_FOR_FILTER, { each: true })
  @ArrayMaxSize(WORK_CATEGORIES_FOR_FILTER.length)
  modules?: WorkCategory[];

  @IsOptional()
  @Transform(({ value }) => parseList(value))
  @IsIn(DAILY_WORK_TASK_STAGES, { each: true })
  @ArrayMaxSize(DAILY_WORK_TASK_STAGES.length)
  stages?: DailyWorkTaskStage[];

  @IsOptional()
  @Transform(({ value }) => parseList(value))
  @IsIn(DAILY_WORK_URGENCIES, { each: true })
  @ArrayMaxSize(DAILY_WORK_URGENCIES.length)
  urgencies?: DailyWorkUrgency[];

  /** Narrow the branch list to overdue tasks and tasks due today. */
  @IsOptional()
  @IsIn(["due"])
  deadline?: "due";

  /** Module pending views narrow the same projection used by the dashboard. */
  @IsOptional()
  @IsIn(DAILY_WORK_KINDS)
  kind?: DailyWorkKind;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;

  @IsOptional()
  @IsIn(["all", "mine", "team", "approvals", "overdue", "counter", "blocked"])
  filter: WorkFilter = "all";

  @IsOptional()
  @IsIn(WORK_CATEGORIES_FOR_FILTER)
  category?: WorkCategory;

  /** W11 #145: `only` lists just the tasks the viewer snoozed (they are left out otherwise). */
  @IsOptional()
  @IsIn(["only"])
  snoozed?: "only";

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  page = 1;
}
