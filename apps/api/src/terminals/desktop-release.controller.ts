import { Controller, Get, Logger, UseFilters } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApiTags } from "@nestjs/swagger";
import { Public } from "../security/decorators/public.decorator";
import type { DesktopReleaseView } from "@pharmaceylon/shared";
import { readDesktopRelease } from "./desktop-release";
import { TerminalErrorFilter } from "./terminal-error.filter";

/**
 * W6 #68: where to get PharmaCeylon POS for Windows. Public since W3 #65: it is the same public
 * installer for every pharmacy (server configuration, nothing tenant-specific), and the sign-in
 * page links to it as well as the Counters page, get-started and a cashier's profile.
 */
@ApiTags("terminals")
@UseFilters(TerminalErrorFilter)
@Controller("terminals/desktop-release")
export class DesktopReleaseController {
  private readonly logger = new Logger(DesktopReleaseController.name);
  private readonly view: DesktopReleaseView;

  constructor(config: ConfigService) {
    const keys = [
      "DESKTOP_RELEASE_VERSION",
      "DESKTOP_RELEASE_URL",
      "DESKTOP_RELEASE_SHA256",
      "DESKTOP_RELEASE_NOTES_URL",
      "DESKTOP_RELEASE_PUBLISHED_AT",
    ];
    const { view, problems } = readDesktopRelease(
      Object.fromEntries(keys.map((key) => [key, config.get<string>(key)])),
    );
    for (const problem of problems)
      this.logger.warn(`Desktop release: ${problem}`);
    this.view = view;
  }

  @Public()
  @Get()
  current(): DesktopReleaseView {
    return this.view;
  }
}
