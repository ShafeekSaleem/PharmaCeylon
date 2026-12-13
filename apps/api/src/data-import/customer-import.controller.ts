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
import type { Response } from "express";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequirePermission } from "../security/decorators/require-permission.decorator";
import type {
  AuthenticatedRequest,
  RequestUser,
} from "../security/interfaces/authenticated-request.interface";
import { DataImportService } from "./data-import.service";
import {
  IMPORT_UPLOAD_LIMITS,
  sendImportTemplate,
  type ImportBody,
} from "./import-http";

/** OB1 C: import customers with row checks; nothing is saved until "save". */
@Controller("data-import/customers")
@RequirePermission("customers.manage")
export class CustomerImportController {
  constructor(private readonly imports: DataImportService) {}

  @Get("template")
  template(@Res() res: Response) {
    sendImportTemplate(res, "customers");
  }

  @Get()
  history(@CurrentUser() user: RequestUser) {
    return this.imports.history("customers", user.tenantId);
  }

  @Post("check")
  @UseInterceptors(FileInterceptor("file", IMPORT_UPLOAD_LIMITS))
  check(
    @CurrentUser() user: RequestUser,
    @UploadedFile() file: Express.Multer.File,
    @Body() body: ImportBody,
  ) {
    return this.imports.check("customers", user.tenantId, file, body?.mapping);
  }

  @Post("save")
  @UseInterceptors(FileInterceptor("file", IMPORT_UPLOAD_LIMITS))
  save(
    @CurrentUser() user: RequestUser,
    @Req() req: AuthenticatedRequest,
    @UploadedFile() file: Express.Multer.File,
    @Body() body: ImportBody,
  ) {
    return this.imports.save(
      "customers",
      user.tenantId,
      user.userId,
      file,
      body?.mapping,
      body?.decisions,
      body?.keepLimits,
      req.branchId ?? null,
    );
  }

  @Post(":importId/undo")
  undo(
    @CurrentUser() user: RequestUser,
    @Param("importId", ParseUUIDPipe) importId: string,
  ) {
    return this.imports.undo("customers", user.tenantId, user.userId, importId);
  }
}
