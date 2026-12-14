import { Prisma } from "@prisma/client";
import { SalesReviewService } from "./sales-review.service";

const tenantId = "11111111-1111-1111-1111-111111111111";
const branchId = "22222222-2222-2222-2222-222222222222";

function setup(
  options: {
    salesReview?: unknown;
    reviewedAt?: Date | null;
    counterPolicy?: unknown;
    settings?: Record<string, unknown>;
  } = {},
) {
  const branchRow = {
    id: branchId,
    name: "Nugegoda",
    city: "Nugegoda",
    pharmacyLicenceNo: "PH/WP/2024/0871",
    counterPolicy: options.counterPolicy ?? null,
    salesReview: options.salesReview ?? null,
    tenant: { displayName: "Lanka Care Pharmacy", currency: "LKR" },
  };
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([
      {
        sales_review: options.salesReview ?? null,
        sales_settings_reviewed_at: options.reviewedAt ?? null,
      },
    ]),
    branch: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
  };
  const prisma = {
    branch: { findFirst: jest.fn().mockResolvedValue(branchRow) },
    tenantSettings: {
      findUnique: jest.fn().mockResolvedValue({
        posMaxDiscountPercent: new Prisma.Decimal(10),
        approvalRequiredPurchaseOrderThreshold: new Prisma.Decimal(50000),
        purchasePriceVarianceTolerancePercent: new Prisma.Decimal(0),
        selfApprovalRoleKeys: ["owner", "manager"],
        receiptPaperSize: "80mm",
        receiptCopies: 1,
        receiptShowLogo: true,
        receiptShowVatBreakdown: true,
        receiptShowStaffName: true,
        receiptShowLoyaltyPoints: false,
        receiptFooterText: "Returns within 14 days with receipt",
        posDefaultPaymentMethod: "cash",
        ...options.settings,
      }),
    },
    offlineTerminalNomination: { findFirst: jest.fn().mockResolvedValue(null) },
    operationalTerminal: { findFirst: jest.fn() },
    $transaction: jest.fn((fn: (client: typeof tx) => unknown) => fn(tx)),
  };
  const audit = { log: jest.fn() };
  const service = new SalesReviewService(prisma as never, audit as never);
  return { service, prisma, tx, audit };
}

const rowValue = (
  view: Awaited<ReturnType<SalesReviewService["get"]>>,
  section: string,
  label: string,
) =>
  view.sections
    .find((s) => s.key === section)
    ?.rows.find((r) => r.label === label)?.value;

describe("SalesReviewService", () => {
  it("describes today's settings as four sections, none confirmed yet", async () => {
    const { service } = setup();
    const view = await service.get(tenantId, branchId);
    expect(view.sections.map((s) => s.key)).toEqual([
      "approvals",
      "receipts",
      "payments",
      "offline",
    ]);
    expect(view.confirmedCount).toBe(0);
    expect(rowValue(view, "approvals", "Discounts up to")).toBe(
      "10% without approval",
    );
    expect(rowValue(view, "approvals", "Purchase orders")).toBe(
      "Over LKR 50,000.00 need approval",
    );
    expect(
      rowValue(view, "approvals", "Price higher than the order on delivery"),
    ).toBe("Any rise needs approval");
    expect(rowValue(view, "receipts", "Paper")).toBe("80 mm roll, 1 copy");
    expect(rowValue(view, "receipts", "Shows")).toBe(
      "Logo, VAT breakdown, seller name",
    );
    // No stored policy: every online method is on, as today.
    expect(rowValue(view, "payments", "Turned on")).toBe(
      "Cash, Card, Mobile wallet and Customer credit",
    );
    expect(rowValue(view, "offline", "Sells offline")).toMatch(/^No/);
    expect(view.receipt).toEqual(
      expect.objectContaining({
        header: "Lanka Care Pharmacy",
        subline: "Nugegoda · PH/WP/2024/0871",
      }),
    );
  });

  it("reads ways to pay from the branch counter policy", async () => {
    const { service } = setup({
      counterPolicy: {
        schemaVersion: 2,
        onlinePaymentMethods: ["card"],
        offlineEnabled: false,
        offlineExternalCardEnabled: false,
        externalCardMerchants: [],
        registerNumbering: [],
      },
      settings: { posDefaultPaymentMethod: "card" },
    });
    const view = await service.get(tenantId, branchId);
    expect(rowValue(view, "payments", "Turned on")).toBe("Cash and Card");
    expect(rowValue(view, "payments", "New sales start as")).toBe("Card");
    expect(rowValue(view, "payments", "Card machine")).toBe("Not named yet");
  });

  it("records a confirmed section without finishing the step", async () => {
    const { service, tx, audit } = setup();
    await service.confirm(tenantId, branchId, "owner-1", ["receipts"]);
    const data = tx.branch.updateMany.mock.calls[0][0].data;
    expect(data.salesReview.receipts).toEqual({
      at: expect.any(String),
      by: "owner-1",
    });
    expect(data.salesSettingsReviewedAt).toBeUndefined();
    expect(audit.log).toHaveBeenCalledTimes(1);
    expect(audit.log.mock.calls[0][0].eventName).toBe(
      "onboarding.sales_review_confirmed",
    );
  });

  it("completes the sales settings step once every section is confirmed", async () => {
    const at = { at: "2026-12-13T10:00:00.000Z", by: "owner-1" };
    const { service, tx, audit } = setup({
      salesReview: { approvals: at, receipts: at },
    });
    await service.confirm(tenantId, branchId, "owner-1", [
      "payments",
      "offline",
    ]);
    const data = tx.branch.updateMany.mock.calls[0][0].data;
    expect(data.salesSettingsReviewedAt).toBeInstanceOf(Date);
    expect(audit.log.mock.calls.map((call) => call[0].eventName)).toEqual([
      "onboarding.sales_review_confirmed",
      "onboarding.sales_settings_confirmed",
    ]);
  });
});
