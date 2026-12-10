import { dashboardRefreshLabel } from "./dashboard-header";

describe("dashboardRefreshLabel", () => {
  const refreshed = "2026-12-10T04:00:00.000Z";
  const clock = Date.parse(refreshed);
  const zone = "Asia/Colombo";

  it("shows a short relative label for an initial or manual refresh", () => {
    expect(dashboardRefreshLabel(refreshed, zone, clock + 59_000)).toBe(
      "Updated just now",
    );
    expect(dashboardRefreshLabel(refreshed, zone, clock + 5 * 60_000)).toBe(
      "Last refreshed 5 min ago",
    );
  });

  it("switches to the branch clock for older and background refreshes", () => {
    expect(dashboardRefreshLabel(refreshed, zone, clock + 15 * 60_000)).toMatch(
      /Last refreshed 9:30/,
    );
    expect(dashboardRefreshLabel(refreshed, zone, clock, false)).toMatch(
      /Last refreshed 9:30/,
    );
    expect(dashboardRefreshLabel(refreshed, zone, clock + 86_400_000)).toMatch(
      /10 Dec.*9:30/,
    );
  });

  it("omits invalid refresh timestamps", () => {
    expect(dashboardRefreshLabel("invalid", zone, clock)).toBeNull();
  });
});
