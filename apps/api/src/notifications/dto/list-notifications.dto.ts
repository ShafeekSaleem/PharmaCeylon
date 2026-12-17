import { NotificationCategory } from "@prisma/client";
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import { Type } from "class-transformer";

/**
 * Phone Alerts (17 Dec 2026): `exclude` leaves out the notices that stand for a Daily work task
 * (`operational:<branch>:work:…`), because the phone shows those on its Work list instead.
 */
export const NOTIFICATION_TASK_FILTERS = ["include", "exclude"] as const;
export type NotificationTaskFilter = (typeof NOTIFICATION_TASK_FILTERS)[number];

export class UnreadCountDto {
  @IsOptional()
  @IsIn(NOTIFICATION_TASK_FILTERS)
  tasks?: NotificationTaskFilter;
}

export class ListNotificationsDto {
  @IsOptional()
  @IsIn(NOTIFICATION_TASK_FILTERS)
  tasks?: NotificationTaskFilter;

  @IsOptional()
  @IsIn(["all", "unread", "action_required", "snoozed", "archived"])
  status?: "all" | "unread" | "action_required" | "snoozed" | "archived";

  @IsOptional()
  @IsEnum(NotificationCategory)
  category?: NotificationCategory;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  skip?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  take?: number;
}
