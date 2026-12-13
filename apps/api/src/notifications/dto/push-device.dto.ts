import { IsIn, IsString, MaxLength } from "class-validator";

/** M2 #398 Phase 3: the phone app's Expo push token. Android only for now (owner decision D3). */
export class PushDeviceDto {
  @IsString()
  @MaxLength(255)
  token!: string;

  @IsIn(["android"])
  platform!: "android";
}

export class ForgetPushDeviceDto {
  @IsString()
  @MaxLength(255)
  token!: string;
}
