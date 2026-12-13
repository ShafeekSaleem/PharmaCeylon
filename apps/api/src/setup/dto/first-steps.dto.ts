import { IsBoolean, IsString, MaxLength } from "class-validator";

export class FirstStepSeenDto {
  @IsString()
  @MaxLength(40)
  key!: string;
}

export class FirstStepsHiddenDto {
  @IsBoolean()
  hidden!: boolean;
}
