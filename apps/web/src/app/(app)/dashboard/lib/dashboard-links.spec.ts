import { periodStart, reportDaysFor, scopedHref, withParams } from "./dashboard-links";

describe("dashboard links", () => {
  it("opens a report in the scope of the view the link sits on", () => {
    expect(scopedHref("/reports?category=sales&report=branch-sales", "branches")).toBe(
      "/reports?category=sales&report=branch-sales&scope=tenant",
    );
    expect(scopedHref("/reports?category=sales&report=sales-summary&days=7", "branch")).toBe(
      "/reports?category=sales&report=sales-summary&days=7&scope=branch",
    );
  });

  it("keeps a scope the link already set, and leaves other pages alone", () => {
    expect(scopedHref("/reports?category=sales&scope=branch", "branches")).toBe(
      "/reports?category=sales&scope=branch",
    );
    expect(scopedHref("/purchasing?status=overdue", "branches")).toBe("/purchasing?status=overdue");
    expect(scopedHref("/reports?category=sales", null)).toBe("/reports?category=sales");
  });

  it("adds missing parameters and keeps a hash", () => {
    expect(withParams("/settings/branches#targets", { tab: "targets" })).toBe(
      "/settings/branches?tab=targets#targets",
    );
    expect(withParams("/x?a=1", { a: "2", b: undefined })).toBe("/x?a=1");
  });

  it("picks the report range nearest the card's period", () => {
    expect(reportDaysFor("today")).toBe(7);
    expect(reportDaysFor("This week")).toBe(7);
    expect(reportDaysFor("this_month")).toBe(30);
    expect(reportDaysFor("This month")).toBe(30);
    expect(reportDaysFor(14)).toBe(30);
    expect(reportDaysFor(7)).toBe(7);
  });

  it("works out the first day of a card period", () => {
    expect(periodStart("today", "2026-12-21")).toBe("2026-12-21");
    expect(periodStart("week", "2026-12-21")).toBe("2026-12-15");
    expect(periodStart("month", "2026-12-21")).toBe("2026-12-01");
  });
});
