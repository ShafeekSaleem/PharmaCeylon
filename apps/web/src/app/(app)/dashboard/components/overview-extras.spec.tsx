import { fireEvent, render, screen } from "@testing-library/react";
import { Connectivity, PendingApprovals } from "./overview-extras";
import type { CounterStatusRow } from "../lib/counter-status";
import { useDailyWork } from "../hooks/use-daily-work";
jest.mock("../hooks/use-daily-work", () => ({ useDailyWork: jest.fn() }));
it("distinguishes unavailable branches and unconfigured ones and promotes sync problems", () => {
  const counter: CounterStatusRow = {
    label: "Front",
    registerId: "desk",
    health: "quiet",
    lastSyncAt: null,
    openStockCases: 1,
    unsyncedSales: { count: 2, totalMinor: 15000, reportedAt: 5000 },
    detail: null,
  };
  const open = jest.fn();
  render(
    <Connectivity
      loading={false}
      open={open}
      rows={[
        { id: "a", name: "Main", counters: [] },
        { id: "b", name: "Beach", counters: null },
        { id: "c", name: "Fort", counters: [counter] },
      ]}
    />,
  );
  expect(screen.getByText("Unavailable")).toBeInTheDocument();
  expect(screen.getByText("Set up counters")).toBeInTheDocument();
  const first = screen.getAllByRole("button")[0];
  expect(first).toHaveTextContent("2 unsynced · LKR 150");
  fireEvent.click(first);
  expect(open).toHaveBeenCalledWith("c", "/settings/counters");
});
it("marks incomplete approval totals and opens the original request in its branch", () => {
  const open = jest.fn();
  (useDailyWork as jest.Mock).mockReturnValue({
    data: {
      total: 5,
      truncated: true,
      branches: [{ status: "error" }],
      items: [
        {
          id: "1",
          branchId: "b",
          title: "Review transfer",
          href: "/transfers/1",
        },
      ],
    },
  });
  render(
    <PendingApprovals current={false} branchId="a" open={open} refresh={2} />,
  );
  expect(useDailyWork).toHaveBeenCalledWith("a", "2", "approvals", 4, {
    scope: "branches",
  });
  expect(screen.getByText(/At least 5/)).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent(
    "Some branches are unavailable",
  );
  fireEvent.click(screen.getByRole("button"));
  expect(open).toHaveBeenCalledWith("b", "/transfers/1");
});
