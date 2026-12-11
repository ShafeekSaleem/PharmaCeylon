import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNumber,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import type { LoyaltySettingsInput } from "@pharmaceylon/shared";

export class LoyaltyTierDto {
  @IsString()
  @MaxLength(40)
  name!: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100_000_000)
  qualifyingSpend!: number;

  @IsInt()
  @Min(0)
  @Max(366)
  minVisits!: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(10)
  earnMultiplier!: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  memberDiscountPercent!: number;

  @IsBoolean()
  freeDelivery!: boolean;

  @IsBoolean()
  priority!: boolean;
}

/** Settings › Customer loyalty, saved whole. The SMS provider is set elsewhere. */
export class LoyaltySettingsDto implements LoyaltySettingsInput {
  @IsBoolean()
  enabled!: boolean;

  @IsInt()
  @Min(1)
  @Max(1000)
  pointsPerSpendUnit!: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(1_000_000)
  spendUnit!: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(10_000)
  pointValue!: number;

  @IsInt()
  @Min(1)
  @Max(60)
  expiryMonths!: number;

  @IsInt()
  @Min(1)
  @Max(1_000_000)
  minRedeemPoints!: number;

  @IsInt()
  @Min(1)
  @Max(100)
  maxRedeemPercent!: number;

  @IsBoolean()
  earnRetail!: boolean;

  @IsBoolean()
  earnOtc!: boolean;

  @IsBoolean()
  earnPrescriptionOnly!: boolean;

  @IsBoolean()
  earnControlled!: boolean;

  @IsBoolean()
  creditEarnsWhenPaid!: boolean;

  @IsInt()
  @Min(4)
  @Max(8)
  smsCodeLength!: number;

  @IsInt()
  @Min(60)
  @Max(1800)
  smsCodeTtlSeconds!: number;

  @IsInt()
  @Min(1)
  @Max(10)
  smsCodeMaxAttempts!: number;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(6)
  @ValidateNested({ each: true })
  @Type(() => LoyaltyTierDto)
  tiers!: LoyaltyTierDto[];
}
