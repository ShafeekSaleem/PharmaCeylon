import type { SupplierListItem } from "./types";
import {
  chipCounts,
  chipFromParams,
  lastOrderLines,
  owedNote,
  supplierAlertLine,
  supplierNextStep,
  supplierSubLine,
} from "./supplier-rows";

function supplier(overrides: Partial<SupplierListItem> = {}): SupplierListItem {
  return {
    id: "s1",
    code: "SUP-003",
    name: "Colombo Medical",
    type: "wholesaler",
    status: "active",
    isActive: true,
    phone: null,
    email: null,
    contactName: null,
    leadTimeDays: 3,
    paymentTermsDays: 14,
    outstanding: 0,
    overdueAmount: 0,
    dueLabel: null,
    lastOrderAt: null,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("chips", () => {
  it("counts each status and suppliers with overdue bills", () => {
    const rows = [
      supplier(),
      supplier({ id: "2", status: "on_hold" }),
      supplier({ id: "3", status: "inactive" }),
      supplier({ id: "4", overdueAmount: 10, outstanding: 10 }),
    ];
    expect(chipCounts(rows)).toEqual({ all: 4, active: 2, on_hold: 1, inactive: 1, overdue: 1 });
  });

  it("reads old links", () => {
    expect(chipFromParams(new URLSearchParams("status=on_hold"))).toBe("on_hold");
    expect(chipFromParams(new URLSearchParams("overdue=1"))).toBe("overdue");
    expect(chipFromParams(new URLSearchParams("status=bogus"))).toBeNull();
  });
});

describe("row lines", () => {
  it("names the code and type, and what is owed", () => {
    expect(supplierSubLine(supplier())).toBe("SUP-003 · Wholesaler");
    expect(owedNote(supplier())).toEqual({ text: "Nothing owed", late: false });
    expect(owedNote(supplier({ outstanding: 100, overdueAmount: 100, dueLabel: "Overdue 11 days" }))).toEqual({
      text: "Overdue 11 days",
      late: true,
    });
    expect(owedNote(supplier({ outstanding: 100, dueLabel: "Due 25 Dec" })).late).toBe(false);
  });

  it("says when the last order was and how many this month", () => {
    expect(lastOrderLines(supplier())).toEqual({ date: "No orders yet", month: null });
    expect(lastOrderLines(supplier({ lastOrderAt: "2026-12-05T10:00:00Z", ordersThisMonth: 2 })).month).toBe(
      "2 orders this month",
    );
    expect(lastOrderLines(supplier({ lastOrderAt: "2026-10-05T10:00:00Z", ordersThisMonth: 0 })).month).toBeNull();
  });
});

describe("next step and alert", () => {
  it("pays overdue bills first, then orders from active suppliers", () => {
    const both = { canPay: true, canOrder: true };
    expect(supplierNextStep(supplier({ overdueAmount: 5 }), both).label).toBe("Record payment");
    expect(supplierNextStep(supplier({ overdueAmount: 5 }), { canPay: false, canOrder: true })).toEqual({
      kind: "order",
      label: "New order",
      href: "/purchasing?action=create-po&supplierId=s1",
    });
    expect(supplierNextStep(supplier({ status: "on_hold" }), both).label).toBe("View");
  });

  it("names overdue bills and a supplier on hold", () => {
    const rows = [
      supplier({ overdueAmount: 1 }),
      supplier({ id: "2", overdueAmount: 1 }),
      supplier({ id: "3", name: "Astron", status: "on_hold" }),
    ];
    expect(supplierAlertLine(rows)).toBe("2 suppliers have overdue bills · Astron is on hold");
    expect(supplierAlertLine([supplier()])).toBeNull();
  });
});
