import { Transform, Type } from "class-transformer";
import {
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from "class-validator";
import { PharmacistApprovalDto } from "../../sales/dto/pharmacist-approval.dto";

const trim = ({ value }: { value: unknown }) => (typeof value === "string" ? value.trim() : value);

/** `POST /prescriptions/:id/correct`: the details as they should read, all of them. */
export class CorrectPrescriptionDto {
  /** The revision on screen, so a correction never lands on details someone else just changed. */
  @IsInt() @Min(1) revision!: number;
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(160) patientName!: string;
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(160) doctorName!: string;
  @Transform(trim) @IsOptional() @IsString() @MaxLength(64) doctorRegNo?: string | null;
  @IsDateString() issuedOn!: string;
  /** Empty: the doctor wrote no end date, so the pharmacy's rule sets it. */
  @IsOptional() @IsDateString() validUntil?: string | null;
}

/** `POST /prescriptions/:id/cancel` */
export class CancelPrescriptionDto {
  @Transform(trim) @IsString() @MinLength(3) @MaxLength(300) reason!: string;
}

/** `PUT /prescriptions/:id/customer`: null takes the customer off. */
export class LinkPrescriptionCustomerDto {
  @ValidateIf((dto: LinkPrescriptionCustomerDto) => dto.customerId !== null)
  @IsUUID()
  customerId!: string | null;
}

/** `POST /prescriptions/:id/check` on the web, before a branch goes live on PharmaCeylon POS. */
export class CheckPrescriptionDto {
  @IsInt() @Min(1) revision!: number;
  @IsOptional() @ValidateNested() @Type(() => PharmacistApprovalDto) pharmacistApproval?: PharmacistApprovalDto;
}
