import { fireEvent, render, screen, within } from "@testing-library/react";
import type { DailyWorkItem, DailyWorkResponse } from "@pharmaceylon/shared";
import { DailyWorkWorkspace } from "./daily-work-workspace";
import { useDailyWork } from "../hooks/use-daily-work";

jest.mock("@/lib/permissions", () => ({
  usePermissions: () => ({ permissionKeys: ["tenant.management"], hasLoadedOnce: true }),
}));
jest.mock("@/lib/use-auth", () => ({
  useAuth: () => ({ setBranchId: jest.fn() }),
}));
jest.mock("../lib/pos-links", () => ({
  usePosHidden: () => false,
  dashboardHref: (href: string) => href,
}));
jest.mock("../hooks/use-daily-work", () => ({ useDailyWork: jest.fn() }));

const mockedWork = jest.mocked(useDailyWork);

const blocked: DailyWorkItem = {
  id: "ret:1",
  kind: "goods_return.approve",
  where: "web",
  category: "returns",
  title: "Review supplier return",
  detail: "Supplier",
  reference: "SR-1",
  status: "pending_approval",
  href: "/returns?x=1",
  action: "View request",
  createdAt: "2026-12-01T10:00:00Z",
  dueAt: "2026-12-01T18:29:59.999Z",
  owner: "You",
  mine: true,
  approval: true,
  blocked: true,
  overdue: true,
  priority: 1,
};

const ready: DailyWorkItem = {
  ...blocked,
  id: "po:1",
  kind: "purchase_order.receive",
  blocked: false,
  approval: false,
  title: "Receive purchase order",
  reference: "PO-1",
  action: "Review order",
};

const response: DailyWorkResponse = {
  items: [ready, blocked],
  total: 2,
  page: 1,
  pageSize: 8,
  counts: { all: 2, mine: 1, approvals: 0, overdue: 1, counter: 0, blocked: 1 },
  categories: { purchasing: 1, returns: 1 },
  asOf: "2026-12-02T14:00:00Z",
  timezone: "Asia/Colombo",
  branchName: "Kandy",
  counterLive: false,
};

beforeEach(() => {
  sessionStorage.clear();
  mockedWork.mockReturnValue({
    data: response,
    error: null,
    loading: false,
    page: 1,
    filter: "all",
    category: "",
    reload: jest.fn(),
    setPage: jest.fn(),
    selectFilter: jest.fn(),
    selectCategory: jest.fn(),
  });
});

it("renders six view chips including blocked counts", () => {
  render(
    <DailyWorkWorkspace
      role="manager"
      branchId="b1"
      refreshKey={null}
      overview={false}
    />,
  );
  expect(screen.getByRole("button", { name: /Blocked/ })).toHaveTextContent("1");
  expect(screen.getByRole("button", { name: /All work/ })).toHaveTextContent("2");
});

it("renders blocked filter rows with self-approval copy and permission key", () => {
  mockedWork.mockReturnValue({
    data: { ...response, items: [blocked], total: 1 },
    error: null,
    loading: false,
    page: 1,
    filter: "blocked",
    category: "",
    reload: jest.fn(),
    setPage: jest.fn(),
    selectFilter: jest.fn(),
    selectCategory: jest.fn(),
  });
  render(
    <DailyWorkWorkspace
      role="manager"
      branchId="b1"
      refreshKey={null}
      overview={false}
    />,
  );
  expect(screen.getByText("Your request needs another approver.")).toBeInTheDocument();
  expect(screen.getByText(/returns\.approve at Kandy/)).toBeInTheDocument();
  expect(screen.queryByRole("columnheader", { name: "Owner" })).not.toBeInTheDocument();
});

