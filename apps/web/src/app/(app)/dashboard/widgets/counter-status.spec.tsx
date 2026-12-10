import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CounterStatusWidget } from "./counter-status";
import type { DashboardData } from "../hooks/use-dashboard-data";

const counters = jest.fn();
const journalStatus = jest.fn();
const shiftCash = jest.fn();
let permissionKeys = ["tenant.management", "reports.view"];
let rollout: unknown = { state: "live", liveSince: "2026-12-01T00:00:00Z", fallback: null };

jest.mock("../../settings/counters/counters-api", () => ({
  countersApi: {
    counters: () => counters(),
    journalStatus: () => journalStatus(),
    shiftCash: () => shiftCash(),
  },
}));
jest.mock("@/lib/permissions", () => ({
  usePermissions: () => ({ permissionKeys, accessResolved: true }),
}));
jest.mock("@/lib/branch-rollout", () => ({
  useBranchRollout: () => ({ rollout }),
  currentRollout: (r: unknown) => r,
}));
jest.mock("../components/dashboard-panel", () => ({
  DashboardPanel: ({ title, children, footerMeta }: { title: string; children: React.ReactNode; footerMeta?: string }) => (
    <section>
      <h2>{title}</h2>
      {children}
      <footer>{footerMeta}</footer>
    </section>
  ),
}));

const data = { branchId: "b1", lastUpdatedAt: "2026-12-07T06:00:00Z" } as unknown as DashboardData;
const now = Date.now();

beforeEach(() => {
  permissionKeys = ["tenant.management", "reports.view"];
  rollout = { state: "live", liveSince: "2026-12-01T00:00:00Z", fallback: null };
  counters.mockResolvedValue([
    {
      registerId: "r1",
      tillId: "t1",
      label: "Counter 1",
      isActive: true,
      hasHistory: true,
      hasOpenShift: true,
      openShift: null,
      terminal: {
        terminalId: "pc1",
        label: "Front PC",
        enrollmentId: "e1",
        enrolledAt: now,
        lastSeenAt: now - 30_000,
        appVersion: "1.0.0",
        hasOpenSession: true,
        offlineGrantExpiresAt: null,
        revokedKey: null,
      },
    },
  ]);
  journalStatus.mockResolvedValue({
    timezone: "Asia/Colombo",
    enrollments: [
      {
        enrollmentId: "e1",
        terminalId: "pc1",
        terminalLabel: "Front PC",
        registerId: "r1",
        current: true,
        revokedAt: null,
        retiredAt: null,
        head: null,
        lastReceivedAt: null,
        stoppedAt: null,
        openStockCases: 1,
      },
    ],
  });
  shiftCash.mockResolvedValue({
    days: 14,
    timeZone: "Asia/Colombo",
    kpis: { netVarianceMinor: -5000, openShifts: 1 },
    shifts: [
      {
        shiftId: "s1",
        shiftNumber: "S-0001",
        counterLabel: "Counter 1",
        staff: { id: "u1", name: "Nimal" },
        status: "closed",
        closedAt: "2026-12-06T10:00:00Z",
        varianceMinor: -5000,
      },
    ],
  });
});

it("shows each counter's state and stock cases without the shift cash footer (W9 #71)", async () => {
  render(<CounterStatusWidget data={data} />);
  const list = await screen.findByRole("list", { name: "Counter status" });
  expect(list).toHaveTextContent("Counter 1");
  expect(list).toHaveTextContent("Online");
  expect(list).toHaveTextContent("last sync Just now");
  expect(screen.getByText("1 offline sale waits on a stock case")).toBeInTheDocument();
  expect(screen.queryByLabelText("Cash variance by shift")).not.toBeInTheDocument();
  expect(shiftCash).not.toHaveBeenCalled();
  expect(screen.queryByTestId("fallback-active")).not.toBeInTheDocument();
});

it("pages counters independently of the stock case total", async () => {
  const [counter] = await counters();
  counters.mockResolvedValue(Array.from({ length: 4 }, (_, i) => ({
    ...counter,
    registerId: `r${i + 1}`,
    label: `Counter ${i + 1}`,
    terminal: i === 0 ? counter.terminal : null,
  })));

  render(<CounterStatusWidget data={data} />);
  expect(await screen.findByText("1–3 of 4 counters")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Previous page" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Next page" }));
  expect(screen.getByText("4–4 of 4 counters")).toBeInTheDocument();
  expect(screen.getByRole("list", { name: "Counter status" })).toHaveTextContent("Counter 4");
  expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();
  expect(screen.getByText("1 offline sale waits on a stock case")).toBeInTheDocument();
});

it("shows unsent offline sales as information, as the counter last reported them (W9 #71)", async () => {
  const [counter] = await counters();
  counters.mockResolvedValue([
    {
      ...counter,
      terminal: { ...counter.terminal, unsyncedSales: { count: 3, totalMinor: 125_050, reportedAt: now - 30_000 } },
    },
  ]);
  render(<CounterStatusWidget data={data} />);
  const note = await screen.findByTestId("unsynced-sales");
  expect(note).toHaveTextContent("3 offline sales");
  expect(note).toHaveTextContent("1,250.50");
  expect(note).toHaveTextContent("just now");
});

it("says nothing about unsent sales when no counter reports any", async () => {
  render(<CounterStatusWidget data={data} />);
  await screen.findByRole("list", { name: "Counter status" });
  expect(screen.queryByTestId("unsynced-sales")).not.toBeInTheDocument();
});

it("says when the web checkout fallback is on", async () => {
  rollout = {
    state: "fallback",
    liveSince: "2026-12-01T00:00:00Z",
    fallback: { startedAt: "2026-12-07T00:00:00Z", endsAt: "2026-12-08T00:00:00Z" },
  };
  render(<CounterStatusWidget data={data} />);
  expect(await screen.findByTestId("fallback-active")).toHaveTextContent("Web checkout fallback is on");
});

it("skips the shift cash read without reports access", async () => {
  permissionKeys = ["tenant.management"];
  render(<CounterStatusWidget data={data} />);
  await screen.findByRole("list", { name: "Counter status" });
  expect(shiftCash).not.toHaveBeenCalled();
  expect(screen.queryByLabelText("Cash variance by shift")).not.toBeInTheDocument();
});

it("reads nothing without branch management access", async () => {
  permissionKeys = ["sales.view"];
  render(<CounterStatusWidget data={data} />);
  expect(screen.getByText(/needs branch management access/)).toBeInTheDocument();
  await waitFor(() => expect(counters).not.toHaveBeenCalled());
});
