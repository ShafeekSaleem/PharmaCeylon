import { Controller, Get } from "@nestjs/common";
import type { OwnerPayables } from "@pharmaceylon/shared";
import { CurrentUser } from "../../security/decorators/current-user.decorator";
import { RequirePermission } from "../../security/decorators/require-permission.decorator";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { PickedBranchId } from "../picked-branch.decorator";
import { OwnerPaymentsService } from "./payments.service";

/** Phone plan Phase 3 item 2. Owners only (the service checks); `suppliers.pay` as the web's
 *  payables read asks, which owners always hold. */
@Controller("owner")
export class OwnerPaymentsController {
  constructor(private readonly payments: OwnerPaymentsService) {}

  @RequirePermission("suppliers.pay")
  @Get("payments-due")
  read(
    @CurrentUser() user: RequestUser,
    @PickedBranchId() branchId: string | null,
  ): Promise<OwnerPayables> {
    return this.payments.read(user, branchId);
  }
}
