import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsISO8601,
  IsOptional,
  IsUUID,
  ValidateNested,
} from "class-validator";
import { SNOOZE_PRESETS, type SnoozePreset } from "../notification-actions";

export const COUNTER_NOTIFICATION_ACTIONS = ["read", "archive", "snooze"] as const;
export type CounterNotificationAction = (typeof COUNTER_NOTIFICATION_ACTIONS)[number];

export class CounterNotificationOpDto {
  @IsUUID()
  id!: string;

  @IsIn(COUNTER_NOTIFICATION_ACTIONS)
  action!: CounterNotificationAction;

  /** Snooze only, and only the presets: a counter has no time picker. */
  @IsOptional()
  @IsIn(SNOOZE_PRESETS)
  preset?: SnoozePreset;

  /** When the cashier pressed it (kept through an outage), so "1 hour" counts from the press. */
  @IsOptional()
  @IsISO8601({ strict: true })
  at?: string;
}

/** N1 #391 PR 5: what the counter did, in order, including anything kept through an outage. */
export class CounterNotificationsSyncDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CounterNotificationOpDto)
  ops!: CounterNotificationOpDto[];
}
