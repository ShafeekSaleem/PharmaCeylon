import { render, screen, waitFor, within } from "@testing-library/react";
import { fetchLoyaltyReport } from "../lib/fetchers";
import { LoyaltyReportSection, barLabel, monthLabel } from "./loyalty-report-section";
import { loyaltyReport } from "./loyalty-report-fixture";

jest.mock("../lib/fetchers", () => ({ fetchLoyaltyReport: jest.fn() }));

const fetchReport = fetchLoyaltyReport as jest.MockedFunction<typeof fetchLoyaltyReport>;

describe("LoyaltyReportSection (C1 #397 phase 6)", () => {
  beforeEach(() => fetchReport.mockReset());

  it("shows members, points owed, member share and the detail cards", async () => {
    fetchReport.mockResolvedValue(loyaltyReport);
    const onExport = jest.fn();
    render(<LoyaltyReportSection days={30} onExportData={onExport} />);

    expect(await screen.findByText("1,240")).toBeTruthy();
    expect(fetchReport).toHaveBeenCalledWith(30);
    expect(screen.getByText("38 joined, 2 left in these 30 days")).toBeTruthy();
    expect(screen.getByText("LKR 48,500.00")).toBeTruthy();
    expect(screen.getByText("48,500 pts not used yet")).toBeTruthy();
    expect(screen.getByText("41%")).toBeTruthy();
    expect(screen.getByText("Points expiring in 30 days").nextSibling?.textContent).toBe("1,500");
    expect(screen.getByText("12 members")).toBeTruthy();
    expect(screen.getByRole("img", { name: /Earned 1,900 pts in Dec/ })).toBeTruthy();
    expect(screen.queryByRole("img", { name: /Expired .* in Jul/ })).toBeNull();

    const moves = within(screen.getByRole("region", { name: "Tier moves" }));
    expect(moves.getByText("1 up, 1 down")).toBeTruthy();
    expect(moves.getByRole("link", { name: "Nimal Perera" }).getAttribute("href")).toBe("/customers/c1");
    expect(moves.queryByText("Moved up")).toBeNull();
    expect(moves.getByText("Moved back after a refund")).toBeTruthy();

    expect(screen.getByText("Members 41%")).toBeTruthy();
    expect(screen.getByText("Walk-ins 59%")).toBeTruthy();
    expect(screen.getByText("64 members, by the branch they last used")).toBeTruthy();
    expect(screen.getByRole("link", { name: "See the 64 members" }).getAttribute("href")).toBe("/customers?loyalty=lapsing");

    await waitFor(() =>
      expect(onExport).toHaveBeenLastCalledWith(
        expect.objectContaining({
          filename: "rewards-30d.csv",
          rows: expect.arrayContaining([["2026-12", 1900, 600, 100]]),
        }),
      ),
    );
  });

  it("says so when there are no tier moves", async () => {
    fetchReport.mockResolvedValue({ ...loyaltyReport, tierMovements: { up: 0, down: 0, items: [] } });
    render(<LoyaltyReportSection days={7} onExportData={jest.fn()} />);
    expect(await screen.findByText("No member changed tier in these dates.")).toBeTruthy();
  });

  it("keeps the dates and the export with the figures on screen while a new range loads", async () => {
    fetchReport.mockResolvedValue(loyaltyReport);
    const onExport = jest.fn();
    const { rerender } = render(<LoyaltyReportSection days={30} onExportData={onExport} />);
    await screen.findByText("38 joined, 2 left in these 30 days");
    let answer: (report: typeof loyaltyReport) => void = () => undefined;
    fetchReport.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    rerender(<LoyaltyReportSection days={90} onExportData={onExport} />);
    expect(fetchReport).toHaveBeenLastCalledWith(90);
    expect(screen.getByText("38 joined, 2 left in these 30 days")).toBeTruthy();
    expect(onExport).toHaveBeenLastCalledWith(expect.objectContaining({ filename: "rewards-30d.csv" }));
    answer({ ...loyaltyReport, members: { ...loyaltyReport.members, joined: 90 } });
    expect(await screen.findByText("90 joined, 2 left in these 90 days")).toBeTruthy();
    await waitFor(() => expect(onExport).toHaveBeenLastCalledWith(expect.objectContaining({ filename: "rewards-90d.csv" })));
  });

  it("says nobody has stayed away, not that everyone has bought", async () => {
    fetchReport.mockResolvedValue({ ...loyaltyReport, lapsing: { ...loyaltyReport.lapsing, total: 0, byBranch: [] } });
    render(<LoyaltyReportSection days={30} onExportData={jest.fn()} />);
    expect(await screen.findByText(`No member has been away for ${loyaltyReport.lapsing.days} days`)).toBeTruthy();
  });

  it("shows the error when the report doesn't load", async () => {
    fetchReport.mockRejectedValue(new Error("Forbidden"));
    render(<LoyaltyReportSection days={30} onExportData={jest.fn()} />);
    expect(await screen.findByText("Forbidden")).toBeTruthy();
  });

  it("leaves Expired out of the chart when no points did", async () => {
    fetchReport.mockResolvedValue({ ...loyaltyReport, byMonth: loyaltyReport.byMonth.map((m) => ({ ...m, expired: 0 })) });
    render(<LoyaltyReportSection days={30} onExportData={jest.fn()} />);
    expect(await screen.findByText("None expired in these six months")).toBeTruthy();
    expect(screen.queryByText("Expired")).toBeNull();
  });

  it("keeps the figure over a bar short", () => {
    expect(barLabel(9999)).toBe("9,999");
    expect(barLabel(12_500)).toBe("12.5k");
  });

  it("names the month", () => {
    expect(monthLabel("2026-12")).toMatch(/Dec/);
  });
});
