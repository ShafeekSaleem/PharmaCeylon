import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, StreamableFile } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { CounterRoute } from "../security/decorators/counter-route.decorator";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequireBranchId } from "../security/decorators/require-branch.decorator";
import { RequirePermission } from "../security/decorators/require-permission.decorator";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { RecordPrescriptionDto } from "./dto/create-prescription.dto";
import { PrescriptionNoteDto } from "./dto/prescription-note.dto";
import { PrescriptionRecordService } from "./prescription-record.service";
import { PrescriptionsService } from "./prescriptions.service";

@ApiTags("prescriptions")
@Controller("prescriptions")
export class PrescriptionsController {
  constructor(
    private readonly prescriptions: PrescriptionsService,
    private readonly records: PrescriptionRecordService,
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

  @ApiOperation({ summary: "One prescription with the sales dispensed against it here and their items" })
  @RequirePermission("prescriptions.view")
  @Get(":id/record")
  record(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.records.record(user, branchId, id);
  }

  @ApiOperation({ summary: "What happened to one prescription, newest first: recorded, dispensed, notes" })
  @RequirePermission("prescriptions.view")
  @Get(":id/activity")
  activity(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.records.activity(user.tenantId, branchId, id);
  }

  @ApiOperation({ summary: "Add a note to a prescription; notes are never edited or deleted" })
  @RequirePermission("prescriptions.view")
  @Post(":id/notes")
  addNote(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: PrescriptionNoteDto,
  ) {
    return this.records.addNote(user, branchId, id, dto.body);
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
