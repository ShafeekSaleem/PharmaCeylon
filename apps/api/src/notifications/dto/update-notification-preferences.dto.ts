import { NotificationCategory } from "@prisma/client";
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, ValidateIf } from "class-validator";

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
}
