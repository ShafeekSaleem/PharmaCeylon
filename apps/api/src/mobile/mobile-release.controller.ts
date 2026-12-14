import { Controller, Get, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApiTags } from "@nestjs/swagger";
import type { MobileAppStatusView } from "@pharmaceylon/shared";
import { Public } from "../security/decorators/public.decorator";
import { readMobileAppStatus } from "./mobile-release";

/**
 * M2 #398 Phase 4: which phone app versions may keep working. Public, because the phone checks
 * before anyone signs in and the answer is the same server configuration for every pharmacy.
 */
@ApiTags("mobile")
@Controller("mobile/app-status")
export class MobileReleaseController {
  private readonly logger = new Logger(MobileReleaseController.name);
  private readonly view: MobileAppStatusView;

  constructor(config: ConfigService) {
    const { view, problems } = readMobileAppStatus({
      MOBILE_MIN_VERSION: config.get<string>("MOBILE_MIN_VERSION"),
      PUBLIC_WEB_URL: config.get<string>("PUBLIC_WEB_URL"),
    });
    for (const problem of problems)
      this.logger.warn(`Mobile app status: ${problem}`);
    this.view = view;
  }

  @Public()
  @Get()
  current(): MobileAppStatusView {
    return this.view;
  }
}
