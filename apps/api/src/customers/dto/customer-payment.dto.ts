import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from "class-validator";
import { CUSTOMER_PAYMENT_METHODS, type CustomerPaymentMethod } from "../receivables";

const MONEY = /^\d{1,9}(\.\d{1,2})?$/;

/** One chosen sale and how much of the payment goes to it. */
export class CustomerPaymentAllocationDto {
  @IsUUID()
  saleId!: string;

  @IsString()
  @Matches(MONEY, { message: "amount must be a money amount like 1500 or 1500.50" })
  amount!: string;
}

export class RecordCustomerPaymentDto {
  /** A new key per payment: a retry with the same key returns the first payment instead of a second one. */
  @IsUUID()
  requestId!: string;

  @IsString()
  @Matches(MONEY, { message: "amount must be a money amount like 1500 or 1500.50" })
  amount!: string;

  @IsIn(CUSTOMER_PAYMENT_METHODS, { message: "method must be cash, card or mobile wallet" })
  method!: CustomerPaymentMethod;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  reference?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  /** Leave out to pay the oldest unpaid sales first. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CustomerPaymentAllocationDto)
  allocations?: CustomerPaymentAllocationDto[];
}

export class VoidCustomerPaymentDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class UpdateCustomerCreditDto {
  @IsBoolean()
  creditAllowed!: boolean;

  /** Null or left out for no limit. */
  @IsOptional()
  @ValidateIf((_o, value) => value !== null)
  @IsString()
  @Matches(MONEY, { message: "creditLimit must be a money amount like 25000" })
  creditLimit?: string | null;
}
