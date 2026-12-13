import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequirePermission } from "../security/decorators/require-permission.decorator";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { DataImportService } from "./data-import.service";
import {
  IMPORT_UPLOAD_LIMITS,
  sendImportTemplate,
  type ImportBody,
} from "./import-http";

/** OB1 C: import suppliers with row checks; nothing is saved until "save". */
@Controller("data-import/suppliers")
@RequirePermission("suppliers.manage")
export class SupplierImportController {
  constructor(private readonly imports: DataImportService) {}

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
  check(
    @CurrentUser() user: RequestUser,
    @UploadedFile() file: Express.Multer.File,
    @Body() body: ImportBody,
  ) {
    return this.imports.check("suppliers", user.tenantId, file, body?.mapping);
  }

  @Post("save")
  @UseInterceptors(FileInterceptor("file", IMPORT_UPLOAD_LIMITS))
  save(
    @CurrentUser() user: RequestUser,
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
    );
  }

  @Post(":importId/undo")
  undo(
    @CurrentUser() user: RequestUser,
    @Param("importId", ParseUUIDPipe) importId: string,
  ) {
    return this.imports.undo("suppliers", user.tenantId, user.userId, importId);
  }
}
