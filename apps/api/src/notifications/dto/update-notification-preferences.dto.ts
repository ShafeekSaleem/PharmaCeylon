import { NotificationCategory } from "@prisma/client";
import { OWNER_DIGEST_CLOSE_TIMES, type OwnerDigestCloseTime } from "@pharmaceylon/shared";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsUUID,
  Matches,
  ValidateIf,
} from "class-validator";

/** "HH:MM", 24-hour, as quiet hours are stored. */
export const QUIET_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** When the daily summary goes out, pharmacy time: that evening, or the next morning. */
export const DIGEST_TIMES = ["20:00", "07:00"] as const;
export type DigestTime = (typeof DIGEST_TIMES)[number];
export const DIGEST_FREQUENCIES = ["daily", "weekly"] as const;
export type DigestFrequency = (typeof DIGEST_FREQUENCIES)[number];

export class UpdateNotificationPreferencesDto {
  @IsOptional()
  @IsBoolean()
  inventoryEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  expiryEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  purchasingEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  transfersEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  stocktakesEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  salesEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  complianceEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  systemEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  desktopBannerEnabled?: boolean;

  /** M2 #398 Phase 3: pushes to the person's phones, with generic lock-screen words. */
  @IsOptional()
  @IsBoolean()
  pushEnabled?: boolean;

  /** Phone app review Phase 1: quiet hours, pharmacy time. Null on both turns them off. */
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Matches(QUIET_TIME, { message: "Quiet hours are times like 22:00" })
  pushQuietFrom?: string | null;

  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @Matches(QUIET_TIME, { message: "Quiet hours are times like 07:00" })
  pushQuietTo?: string | null;

  /** Phone app review Phase 1: the branches whose alerts are pushed. Null = every branch. */
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsArray()
  @ArrayMaxSize(50)
  @IsUUID("all", { each: true })
  pushBranchIds?: string[] | null;

  /** The categories whose critical notifications are emailed. Null puts it back to the
   *  default for the person's role. */
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsArray()
  @ArrayMaxSize(8)
  @IsIn(Object.values(NotificationCategory), { each: true })
  emailCategories?: NotificationCategory[] | null;

  @IsOptional()
  @IsBoolean()
  emailDigestEnabled?: boolean;

  @IsOptional()
  @IsIn(DIGEST_TIMES)
  emailDigestTime?: DigestTime;

  /** N1 review: a summary every day (at emailDigestTime) or every Monday at 07:00. */
  @IsOptional()
  @IsIn(DIGEST_FREQUENCIES)
  emailDigestFrequency?: DigestFrequency;

  /** Phone app plan, Phase 3: the morning summary pushed to the phone at 07:30. */
  @IsOptional()
  @IsBoolean()
  phoneMorningSummary?: boolean;

  /** Phone app plan, Phase 3: the day-close summary pushed to the phone. */
  @IsOptional()
  @IsBoolean()
  phoneCloseSummary?: boolean;

  @IsOptional()
  @IsIn(OWNER_DIGEST_CLOSE_TIMES)
  phoneCloseSummaryTime?: OwnerDigestCloseTime;
}
