import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BranchPerformanceCard, type BranchPerformanceInput } from "./branch-performance-card";
import type { BranchPerformanceRow } from "../hooks/use-dashboard-data";

const branch = (id: string, sales: number, previous: number): BranchPerformanceInput => ({
  id,
  name: id,
  timezone: "Asia/Colombo",
  sales: { sales, previousSales: previous, dailyTarget: null },
  stockouts: id === "kandy" ? 3 : 0,
  overdueWork: 2,
  lastCheckIn: null,
});

const month = (branchId: string, achievementPct: number | null): BranchPerformanceRow => ({
  branchId,
  code: branchId,
  name: branchId,
  city: null,
  todaySales: 0,
  todayTxnCount: 0,
  monthSales: 500,
  monthTxnCount: 5,
  targetAmount: achievementPct == null ? null : 1000,
  achievementPct,
  vsPrevMonthPct: null,
  manager: null,
  targetId: null,
});

beforeEach(() => {
  jest.useFakeTimers({ now: new Date("2026-12-15T12:00:00Z") });
});
afterEach(() => jest.useRealTimers());

it("shows today's sales, this month against target and a status for each branch", () => {
  const onOpen = jest.fn();
  render(
    <BranchPerformanceCard
      rows={[branch("colombo", 1000, 800), branch("kandy", 400, 500)]}
      month={new Map([["colombo", month("colombo", 60)], ["kandy", month("kandy", 10)]])}
      ownerReport
      canSetTargets
      onOpenBranch={onOpen}
      onSwitchBranch={jest.fn()}
    />,
  );
  const stats = screen.getByText("Branches").closest("dl")!;
  expect(within(stats).getByText("On track this month").nextSibling).toHaveTextContent("1");
  expect(within(stats).getByText("Behind target").nextSibling).toHaveTextContent("1");
  const rows = screen.getAllByRole("row").slice(1);
  expect(rows[0]).toHaveTextContent(/colombo.*Best/);
  expect(rows[0]).toHaveTextContent("+25% vs yesterday");
  expect(rows[0]).toHaveTextContent("On track");
  expect(rows[1]).toHaveTextContent("-20% vs yesterday");
  expect(rows[1]).toHaveTextContent("Below target");
  expect(screen.getByRole("link", { name: "View 3 stockouts at kandy" })).toHaveAttribute(
    "href",
    "/inventory?view=out",
  );
  expect(screen.getByRole("link", { name: /Set targets/ })).toHaveAttribute(
    "href",
    "/settings/branches#targets",
  );
});

it("pages after four branches and opens a branch from its name", async () => {
  jest.useRealTimers();
  const user = userEvent.setup();
  const onOpen = jest.fn();
  render(
    <BranchPerformanceCard
      rows={["a", "b", "c", "d", "e"].map((id, i) => branch(id, 100 - i, 50))}
      month={null}
      ownerReport={false}
      canSetTargets={false}
      onOpenBranch={onOpen}
      onSwitchBranch={jest.fn()}
    />,
  );
  expect(screen.getAllByRole("row")).toHaveLength(5);
  expect(screen.getByText("1–4 of 5 branches")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: /Set targets/ })).toBeNull();
  await user.click(screen.getByRole("button", { name: /^a/ }));
  expect(onOpen).toHaveBeenCalledWith("a");
});