it("shows blocked work in its own section inside All work", () => {
  render(
    <DailyWorkWorkspace
      role="manager"
      branchId="b1"
      refreshKey={null}
      overview={false}
    />,
  );
  expect(screen.getByText(/Blocked — can't be done yet/)).toBeInTheDocument();
  expect(screen.getByText("Review supplier return")).toBeInTheDocument();
});

it("shows the truncated banner when the overview response is capped", () => {
  mockedWork.mockReturnValue({
    data: { ...response, truncated: true, scope: "branches" },
    error: null,
    loading: false,
    page: 1,
    filter: "all",
    category: "",
    reload: jest.fn(),
    setPage: jest.fn(),
    selectFilter: jest.fn(),
    selectCategory: jest.fn(),
  });
  render(
    <DailyWorkWorkspace
      role="manager"
      branchId="b1"
      refreshKey={null}
      overview
    />,
  );
  expect(
    screen.getByText(/More work exists than Daily work can load at once/i),
  ).toBeInTheDocument();
});

it("client module filter leaves no rows when nothing matches the selection", () => {
  const mixed: DailyWorkResponse = {
    ...response,
    items: [ready],
    total: 1,
    counts: { ...response.counts, all: 1, blocked: 0 },
  };
  mockedWork.mockReturnValue({
    data: mixed,
    error: null,
    loading: false,
    page: 1,
    filter: "all",
    category: "",
    reload: jest.fn(),
    setPage: jest.fn(),
    selectFilter: jest.fn(),
    selectCategory: jest.fn(),
  });
  render(
    <DailyWorkWorkspace
      role="manager"
      branchId="b1"
      refreshKey={null}
      overview={false}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Filters" }));
  const panel = screen.getByRole("dialog", { name: "Filters" });
  const moduleSelect = within(panel)
    .getByRole("group", { name: "Module" })
    .querySelector("select")!;
  for (const option of Array.from(moduleSelect.options)) {
    option.selected = option.value === "counter";
  }
  fireEvent.change(moduleSelect);
  fireEvent.click(within(panel).getByRole("button", { name: "Apply" }));
  expect(screen.getByText("No work matches these filters")).toBeInTheDocument();
  expect(screen.getByText("Clear or change the filters to see more work.")).toBeInTheDocument();
});

function makePurchasingItems(count: number): DailyWorkItem[] {
  return Array.from({ length: count }, (_, i) => ({
    ...ready,
    id: `po:${i}`,
    reference: `PO-${i}`,
    category: "purchasing" as const,
    title: `Receive purchase order ${i}`,
  }));
}

it("shows filtered incomplete banner when single-branch client filters run on a partial load", () => {
  const loaded = makePurchasingItems(100);
  const capped: DailyWorkResponse = {
    ...response,
    items: loaded,
    total: 120,
    pageSize: 100,
    counts: { ...response.counts, all: 120 },
  };
  mockedWork.mockReturnValue({
    data: capped,
    error: null,
    loading: false,
    page: 1,
    filter: "all",
    category: "",
    reload: jest.fn(),
    setPage: jest.fn(),
    selectFilter: jest.fn(),
    selectCategory: jest.fn(),
  });
  render(
    <DailyWorkWorkspace
      role="manager"
      branchId="b1"
      refreshKey={null}
      overview={false}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Filters" }));
  const panel = screen.getByRole("dialog", { name: "Filters" });
  const moduleSelect = within(panel)
    .getByRole("group", { name: "Module" })
    .querySelector("select")!;
  fireEvent.change(moduleSelect, { target: { value: "purchasing" } });
  fireEvent.click(within(panel).getByRole("button", { name: "Apply" }));
  expect(
    screen.getByText(
      /Filtered results may be incomplete: only the first 100 of 120 items were loaded/i,
    ),
  ).toBeInTheDocument();
});

it("sends overview filters to the server and pages the server's result (W11 #145)", () => {
  const page: DailyWorkResponse = {
    ...response,
    scope: "branches",
    items: makePurchasingItems(8),
    total: 120,
    pageSize: 8,
    truncated: false,
    counts: { ...response.counts, all: 300 },
  };
  mockedWork.mockReturnValue({
    data: page,
    error: null,
    loading: false,
    page: 1,
    filter: "all",
    category: "",
    reload: jest.fn(),
    setPage: jest.fn(),
    selectFilter: jest.fn(),
    selectCategory: jest.fn(),
  });
  render(
    <DailyWorkWorkspace role="manager" branchId="b1" refreshKey={null} overview />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Filters" }));
  const panel = screen.getByRole("dialog", { name: "Filters" });
  const moduleSelect = within(panel)
    .getByRole("group", { name: "Module" })
    .querySelector("select")!;
  fireEvent.change(moduleSelect, { target: { value: "purchasing" } });
  fireEvent.click(within(panel).getByRole("button", { name: "Apply" }));
  const options = mockedWork.mock.calls.at(-1)?.[4];
  expect(options).toMatchObject({ scope: "branches", modules: ["purchasing"] });
  expect(options?.loadFullPage).toBeFalsy();
  expect(screen.getByText(/1–8 of 120 tasks/)).toBeInTheDocument();
  expect(screen.queryByText(/Filtered results may be incomplete/i)).not.toBeInTheDocument();
});

it("does not show filtered incomplete banner without client filters on a partial load", () => {
  const partial: DailyWorkResponse = {
    ...response,
    scope: "branches",
    items: makePurchasingItems(8),
    total: 120,
    pageSize: 8,
    truncated: false,
    counts: { ...response.counts, all: 120 },
  };
  mockedWork.mockReturnValue({
    data: partial,
    error: null,
    loading: false,
    page: 1,
    filter: "all",
    category: "",
    reload: jest.fn(),
    setPage: jest.fn(),
    selectFilter: jest.fn(),
    selectCategory: jest.fn(),
  });
  render(
    <DailyWorkWorkspace
      role="manager"
      branchId="b1"
      refreshKey={null}
      overview
    />,
  );
  expect(
    screen.queryByText(/Filtered results may be incomplete/i),
  ).not.toBeInTheDocument();
});

it("does not show filtered incomplete banner when the full server total is loaded", () => {
  const loaded = makePurchasingItems(50);
  const full: DailyWorkResponse = {
    ...response,
    scope: "branches",
    items: loaded,
    total: 50,
    pageSize: 100,
    counts: { ...response.counts, all: 50 },
  };
  mockedWork.mockReturnValue({
    data: full,
    error: null,
    loading: false,
    page: 1,
    filter: "all",
    category: "",
    reload: jest.fn(),
    setPage: jest.fn(),
    selectFilter: jest.fn(),
    selectCategory: jest.fn(),
  });
  render(
    <DailyWorkWorkspace
      role="manager"
      branchId="b1"
      refreshKey={null}
      overview
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Filters" }));
  const panel = screen.getByRole("dialog", { name: "Filters" });
  const moduleSelect = within(panel)
    .getByRole("group", { name: "Module" })
    .querySelector("select")!;
  fireEvent.change(moduleSelect, { target: { value: "purchasing" } });
  fireEvent.click(within(panel).getByRole("button", { name: "Apply" }));
  expect(
    screen.queryByText(/Filtered results may be incomplete/i),
  ).not.toBeInTheDocument();
});

it("offers Switch to branch in overview mode", () => {
  mockedWork.mockReturnValue({
    data: {
      ...response,
      scope: "branches",
      items: [{ ...ready, branchId: "galle", branchName: "Galle" }],
      branches: [],
    },
    error: null,
    loading: false,
    page: 1,
    filter: "all",
    category: "",
    reload: jest.fn(),
    setPage: jest.fn(),
    selectFilter: jest.fn(),
    selectCategory: jest.fn(),
  });
  render(
    <DailyWorkWorkspace
      role="manager"
      branchId="b1"
      refreshKey={null}
      overview
    />,
  );
  expect(screen.getByRole("button", { name: /Switch to Galle/i })).toBeInTheDocument();
});
describe("filtered incomplete banner follow-ups (#304 review)", () => {
  function renderFiltered(opts: { loading?: boolean; truncated?: boolean }) {
    const capped: DailyWorkResponse = {
      ...response,
      scope: "branches",
      items: makePurchasingItems(100),
      total: 120,
      pageSize: 100,
      truncated: opts.truncated ?? false,
      counts: { ...response.counts, all: 120 },
    };
    mockedWork.mockReturnValue({
      data: capped,
      error: null,
      loading: opts.loading ?? false,
      page: 1,
      filter: "all",
      category: "",
      reload: jest.fn(),
      setPage: jest.fn(),
      selectFilter: jest.fn(),
      selectCategory: jest.fn(),
    });
    render(<DailyWorkWorkspace role="manager" branchId="b1" refreshKey={null} overview />);
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    const panel = screen.getByRole("dialog", { name: "Filters" });
    const moduleSelect = within(panel)
      .getByRole("group", { name: "Module" })
      .querySelector("select")!;
    fireEvent.change(moduleSelect, { target: { value: "purchasing" } });
    fireEvent.click(within(panel).getByRole("button", { name: "Apply" }));
  }

  it("hides the banner while a reload is in flight", () => {
    renderFiltered({ loading: true });
    expect(screen.queryByText(/Filtered results may be incomplete/i)).not.toBeInTheDocument();
  });

  it("shows only the truncated banner when the response is capped", () => {
    renderFiltered({ truncated: true });
    expect(screen.getByText(/More work exists than Daily work can load at once/i)).toBeInTheDocument();
    expect(screen.queryByText(/Filtered results may be incomplete/i)).not.toBeInTheDocument();
  });
});

it("renders the shared W11 overview fixture (contract compatibility)", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const fs = require("node:fs") as typeof import("node:fs");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const path = require("node:path") as typeof import("node:path");
  const fixture = JSON.parse(
    fs.readFileSync(
      path.resolve(
        __dirname,
        "../../../../../../../packages/shared/fixtures/daily-work-w11-escalate-snooze-overview.json",
      ),
      "utf8",
    ),
  );
  mockedWork.mockReturnValue({
    data: fixture.overview,
    error: null,
    loading: false,
    page: 1,
    filter: "all",
    category: "",
    reload: jest.fn(),
    setPage: jest.fn(),
    selectFilter: jest.fn(),
    selectCategory: jest.fn(),
  });
  render(<DailyWorkWorkspace role="owner" branchId="b1" refreshKey={null} overview />);
  expect(screen.getAllByText(/PO-1012/).length).toBeGreaterThan(0);
  expect(screen.getByText(/Showing 2 of 3 branches/)).toBeInTheDocument();
});
