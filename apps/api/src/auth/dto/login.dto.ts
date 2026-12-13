import { Transform } from "class-transformer";
import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  MinLength,
} from "class-validator";

/** M2 #398: the clients that name themselves at login. Browsers and counters send nothing. */
export const SESSION_CLIENTS = ["phone"] as const;
export type SessionClient = (typeof SESSION_CLIENTS)[number];

export class LoginDto {
  @IsEmail()
  @Transform(({ value }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value,
  )
  email!: string;

  @IsString()
  @MinLength(8)
  password!: string;

  /** "phone" from the owner and manager app: the login is listed as a phone and lasts
   *  JWT_PHONE_REFRESH_TTL_SECONDS without use. */
  @IsOptional()
  @IsIn(SESSION_CLIENTS)
  client?: SessionClient;
}
