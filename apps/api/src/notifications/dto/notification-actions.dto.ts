import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsISO8601,
  IsOptional,
  IsUUID,
  ValidateIf,
} from "class-validator";
import { SNOOZE_PRESETS, type SnoozePreset } from "../notification-actions";

/** N1 #391: snooze for 1 hour, until tomorrow's opening, 3 days, or to a time (at most 3 days). */
export class SnoozeNotificationDto {
  @ValidateIf((dto: SnoozeNotificationDto) => !dto.until)
  @IsIn(SNOOZE_PRESETS)
  preset?: SnoozePreset;

  @ValidateIf((dto: SnoozeNotificationDto) => !dto.preset)
  @IsISO8601({ strict: true })
  until?: string;
}

export const BULK_NOTIFICATION_ACTIONS = ["read", "unread", "archive", "restore", "snooze"] as const;
export type BulkNotificationAction = (typeof BULK_NOTIFICATION_ACTIONS)[number];

/** One action on several of the person's own notifications. */
export class BulkNotificationsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsUUID("all", { each: true })
  ids!: string[];

  @IsIn(BULK_NOTIFICATION_ACTIONS)
  action!: BulkNotificationAction;

  @IsOptional()
  @IsIn(SNOOZE_PRESETS)
  preset?: SnoozePreset;

  @IsOptional()
  @IsISO8601({ strict: true })
  until?: string;
}
