import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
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
