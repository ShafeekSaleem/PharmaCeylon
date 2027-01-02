import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, StreamableFile } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { CounterRoute } from "../security/decorators/counter-route.decorator";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequireBranchId } from "../security/decorators/require-branch.decorator";
import { RequirePermission } from "../security/decorators/require-permission.decorator";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { RecordPrescriptionDto } from "./dto/create-prescription.dto";
import {
  CancelPrescriptionDto,
  CheckPrescriptionDto,
  CorrectPrescriptionDto,
  LinkPrescriptionCustomerDto,
} from "./dto/prescription-lifecycle.dto";
import { PrescriptionNoteDto } from "./dto/prescription-note.dto";
import { PrescriptionLifecycleService } from "./prescription-lifecycle.service";
import { PrescriptionRecordService } from "./prescription-record.service";
import { PrescriptionsService } from "./prescriptions.service";

@ApiTags("prescriptions")
@Controller("prescriptions")
export class PrescriptionsController {
  constructor(
    private readonly prescriptions: PrescriptionsService,
    private readonly records: PrescriptionRecordService,
    private readonly lifecycle: PrescriptionLifecycleService,
  ) {}

  @ApiOperation({ summary: "Search prescriptions at the active branch" })
  @RequirePermission("prescriptions.view")
  @CounterRoute()
  @Get()
  search(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Query("q") q?: string,
    @Query("customerId") customerId?: string,
    @Query("take") take?: string,
  ) {
    return this.prescriptions.search(user.tenantId, branchId, {
      q,
      customerId: customerId || undefined,
      take: take ? Number(take) : undefined,
    });
  }

  @ApiOperation({
    summary: "Paginated prescription register for the active branch",
    description:
      "Unlike the search endpoint, returns a total count, the count behind each quick filter, and supports filtering and sorting.",
  })
  @RequirePermission("prescriptions.view")
  @Get("register")
  list(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Query("q") q?: string,
    @Query("validity") validity?: string,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
    @Query("checked") checked?: string,
    @Query("prescriber") prescriber?: string,
    @Query("status") status?: string,
    @Query("dispensed") dispensed?: string,
    @Query("issued") issued?: string,
    @Query("sort") sort?: string,
    @Query("dir") dir?: string,
  ) {
    return this.prescriptions.list(user.tenantId, branchId, {
      q,
      validity,
      checked,
      prescriber,
      status,
      dispensed,
      issued,
      sort,
      dir,
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
  }

  @ApiOperation({
    summary: "The register under these filters as a CSV; refused past 5,000 prescriptions, and audited",
  })
  @RequirePermission("prescriptions.export")
  @Get("register/export")
  async exportRegister(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Query("q") q?: string,
    @Query("status") status?: string,
    @Query("validity") validity?: string,
    @Query("checked") checked?: string,
    @Query("prescriber") prescriber?: string,
    @Query("dispensed") dispensed?: string,
    @Query("issued") issued?: string,
    @Query("sort") sort?: string,
    @Query("dir") dir?: string,
  ): Promise<StreamableFile> {
    const csv = await this.records.exportCsv(user, branchId, {
      q, status, validity, checked, prescriber, dispensed, issued, sort, dir,
    });
    return new StreamableFile(Buffer.from(csv, "utf-8"), {
      type: "text/csv; charset=utf-8",
      disposition: 'attachment; filename="prescriptions-export.csv"',
    });
  }

  @ApiOperation({
    summary:
      "Who can co-sign a prescription recorded on the web: people with prescriptions.create here and a current SLMC registration",
  })
  @RequirePermission("prescriptions.create")
  @Get("cosigners")
  cosigners(@CurrentUser() user: RequestUser, @RequireBranchId() branchId: string) {
    return this.prescriptions.cosigners(user.tenantId, branchId);
  }

  @ApiOperation({ summary: "How many months a prescription lasts here when the doctor wrote no end date (0 = no end)" })
  @RequirePermission("prescriptions.view")
  @CounterRoute()
  @Get("rules")
  rules(@CurrentUser() user: RequestUser) {
    return this.prescriptions.rules(user.tenantId);
  }

  @RequirePermission("prescriptions.view")
  @CounterRoute()
  @Get(":id")
  getOne(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.prescriptions.getOne(user.tenantId, branchId, id);
  }

  @ApiOperation({ summary: "One prescription, from any branch the caller may view them at, with its sales and their items" })
  @RequirePermission("prescriptions.view")
  @Get(":id/record")
  record(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.records.record(user, id);
  }

  @ApiOperation({ summary: "What happened to one prescription, newest first: recorded, corrected, checked, dispensed, cancelled, notes" })
  @RequirePermission("prescriptions.view")
  @Get(":id/activity")
  activity(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.records.activity(user, id);
  }

  @ApiOperation({ summary: "Add a note to a prescription; notes are never edited or deleted" })
  @RequirePermission("prescriptions.view")
  @Post(":id/notes")
  addNote(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: PrescriptionNoteDto,
  ) {
    return this.records.addNote(user, id, dto.body);
  }

  @ApiOperation({
    summary: "Correct a prescription not dispensed yet; any pharmacist's check is cleared and needed again",
  })
  @RequirePermission("prescriptions.manage")
  @HttpCode(200)
  @Post(":id/correct")
  correct(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: CorrectPrescriptionDto,
  ) {
    return this.lifecycle.correct(user, id, dto);
  }

  @ApiOperation({ summary: "Cancel a prescription, with a reason; it stays on record and is never dispensed again" })
  @RequirePermission("prescriptions.manage")
  @HttpCode(200)
  @Post(":id/cancel")
  cancel(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: CancelPrescriptionDto,
  ) {
    return this.lifecycle.cancel(user, id, dto);
  }

  @ApiOperation({ summary: "Link a prescription to a customer, or take the customer off (null)" })
  @RequirePermission("prescriptions.manage")
  @Put(":id/customer")
  linkCustomer(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: LinkPrescriptionCustomerDto,
  ) {
    return this.lifecycle.linkCustomer(user, id, dto.customerId);
  }

  @ApiOperation({
    summary:
      "Record a registered pharmacist's check. At a branch live on PharmaCeylon POS this is a signed counter command instead",
  })
  @RequirePermission("prescriptions.create")
  @HttpCode(200)
  @Post(":id/check")
  check(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: CheckPrescriptionDto,
  ) {
    return this.lifecycle.checkOnWeb(user, branchId, id, dto);
  }

  @ApiOperation({
    summary: "Record a prescription presented at the counter (pharmacist and above)",
  })
  @RequirePermission("prescriptions.create")
  @Post()
  create(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Body() dto: RecordPrescriptionDto,
  ) {
    return this.prescriptions.create(user.tenantId, branchId, user.userId, dto);
  }
}
