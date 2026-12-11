import { IsInt, IsString, Matches, Max, Min } from "class-validator";

export class RequestRedemptionCodeDto {
  /** The most points the customer wants to spend; the counter shows what they're worth. */
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  points!: number;
}

export class VerifyRedemptionCodeDto {
  /** The digits the customer reads out from their text. */
  @IsString()
  @Matches(/^\s*\d[\d\s]{2,14}\s*$/, { message: "code must be the digits from the text" })
  code!: string;
}
