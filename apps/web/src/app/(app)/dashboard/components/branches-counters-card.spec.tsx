import { render, screen, within } from "@testing-library/react";
import { BranchesCountersCard } from "./branches-counters-card";
import type { CounterStatusRow } from "../lib/counter-status";

const counter = (registerId: string, health: CounterStatusRow["health"]): CounterStatusRow => ({
  registerId,
  label: registerId,
  health,
  lastSyncAt: null,
  openStockCases: 0,
  detail: null,
  unsyncedSales: null,
});

it("counts counters by state and lists each branch's counters as coloured chips", () => {
  render(
    <BranchesCountersCard
      canManage
      rows={[
        {
          id: "colombo",
          name: "Colombo",
          counters: [counter("Counter 1", "online"), counter("Counter 2", "quiet")],
        },
        { id: "kandy", name: "Kandy", counters: [counter("Counter 3", "sync_stopped")] },
        { id: "galle", name: "Galle", counters: [] },
      ]}
    />,
  );
  const stats = screen.getByText("Checked in").closest("dl")!;
  expect(within(stats).getByText("Counters").nextSibling).toHaveTextContent("3");
  expect(within(stats).getByText("Checked in").nextSibling).toHaveTextContent("1");
  expect(within(stats).getByText("Delayed").nextSibling).toHaveTextContent("1");
  expect(within(stats).getByText("Need a look").nextSibling).toHaveTextContent("1");
  const branches = within(screen.getByRole("list", { name: "Counters by branch" })).getAllByRole(
    "listitem",
  );
  expect(branches[0]).toHaveTextContent("Counter 2Check-in delayed");
  expect(branches[1]).toHaveTextContent("Counter 3Sync stopped");
  expect(branches[2]).toHaveTextContent("No active counters");
  expect(screen.getByRole("link", { name: /Manage counters/ })).toHaveAttribute(
    "href",
    "/settings/counters",
  );
});
