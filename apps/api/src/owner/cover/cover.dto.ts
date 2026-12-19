import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from "class-validator";

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

export class CreateApprovalCoverDto {
  @IsUUID()
  coverUserId!: string;

  @Matches(DATE_KEY, { message: "startsOn must be a date (YYYY-MM-DD)" })
  startsOn!: string;

  @Matches(DATE_KEY, { message: "endsOn must be a date (YYYY-MM-DD)" })
  endsOn!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @IsUUID("all", { each: true })
  branchIds!: string[];

  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}
