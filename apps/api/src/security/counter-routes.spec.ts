import { AuthController } from "../auth/auth.controller";
import { CustomersController } from "../customers/customers.controller";
import { CustomerLoyaltyController } from "../loyalty/customer-loyalty.controller";
import { LoyaltyController } from "../loyalty/loyalty.controller";
import { InventoryController } from "../inventory/inventory.controller";
import { PrescriptionsController } from "../customers/prescriptions.controller";
import { RefundRequestsController } from "../sales/refund-requests.controller";
import { SalesController } from "../sales/sales.controller";
import { ProductsController } from "../products/products.controller";
import { StockCasesController } from "../stock-cases/stock-cases.controller";
import { StocktakesController } from "../stocktakes/stocktakes.controller";
import { DashboardController } from "../dashboard/dashboard.controller";
import { NotificationsController } from "../notifications/notifications.controller";
import { CounterWorkController } from "../terminal-commands/counter-work.controller";
import { TenantController } from "../tenant/tenant.controller";
import { TenantAppearanceController } from "../tenant/tenant-appearance.controller";
import { TerminalCommandsController } from "../terminal-commands/terminal-commands.controller";
import { OfflineActivationController } from "../terminals/offline-activation.controller";
import { OfflineAssignmentController } from "../terminals/offline-assignment.controller";
import { OfflineAuthorityController } from "../terminals/offline-authority.controller";
import { OfflineJournalController } from "../terminals/journal/offline-journal.controller";
import { OfflineJournalRecoveryController } from "../terminals/journal/journal-recovery.controller";
import { OfflineCounterRestoreController } from "../terminals/journal/counter-restore.controller";
import { TerminalEnrollmentController } from "../terminals/terminal-enrollment.controller";
import { TillShiftsController } from "../terminals/shifts/till-shifts.controller";
import { COUNTER_ROUTE_KEY } from "./decorators/counter-route.decorator";
import { IS_PUBLIC_KEY } from "./decorators/public.decorator";

type Controller = { name: string; prototype: object };

const marked = (controller: Controller, method: string, key: string) =>
  Reflect.getMetadata(
    key,
    (controller.prototype as Record<string, unknown>)[method] as object,
  ) === true;

/**
 * D-W5: a PIN opens a login that reaches only the routes the desktop counter calls. The list is
 * deliberately exact, so widening it is a reviewed change to this spec, not a side effect.
 */
describe("routes a PIN-opened counter login may call", () => {
  const counterRoutes: Array<[Controller, string[]]> = [
    [AuthController, ["logout"]],
    [
      SalesController,
      [
        "posCatalog",
        "listApprovers",
        "listDiscountApprovers",
        "listRefundApprovers",
        // SH1 #530: a manager's PIN approves a void on the seller's session.
        "listVoidApprovers",
        "approveVoid",
        "hold",
        "listHolds",
        "recallHold",
        "checkout",
        "resolveCheckout",
        // The Returns page: find the sale, what is still returnable, and today's refunds.
        "posByInvoice",
        "getReturnable",
        "history",
        "listRefunds",
        // SH1 #530: the desktop Sales page. A reprint is recorded on the sale; the counter reads
        // the sale's activity and adds notes to it.
        "recordReprint",
        "historyActivity",
        "addNote",
      ],
    ],
    // `approve` takes the approver co-sign on the counter (P2b #103); `prepare` is the Returns page.
    [RefundRequestsController, ["list", "prepare", "approve"]],
    // Customer payments: the counter reads what a customer owes and takes or reverses a payment
    // (cash by signed command into the drawer). Credit settings stay on the web.
    [CustomersController, ["search", "getOne", "account", "recordPayment", "voidPayment"]],
    // C1 #397: the counter reads a member's points and tier and signs customers up. Adjusting,
    // the owner's hand-set tier, leaving and the settings stay on the web.
    [CustomerLoyaltyController, ["get", "enrol", "requestCode", "verifyCode"]],
    // Tier badges beside the names in the counter's customer search.
    [LoyaltyController, ["badges"]],
    [PrescriptionsController, ["search", "getOne", "rules"]],
    [TerminalCommandsController, ["prepare", "execute", "cosign"]],
    // P6 #52: `report` is "Something doesn't match"; answering it (`dismiss`) and reading it stay on the web.
    [CounterWorkController, ["list", "imports", "detail", "report"]],
    [DashboardController, ["getCounterAttention", "getCounterWebTaskCount"]],
    // N1 #391: the counter's drawer and banner (counter notices only) and read / dismiss / snooze.
    [NotificationsController, ["counterList", "counterSync"]],
    [TenantController, ["myPermissions"]],
    // UI1 #205: the pharmacy brand (accent, counter theme default and lock). Reading only.
    [TenantAppearanceController, ["get"]],
    // The Stock page reads; every stock change goes through the signed command above.
    [
      InventoryController,
      ["stockByProduct", "productStock", "branchAvailability", "writeOffPolicy"],
    ],
    // PD1 #559: a scan no product has, for the web's work queue. Giving it to a product stays on the web.
    [ProductsController, ["reportUnknownBarcode"]],
    [OfflineAssignmentController, ["view"]],
    [TillShiftsController, ["current", "list", "detail", "open", "close"]],
    [OfflineAuthorityController, ["prepare", "issue"]],
    // P5 #51: the nominated counter uploads its offline journal.
    [OfflineJournalController, ["sync"]],
    [OfflineJournalRecoveryController, ["chain", "report", "status", "complete"]],
    [OfflineCounterRestoreController, ["report", "status"]],
    // P5 #51: approved stock-case plans and the batches to count. Approving stays on the web, and
    // the plan executes through the signed command above, never its own route.
    [StockCasesController, ["ready"]],
    // W5 #67 (D-W3): the counter reads the counts it opens and enters lines while one is open.
    // Starting, submitting and completing go through the signed command above, never these routes.
    [StocktakesController, ["list", "getOne", "upsertLines"]],
    [
      TerminalEnrollmentController,
      [
        "enrollmentStatus",
        "recordAttendance",
        "endSession",
        "testReceipt",
        "checkIn",
        "credential",
        "setPin",
        "prepare",
      ],
    ],
  ];

  it.each(counterRoutes)("marks exactly the counter's own %p routes", (controller, methods) => {
    const all = Object.getOwnPropertyNames(controller.prototype).filter(
      (name) => name !== "constructor",
    );
    expect(all.filter((name) => marked(controller, name, COUNTER_ROUTE_KEY)).sort()).toEqual(
      [...methods].sort(),
    );
  });

  it("keeps opening sessions, offline activation and account changes password-only", () => {
    for (const method of ["beginSession", "finishSession", "beginEnrollment", "finishEnrollment"])
      expect(marked(TerminalEnrollmentController, method, COUNTER_ROUTE_KEY)).toBe(false);
    for (const method of ["prepare", "activate"])
      expect(marked(OfflineActivationController, method, COUNTER_ROUTE_KEY)).toBe(false);
    for (const method of ["logoutAll", "changePassword", "me", "revokeMySession"])
      expect(marked(AuthController, method, COUNTER_ROUTE_KEY)).toBe(false);
  });

  it("leaves only the two PIN sign-in steps public on the terminal controller", () => {
    const all = Object.getOwnPropertyNames(TerminalEnrollmentController.prototype);
    expect(
      all.filter((name) => marked(TerminalEnrollmentController, name, IS_PUBLIC_KEY)).sort(),
    ).toEqual(["beginPinSession", "finishPinSession"]);
  });
});
