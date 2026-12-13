import { IsBoolean } from "class-validator";

export class WorksAloneDto {
  @IsBoolean()
  alone!: boolean;
}
