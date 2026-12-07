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
  DAILY_WORK_SCOPE_BRANCH_IDS_MAX,
  type DailyWorkKind,
  type WorkCategory,
  type WorkFilter,
} from "@pharmaceylon/shared";

function parseBranchIds(value: unknown): string[] | undefined {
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
  @Transform(({ value }) => parseBranchIds(value))
  @IsUUID("4", { each: true })
  @ArrayMaxSize(DAILY_WORK_SCOPE_BRANCH_IDS_MAX)
  branchIds?: string[];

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
  @IsIn([
    "purchasing",
    "transfers",
    "returns",
    "stocktakes",
    "counter",
    "inventory",
    "setup",
  ])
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
