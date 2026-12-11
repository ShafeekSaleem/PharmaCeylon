import { IsBoolean, IsOptional, ValidateIf } from "class-validator";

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

  /** Null puts it back to the default for the person's role. */
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsBoolean()
  emailCriticalEnabled?: boolean | null;

  @IsOptional()
  @IsBoolean()
  emailDigestEnabled?: boolean;
}
