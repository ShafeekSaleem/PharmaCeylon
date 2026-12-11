import { render, screen, waitFor } from "@testing-library/react";
import { fetchLoyaltyReport } from "../lib/fetchers";
import { LoyaltyReportSection, monthLabel } from "./loyalty-report-section";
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
    expect(screen.getByText("2 left in this range")).toBeTruthy();
    expect(screen.getByText("38")).toBeTruthy();
    expect(screen.getByText("48,500 pts not yet spent")).toBeTruthy();
    expect(screen.getByText("41%")).toBeTruthy();
    expect(screen.getByText("1 up, 1 down in this range.")).toBeTruthy();
    expect(screen.getByText("Nimal Perera")).toBeTruthy();
    expect(screen.getByText("Moved back after a refund")).toBeTruthy();
    expect(screen.getByText("64 with no sale in 90 days, by the branch they last used.")).toBeTruthy();
    expect(screen.getByLabelText("Members 41%, walk-ins 59%")).toBeTruthy();

    await waitFor(() =>
      expect(onExport).toHaveBeenLastCalledWith(
        expect.objectContaining({
          filename: "loyalty-30d.csv",
          rows: expect.arrayContaining([["2026-12", 1900, 600, 100]]),
        }),
      ),
    );
  });

  it("says so when there are no tier moves", async () => {
    fetchReport.mockResolvedValue({ ...loyaltyReport, tierMovements: { up: 0, down: 0, items: [] } });
    render(<LoyaltyReportSection days={7} onExportData={jest.fn()} />);
    expect(await screen.findByText("No member changed tier in this range.")).toBeTruthy();
  });

  it("shows the error when the report doesn't load", async () => {
    fetchReport.mockRejectedValue(new Error("Forbidden"));
    render(<LoyaltyReportSection days={30} onExportData={jest.fn()} />);
    expect(await screen.findByText("Forbidden")).toBeTruthy();
  });

  it("names the month", () => {
    expect(monthLabel("2026-12")).toMatch(/Dec/);
  });
});
