import type { DailyWorkItem } from "@pharmaceylon/shared";
import { formatMoney } from "../ui/format";
import { approvalDetail, approvalFigure, approvalWho, longWaitCount } from "./presentation";

const HOUR = 60 * 60 * 1000;
const now = Date.parse("2026-12-16T12:00:00.000Z");

const row = (over: Partial<DailyWorkItem>) =>
  ({
    kind: "refund.approve",
    title: "Refund",
    detail: "Nimal Perera · LKR 1,250.50",
    requester: { id: "u1", name: "Nimal Perera" },
    branchName: "Galle Fort",
    ...over,
  }) as unknown as DailyWorkItem;

describe("Compact approval rows (Dec 15)", () => {
  it("takes a refund's money from its details and keeps the rest", () => {
    expect(approvalFigure(row({}))).toBe(formatMoney(1250.5));
    expect(approvalDetail(row({}))).toBe("Nimal Perera");
  });

  it("shows a write-off's units", () => {
    const writeOff = row({
      kind: "held_adjustment.approve",
      detail: "Panadol 500mg · 12 units · damaged",
    });
    expect(approvalFigure(writeOff)).toBe("12 units");
    expect(approvalDetail(writeOff)).toBe("Panadol 500mg · damaged");
  });

  it("shows no figure where the list has none, like a purchase order", () => {
    const order = row({ kind: "purchase_order.approve", detail: "Hemas Pharma" });
    expect(approvalFigure(order)).toBeNull();
    expect(approvalDetail(order)).toBe("Hemas Pharma");
  });

  it("says who asked, with the branch only across branches", () => {
    expect(approvalWho(row({}), false)).toBe("Nimal");
    expect(approvalWho(row({}), true)).toBe("Nimal · Galle Fort");
  });

  it("counts the approvals that have waited a day or more", () => {
    const rows = [30, 2, 25].map((hours) => ({
      item: row({ createdAt: new Date(now - hours * HOUR).toISOString() }),
    }));
    expect(longWaitCount(rows as never, now)).toBe(2);
  });
});
