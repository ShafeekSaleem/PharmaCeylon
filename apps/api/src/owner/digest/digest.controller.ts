import { BadRequestException, Controller, Get, Query } from "@nestjs/common";
import { OWNER_DIGEST_KINDS, type OwnerDigest, type OwnerDigestKind } from "@pharmaceylon/shared";
import { CurrentUser } from "../../security/decorators/current-user.decorator";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { OwnerDigestService } from "./digest.service";

/**
 * Phone app plan, Phase 3 item 1. No `@RequirePermission`: the service lets only owners and
 * managers in, and checks each part's permission at each of their branches.
 */
@Controller("owner")
export class OwnerDigestController {
  constructor(private readonly digest: OwnerDigestService) {}

  @Get("digest")
  read(
    @CurrentUser() user: RequestUser,
    @Query("kind") kind?: string,
    @Query("date") date?: string,
  ): Promise<OwnerDigest> {
    const picked = (kind ?? "morning") as OwnerDigestKind;
    if (!OWNER_DIGEST_KINDS.includes(picked)) {
      throw new BadRequestException("kind is morning or close");
    }
    return this.digest.read(user, picked, date || undefined);
  }
}
