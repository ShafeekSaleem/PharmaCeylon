import { ALERTS_PAGE_SIZE, nextAlertsSkip, type NotificationsResponse } from "./notifications";

function page(skip: number, count: number, filteredTotal: number): NotificationsResponse {
  return {
    items: Array.from({ length: count }, (_, index) => ({ id: `a${skip + index}` })) as never,
    filteredTotal,
    total: filteredTotal,
    unread: 0,
    actionRequired: 0,
    skip,
    take: ALERTS_PAGE_SIZE,
  };
}

describe("nextAlertsSkip (Dec 14 review: older alerts)", () => {
  it("asks for the next page while alerts are left", () => {
    expect(nextAlertsSkip(page(0, 50, 120))).toBe(50);
    expect(nextAlertsSkip(page(50, 50, 120))).toBe(100);
  });

  it("stops once every alert is loaded, or a page comes back empty", () => {
    expect(nextAlertsSkip(page(100, 20, 120))).toBeUndefined();
    expect(nextAlertsSkip(page(0, 12, 12))).toBeUndefined();
    expect(nextAlertsSkip(page(50, 0, 120))).toBeUndefined();
  });
});
