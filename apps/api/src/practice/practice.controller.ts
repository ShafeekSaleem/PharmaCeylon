import {
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { Request, Response } from "express";
import { AuthService, LoginResult } from "../auth/auth.service";
import {
  REFRESH_COOKIE,
  readCookieEnv,
  setAccessCookie,
  setCsrfCookie,
  setRefreshCookie,
} from "../auth/cookies";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { PracticeService } from "./practice.service";

/**
 * OB1 D2 practice pharmacy. Under /auth because opening and leaving it swap the session, and
 * the refresh cookie is only sent to /auth paths, so the session being left can be closed.
 * Every signed-in member may see and open it; the service lets only owners create, reset or
 * delete it, checked against their real pharmacy.
 */
@Controller("auth/practice")
export class PracticeController {
  constructor(
    private readonly practice: PracticeService,
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  @Get()
  view(@CurrentUser() user: RequestUser) {
    return this.practice.view(user);
  }

  @Post()
  create(@CurrentUser() user: RequestUser) {
    return this.practice.create(user);
  }

  @HttpCode(HttpStatus.OK)
  @Post("enter")
  async enter(
    @CurrentUser() user: RequestUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    assertWebSession(user);
    const session = await this.practice.enter(user, requestMeta(req));
    await this.swap(req, res, session);
    return { user: session.user, nextPath: "/dashboard" };
  }

  @HttpCode(HttpStatus.OK)
  @Post("leave")
  async leave(
    @CurrentUser() user: RequestUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    assertWebSession(user);
    const session = await this.practice.leave(user, requestMeta(req));
    await this.swap(req, res, session);
    return { user: session.user, nextPath: "/get-started" };
  }

  @HttpCode(HttpStatus.OK)
  @Post("reset")
  async reset(
    @CurrentUser() user: RequestUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    assertWebSession(user);
    const { view, session } = await this.practice.reset(user, requestMeta(req));
    if (session) await this.swap(req, res, session);
    return { view, user: session?.user ?? null };
  }

  @Delete()
  async remove(
    @CurrentUser() user: RequestUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    assertWebSession(user);
    const { session } = await this.practice.remove(user, requestMeta(req));
    if (session) await this.swap(req, res, session);
    return { user: session?.user ?? null };
  }

  /**
   * Closes the session being left and sets the cookies of the one being entered. The practice
   * pharmacy is a web back-office feature: a Bearer (mobile) client has no refresh cookie to
   * close and could not use cookies it was given, so it is refused before anything changes.
   */
  private async swap(req: Request, res: Response, session: LoginResult) {
    const cookies = (req as Request & { cookies?: Record<string, string> })
      .cookies;
    await this.auth.logout(cookies?.[REFRESH_COOKIE] ?? null);
    const env = readCookieEnv(this.config);
    setAccessCookie(res, env, session.accessToken, session.accessTtlSeconds);
    setRefreshCookie(res, env, session.refreshToken, session.refreshTtlSeconds);
    setCsrfCookie(res, env, session.csrfToken, session.accessTtlSeconds);
  }
}

/** Opening, leaving, resetting and deleting swap cookie sessions, so they are web-only. */
export function assertWebSession(user: RequestUser): void {
  if (user.authMethod !== "cookie")
    throw new ForbiddenException(
      "The practice pharmacy is opened from the web back office.",
    );
}

function requestMeta(req: Request) {
  const userAgent = req.headers["user-agent"];
  const forwarded = req.headers["x-forwarded-for"];
  const ipAddress =
    (typeof forwarded === "string"
      ? forwarded.split(",")[0]?.trim()
      : Array.isArray(forwarded)
        ? forwarded[0]
        : null) ??
    req.ip ??
    null;
  return {
    userAgent: typeof userAgent === "string" ? userAgent : null,
    ipAddress,
  };
}
