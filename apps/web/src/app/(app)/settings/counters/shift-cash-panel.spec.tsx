import { render, screen } from "@testing-library/react";
import type { ShiftCashReportResponse } from "../../reports/lib/types";
import { ShiftCashPanel, varianceText } from "./shift-cash-panel";

const at = Date.UTC(2026, 11, 5, 6, 0);
const base = {
  branchId: "b",
  branchName: "Main",
  registerId: "r",
  terminalId: "t",
  terminalLabel: "PC",
  counterLabel: "Counter 1",
  staff: { id: "u", name: "Nimal" },
  openedOffline: false,
  closedOffline: false,
  openedAt: new Date(at).toISOString(),
  openingCashMinor: 500000,
  varianceNote: null,
};
const view = {
  days: 14,
  timeZone: "Asia/Colombo",
  kpis: {
    openShifts: 1,
    shiftsWithVariance: 1,
    netVarianceMinor: -5000,
    offlineShifts: 1,
  },
  shifts: [
    {
      ...base,
      shiftId: "1",
      shiftNumber: "S-0001",
      status: "open",
      openedOffline: true,
      closedAt: null,
      expectedCashMinor: 500000,
      countedCashMinor: null,
      varianceMinor: null,
    },
    {
      ...base,
      shiftId: "2",
      shiftNumber: "S-0002",
      status: "closed",
      closedAt: new Date(at + 1000).toISOString(),
      expectedCashMinor: 1000000,
      countedCashMinor: 995000,
      varianceMinor: -5000,
      varianceNote: "Change owed",
    },
  ],
} as unknown as ShiftCashReportResponse;

describe("ShiftCashPanel", () => {
  it("formats differences", () => {
    expect(varianceText(0)).toBe("Balanced");
    expect(varianceText(-5000)).toBe("Short LKR 50.00");
    expect(varianceText(2000)).toBe("Over LKR 20.00");
    expect(varianceText(null)).toBe("—");
  });

  it("shows shifts as of last sync, flags offline-opened and differences, and enables nothing", () => {
    render(<ShiftCashPanel view={view} failed={false} now={new Date(at)} />);
    expect(
      screen.getByText(/As of each counter.s last sync/),
    ).toBeInTheDocument();
    expect(screen.getByText(/opened offline/)).toBeInTheDocument();
    expect(
      screen.getByText(/Open — counted cash appears when it closes/),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Short LKR 50.00").length).toBeGreaterThan(0);
    expect(screen.getByText("Change owed")).toBeInTheDocument();
    expect(
      screen.getByText(/1 open · 1 closed with a difference/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(/done on the counter/)).toBeInTheDocument();
  });

  it("handles loading, empty and failure", () => {
    const { rerender } = render(<ShiftCashPanel view={null} failed={false} />);
    expect(screen.getByText("Checking…")).toBeInTheDocument();
    rerender(<ShiftCashPanel view={{ ...view, shifts: [] }} failed={false} />);
    expect(screen.getByText(/No shifts at this branch/)).toBeInTheDocument();
    rerender(<ShiftCashPanel view={null} failed />);
    expect(screen.getByText(/Couldn.t read shift cash/)).toBeInTheDocument();
  });
});
