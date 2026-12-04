import { Type } from "class-transformer";
import {
  IsDateString,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateNested,
} from "class-validator";
import { PharmacistApprovalDto } from "../../sales/dto/pharmacist-approval.dto";

export class CreatePrescriptionDto {
  /** Optional — the API allocates `RX-#####` per branch when omitted. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  rxNumber?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(160)
  patientName!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(160)
  doctorName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  doctorRegNo?: string;

  @IsDateString()
  issuedOn!: string;

  @IsOptional()
  @IsDateString()
  validUntil?: string;

  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  notes?: string;
}

/**
 * The browser route's body (#295): the prescription, plus a registered pharmacist's PIN co-sign
 * when the person recording it holds no current SLMC registration themselves. Not part of the
 * signed counter command, which carries its clinical evidence separately.
 */
export class RecordPrescriptionDto extends CreatePrescriptionDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => PharmacistApprovalDto)
  pharmacistApproval?: PharmacistApprovalDto;
}
