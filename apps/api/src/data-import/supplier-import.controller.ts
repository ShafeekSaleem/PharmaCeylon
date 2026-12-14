import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { RoleName } from "@prisma/client";
import type { Response } from "express";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequirePermission } from "../security/decorators/require-permission.decorator";
import {
  AuthenticatedRequest,
  RequestUser,
} from "../security/interfaces/authenticated-request.interface";
import { PermissionsService } from "../security/permissions.service";
import {
  DataImportService,
  type SupplierMoneyAccess,
} from "./data-import.service";
import {
  IMPORT_UPLOAD_LIMITS,
  sendImportTemplate,
  type ImportBody,
} from "./import-http";

/** OB1 C: import suppliers with row checks; nothing is saved until "save". */
@Controller("data-import/suppliers")
@RequirePermission("suppliers.manage")
export class SupplierImportController {
  constructor(
    private readonly imports: DataImportService,
    private readonly permissions: PermissionsService,
  ) {}

  /**
   * Amounts owed become payable invoices, so they need `purchasing.invoice` as well as
   * `suppliers.manage` (owners always pass, as in RolesGuard), checked the same way the guard
   * resolves the caller's roles at the selected branch.
   */
  private async money(req: AuthenticatedRequest): Promise<SupplierMoneyAccess> {
    const user = req.user!;
    if (user.branchRoles.some((entry) => entry.role === RoleName.owner))
      return { mayRecordSupplierMoney: true };
    const candidates = req.branchId
      ? user.branchRoles.filter((entry) => entry.branchId === req.branchId)
      : user.branchRoles;
    return {
      mayRecordSupplierMoney: await this.permissions.hasAnyPermission(
        candidates,
        ["purchasing.invoice"],
      ),
    };
  }

  @Get("template")
  template(@Res() res: Response) {
    sendImportTemplate(res, "suppliers");
  }

  @Get()
  history(@CurrentUser() user: RequestUser) {
    return this.imports.history("suppliers", user.tenantId);
  }

  @Post("check")
  @UseInterceptors(FileInterceptor("file", IMPORT_UPLOAD_LIMITS))
  async check(
    @CurrentUser() user: RequestUser,
    @Req() req: AuthenticatedRequest,
    @UploadedFile() file: Express.Multer.File,
    @Body() body: ImportBody,
  ) {
    return this.imports.check(
      "suppliers",
      user.tenantId,
      file,
      body?.mapping,
      await this.money(req),
    );
  }

  @Post("save")
  @UseInterceptors(FileInterceptor("file", IMPORT_UPLOAD_LIMITS))
  async save(
    @CurrentUser() user: RequestUser,
    @Req() req: AuthenticatedRequest,
    @UploadedFile() file: Express.Multer.File,
    @Body() body: ImportBody,
  ) {
    return this.imports.save(
      "suppliers",
      user.tenantId,
      user.userId,
      file,
      body?.mapping,
      body?.decisions,
      undefined,
      undefined,
      await this.money(req),
    );
  }

  @Post(":importId/undo")
  async undo(
    @CurrentUser() user: RequestUser,
    @Req() req: AuthenticatedRequest,
    @Param("importId", ParseUUIDPipe) importId: string,
  ) {
    return this.imports.undo(
      "suppliers",
      user.tenantId,
      user.userId,
      importId,
      await this.money(req),
    );
  }
}
