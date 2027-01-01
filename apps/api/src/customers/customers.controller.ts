import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import { CounterWork } from "../security/decorators/counter-work.decorator";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { CounterRoute } from "../security/decorators/counter-route.decorator";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequireBranchId } from "../security/decorators/require-branch.decorator";
import { RequirePermission } from "../security/decorators/require-permission.decorator";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { CustomerPaymentsService } from "./customer-payments.service";
import { CustomersService } from "./customers.service";
import {
  RecordCustomerPaymentDto,
  UpdateCustomerCreditDto,
  VoidCustomerPaymentDto,
} from "./dto/customer-payment.dto";
import { CreateCustomerDto } from "./dto/create-customer.dto";
import { UpdateCustomerDto } from "./dto/update-customer.dto";

@ApiTags("customers")
@Controller("customers")
export class CustomersController {
  constructor(
    private readonly customers: CustomersService,
    private readonly payments: CustomerPaymentsService,
  ) {}

  @ApiOperation({ summary: "Search customers by name, phone, or email" })
  @RequirePermission("customers.view")
  @CounterRoute()
  @Get()
  search(
    @CurrentUser() user: RequestUser,
    @Query("q") q?: string,
    @Query("take") take?: string,
  ) {
    return this.customers.search(user.tenantId, q, take ? Number(take) : undefined);
  }

  @ApiOperation({
    summary: "Paginated customer directory for the Customers page",
    description:
      "Unlike the search endpoint, includes deactivated records and returns a total count.",
  })
  @RequirePermission("customers.view")
  @Get("directory")
  list(
    @CurrentUser() user: RequestUser,
    @Query("q") q?: string,
    @Query("status") status?: string,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
    @Query("loyalty") loyalty?: string,
    @Query("owes") owes?: string,
    @Query("lastVisit") lastVisit?: string,
    @Query("prescriptions") prescriptions?: string,
    @Query("sort") sort?: string,
    @Query("dir") dir?: string,
  ) {
    return this.customers.list(user.tenantId, {
      q,
      status,
      loyalty,
      owes,
      lastVisit,
      prescriptions,
      sort,
      dir,
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
  }

  @ApiOperation({
    summary: "Customer profile with purchase and prescription history",
  })
  @RequirePermission("customers.view")
  @Get(":id/profile")
  getProfile(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.customers.getProfile(user.tenantId, id);
  }

  @ApiOperation({ summary: "Everything the customer bought, newest first, paged" })
  @RequirePermission("customers.view")
  @Get(":id/purchases")
  purchases(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string,
  ) {
    return this.customers.purchases(user.tenantId, id, {
      page: page ? Number(page) : undefined,
      pageSize: pageSize ? Number(pageSize) : undefined,
    });
  }

  @ApiOperation({ summary: "What the customer owes on credit, at the counter: unpaid sales and recent payments" })
  @RequirePermission("customers.view")
  @CounterRoute()
  @Get(":id/account")
  account(@CurrentUser() user: RequestUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.payments.account(user.tenantId, id);
  }

  @ApiOperation({
    summary: "Aged receivables: what each customer owes on credit, by how long it has gone unpaid",
    description: "The whole pharmacy, most owed first. Bands of 0 to 30, 31 to 60, 61 to 90 and over 90 days by sale date.",
  })
  @RequirePermission("reports.view", "customers.view")
  @Get("receivables/ageing")
  receivablesAgeing(@CurrentUser() user: RequestUser) {
    return this.payments.ageing(user.tenantId);
  }

  @ApiOperation({ summary: "Payments a customer made against credit, newest first" })
  @RequirePermission("customers.view")
  @Get(":id/payments")
  listPayments(@CurrentUser() user: RequestUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.payments.list(user.tenantId, id);
  }

  @ApiOperation({
    summary: "Record a customer paying back credit",
    description:
      "Cash, card or mobile wallet. Pays the oldest unpaid credit sales first unless `allocations` names the sales. " +
      "Never more than the customer owes.",
  })
  @RequirePermission("customers.collect_payment")
  @CounterRoute()
  @CounterWork()
  @Post(":id/payments")
  recordPayment(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: RecordCustomerPaymentDto,
  ) {
    return this.payments.record(user.tenantId, branchId, user.userId, id, dto);
  }

  @ApiOperation({ summary: "Reverse a customer payment taken by mistake, with a reason" })
  @RequirePermission("customers.void_payment")
  @CounterRoute()
  @HttpCode(HttpStatus.OK)
  @CounterWork()
  @Post(":id/payments/:paymentId/void")
  voidPayment(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("paymentId", ParseUUIDPipe) paymentId: string,
    @Body() dto: VoidCustomerPaymentDto,
  ) {
    return this.payments.void(user.tenantId, branchId, user.userId, id, paymentId, dto);
  }

  @ApiOperation({ summary: "Allow or stop credit for a customer, and set the most they may owe" })
  @RequirePermission("customers.manage_credit")
  @Put(":id/credit")
  updateCredit(
    @CurrentUser() user: RequestUser,
    @RequireBranchId() branchId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateCustomerCreditDto,
  ) {
    return this.payments.updateCredit(user.tenantId, branchId, user.userId, id, dto);
  }

  @RequirePermission("customers.view")
  @CounterRoute()
  @Get(":id")
  getOne(@CurrentUser() user: RequestUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.customers.getOne(user.tenantId, id);
  }

  @ApiOperation({ summary: "Correct customer details or deactivate the record" })
  @RequirePermission("customers.manage")
  @Patch(":id")
  update(
    @CurrentUser() user: RequestUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateCustomerDto,
  ) {
    return this.customers.update(user.tenantId, id, dto);
  }

  @ApiOperation({ summary: "Register a customer from the counter" })
  @RequirePermission("customers.create")
  @Post()
  create(@CurrentUser() user: RequestUser, @Body() dto: CreateCustomerDto) {
    return this.customers.create(user.tenantId, dto);
  }
}
