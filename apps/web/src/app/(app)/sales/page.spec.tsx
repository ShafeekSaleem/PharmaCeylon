import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import SalesHistory, { presetFor, presetRange } from "./sales-history";
import { apiJson } from "@/lib/auth-client";
import { salesHistoryQuery } from "./services/sales-api";
import type { SaleListRow, SalesHistoryPage, SalesHistoryViewCounts } from "./types";
import { DEFAULT_FILTERS } from "./constants";
import { registersForPicker } from "./register-options";
import { branchDateKey } from "@/lib/branch-date";

let branchId: string | null = "branch-a";
const push = jest.fn();
const replace = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }));
jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn(), apiFetch: jest.fn() }));
import { apiFetch } from "@/lib/auth-client";
jest.mock("@/lib/use-auth", () => ({ useAuth: () => ({ branchId }) }));
let mockPermissionKeys = ["sales.view", "customers.view"];
jest.mock("@/lib/permissions", () => ({
  usePermissions: () => ({ permissionKeys: mockPermissionKeys, loading: false, hasLoadedOnce: true }),
}));

function row(overrides: Partial<SaleListRow> = {}): SaleListRow {
  return {
    id: "sale-1",
    invoiceNo: "INV-2610-000042",
    status: "posted",
    soldAt: "2026-10-20T04:00:00.000Z",
    grandTotal: "1250.00",
    branch: { id: "branch-a", name: "Colombo" },
    itemCount: 3,
    customerName: "Kamala Silva",
    sellerName: "Nimal Perera",
    paymentMethods: ["cash", "card"],
    summary: "2× Paracetamol, 1× Cetirizine",
    channel: "desktop_online",
    terminal: { id: "term-1", label: "Front desk" },
    register: { id: "reg-1", tillId: "till-1", label: "Counter 1 Floor 2" },
    shift: {
      id: "shift-1",
      shiftNumber: "S-0042",
      openedAt: "2026-10-20T08:14:00.000Z",
      closedAt: null,
    },
    ...overrides,
  };
}

const OPTIONS = {
  branches: [
    { id: "branch-a", name: "Colombo" },
    { id: "branch-b", name: "Kandy" },
  ],
  sellers: [{ id: "user-cashier", fullName: "Nimal Perera" }],
  registers: [
    { registerId: "reg-1", tillId: "till-1", label: "Counter 1 Floor 2", branchId: "branch-a" },
    { registerId: "reg-2", tillId: "till-2", label: "Counter 1", branchId: "branch-b" },
  ],
  terminals: [
    { terminalId: "term-1", label: "Front desk", branchId: "branch-a" },
    { terminalId: "term-2", label: "Front desk", branchId: "branch-b" },
  ],
  shifts: [
    {
      shiftId: "shift-a",
      shiftNumber: "S-1",
      branchId: "branch-a",
      registerId: "reg-1",
      registerLabel: "Counter 1 Floor 2",
      openedAt: "2026-10-20T08:14:00.000Z",
      closedAt: null,
    },
    {
      shiftId: "shift-b",
      shiftNumber: "S-2",
      branchId: "branch-b",
      registerId: "reg-2",
      registerLabel: "Counter 1",
      openedAt: "2026-10-20T09:00:00.000Z",
      closedAt: null,
    },
  ],
};

let historyPages: SalesHistoryPage[];
let viewCounts: SalesHistoryViewCounts;

function historyCalls(): string[] {
  return jest
    .mocked(apiJson)
    .mock.calls.map(([path]) => String(path))
    .filter((path) => path.startsWith("/sales/history?"));
}

function lastHistoryQuery(): URLSearchParams {
  const calls = historyCalls();
  return new URLSearchParams(calls[calls.length - 1]!.split("?")[1]);
}

function viewCalls(): string[] {
  return jest
    .mocked(apiJson)
    .mock.calls.map(([path]) => String(path))
    .filter((path) => path.startsWith("/sales/history/views"));
}

function renderList(props: Partial<React.ComponentProps<typeof SalesHistory>> = {}) {
  return render(<SalesHistory showNeedsLook {...props} />);
}

beforeEach(() => {
  branchId = "branch-a";
  mockPermissionKeys = ["sales.view", "customers.view"];
  push.mockReset();
  replace.mockReset();
  jest.mocked(apiJson).mockClear();
  historyPages = [];
  viewCounts = { all: 128, refunds: 6, voided: 1, offline: 3, needsLook: 5 };
  jest.mocked(apiJson).mockImplementation(async (path: string) => {
    if (path === "/sales/history/options") return OPTIONS;
    if (path.startsWith("/sales/history/views")) return viewCounts;
    if (path.startsWith("/sales/history/needs-look")) return { items: [], total: 0 };
    if (path.startsWith("/sales/history?")) {
      return historyPages.shift() ?? { items: [row()], total: 1, page: 1, pageSize: 25 };
    }
    throw new Error(`Unexpected request ${path}`);
  });
});

it("lists today's sales with the board's columns, one status per row", async () => {
  renderList();

  expect(await screen.findByText("INV-2610-000042")).toBeInTheDocument();
  expect(screen.getByText("Counter 1 Floor 2")).toBeInTheDocument();
  expect(screen.getByText("Nimal Perera")).toBeInTheDocument();
  expect(screen.getByText("LKR 1,250.00")).toBeInTheDocument();
  expect(screen.getByText("Paid")).toBeInTheDocument();

  const query = lastHistoryQuery();
  expect(query.get("page")).toBe("1");
  expect(query.get("pageSize")).toBe("25");
  expect(query.has("branchId")).toBe(false);
  // Today by default: one day, both ends.
  expect(query.get("from")).toBeTruthy();
  expect(query.get("from")).toBe(query.get("to"));
  expect(screen.getByRole("button", { name: "Today" })).toHaveAttribute("aria-pressed", "true");
});

it("shows the tab counts, with Needs a look in the attention tone", async () => {
  renderList();
  await screen.findByText("INV-2610-000042");

  const tabs = screen.getByRole("tablist", { name: "Views" });
  await waitFor(() => expect(within(tabs).getByRole("tab", { name: /All sales/ })).toHaveTextContent("128"));
  expect(within(tabs).getByRole("tab", { name: /Needs a look/ })).toHaveTextContent("5");
  expect(within(tabs).getByText("5")).toHaveAccessibleName("5 waiting");
  expect(within(tabs).getByRole("tab", { name: /Refunds/ })).toHaveTextContent("6");
  expect(within(tabs).getByRole("tab", { name: /Sent from offline/ })).toHaveTextContent("3");
  expect(viewCalls().at(-1)).not.toContain("view=");
});

it("hides Needs a look from someone who can't act on it, and its count when nothing waits", async () => {
  viewCounts = { ...viewCounts, needsLook: 0 };
  const { unmount } = renderList();
  await screen.findByText("INV-2610-000042");
  await waitFor(() => expect(screen.getByRole("tab", { name: /All sales/ })).toHaveTextContent("128"));
  expect(screen.getByRole("tab", { name: /Needs a look/ })).toHaveTextContent(/^Needs a look$/);
  unmount();

  renderList({ showNeedsLook: false });
  await screen.findByText("INV-2610-000042");
  expect(screen.queryByRole("tab", { name: /Needs a look/ })).not.toBeInTheDocument();
});

it("narrows the list to a tab and keeps the tab in the URL", async () => {
  renderList();
  await screen.findByText("INV-2610-000042");

  fireEvent.click(screen.getByRole("tab", { name: /Refunds/ }));
  await waitFor(() => expect(lastHistoryQuery().get("view")).toBe("refunds"));
  expect(replace).toHaveBeenCalledWith("/sales?tab=refunds", { scroll: false });

  fireEvent.click(screen.getByRole("tab", { name: /Needs a look/ }));
  expect(await screen.findByText("All clear")).toBeInTheDocument();
  expect(replace).toHaveBeenLastCalledWith("/sales?tab=needs-look", { scroll: false });
});

it("opens on the tab a link asked for", async () => {
  renderList({ initialView: "voided" });
  await screen.findByText("INV-2610-000042");
  expect(lastHistoryQuery().get("view")).toBe("voided");
  expect(screen.getByRole("tab", { name: /Voided/ })).toHaveAttribute("aria-selected", "true");
});

it("follows the tab in the URL after the page has opened", async () => {
  const view = renderList({ initialView: "refunds" });
  await screen.findByText("INV-2610-000042");
  expect(screen.getByRole("tab", { name: /Refunds/ })).toHaveAttribute("aria-selected", "true");

  // The sidebar link drops ?tab=, so the page is given "all" again.
  view.rerender(<SalesHistory showNeedsLook initialView="all" />);
  await waitFor(() =>
    expect(screen.getByRole("tab", { name: /All sales/ })).toHaveAttribute("aria-selected", "true"),
  );
  await waitFor(() => expect(lastHistoryQuery().get("view")).toBeNull());

  view.rerender(<SalesHistory showNeedsLook initialView="needs-look" />);
  expect(await screen.findByText("All clear")).toBeInTheDocument();
});

it("counts today in the timezone the API reads dates in", async () => {
  const zone = "Pacific/Kiritimati";
  jest.mocked(apiJson).mockImplementation(async (path: string) => {
    if (path === "/sales/history/options") return { ...OPTIONS, timezone: zone };
    if (path.startsWith("/sales/history/views")) return viewCounts;
    return { items: [row()], total: 1, page: 1, pageSize: 25 };
  });
  renderList();
  await screen.findByText("INV-2610-000042");

  const today = branchDateKey(zone);
  await waitFor(() => expect(lastHistoryQuery().get("to")).toBe(today));
  expect(lastHistoryQuery().get("from")).toBe(today);
  expect(screen.getByRole("button", { name: "Today" })).toHaveAttribute("aria-pressed", "true");

  fireEvent.click(screen.getByRole("button", { name: "Yesterday" }));
  await waitFor(() => expect(lastHistoryQuery().get("to")).toBe(presetRange("yesterday", today).to));
});

it("moves the dates with the presets and offers a custom range", async () => {
  renderList();
  await screen.findByText("INV-2610-000042");
  const today = lastHistoryQuery().get("to")!;

  fireEvent.click(screen.getByRole("button", { name: "7 days" }));
  await waitFor(() => expect(lastHistoryQuery().get("from")).toBe(presetRange("7d", today).from));
  expect(lastHistoryQuery().get("to")).toBe(today);

  fireEvent.click(screen.getByRole("button", { name: "Pick dates" }));
  expect(screen.getByRole("button", { name: "Pick dates" })).toHaveAttribute("aria-pressed", "true");
});

it("works out date presets from today", () => {
  expect(presetRange("yesterday", "2026-03-01")).toEqual({ from: "2026-02-28", to: "2026-02-28" });
  expect(presetRange("30d", "2026-12-21")).toEqual({ from: "2026-11-22", to: "2026-12-21" });
  expect(presetFor("2026-12-15", "2026-12-21", "2026-12-21")).toBe("7d");
  expect(presetFor("2026-12-01", "2026-12-05", "2026-12-21")).toBe("custom");
});

it("filters by counter and payment beside the search", async () => {
  renderList();
  await screen.findByText("INV-2610-000042");

  fireEvent.click(screen.getByRole("button", { name: /^Counter/ }));
  expect(screen.queryByRole("option", { name: "Counter 1" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("option", { name: "Counter 1 Floor 2" }));
  await waitFor(() => expect(lastHistoryQuery().get("registerId")).toBe("reg-1"));

  fireEvent.click(screen.getByRole("button", { name: /^Payment/ }));
  fireEvent.click(await screen.findByRole("option", { name: "Cash" }));
  await waitFor(() => expect(lastHistoryQuery().get("paymentMethod")).toBe("cash"));

  fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
  await waitFor(() => {
    expect(lastHistoryQuery().has("paymentMethod")).toBe(false);
    expect(lastHistoryQuery().has("registerId")).toBe(false);
  });
});

it("scopes register picks to the active branch", () => {
  const picks = registersForPicker(OPTIONS.registers, "branch-a", OPTIONS.branches);
  expect(picks.map((p) => p.counterLabel)).toEqual(["Counter 1 Floor 2"]);
});

it("shows branch suffix on counter options when no branch is selected", async () => {
  branchId = null;
  renderList();
  await screen.findByText("INV-2610-000042");

  fireEvent.click(screen.getByRole("button", { name: /^Counter/ }));
  expect(screen.getByRole("option", { name: "Counter 1 Floor 2 · Colombo" })).toBeInTheDocument();
  expect(screen.getByRole("option", { name: "Counter 1 · Kandy" })).toBeInTheDocument();
});

it("keeps origin, shift, staff and sync under More filters", async () => {
  renderList();
  await screen.findByText("INV-2610-000042");

  fireEvent.click(screen.getByRole("button", { name: "More filters" }));
  const panel = await screen.findByRole("dialog", { name: "Sales filters" });
  fireEvent.click(within(panel).getByRole("button", { name: /^Shift/ }));
  expect(screen.getByRole("option", { name: /Counter 1 Floor 2 · S-1/ })).toBeInTheDocument();
  expect(screen.queryByRole("option", { name: /Counter 1 · S-2/ })).not.toBeInTheDocument();

  fireEvent.click(within(panel).getByRole("button", { name: /^Sold from/ }));
  fireEvent.click(await screen.findByRole("option", { name: "Offline" }));
  fireEvent.click(within(panel).getByRole("button", { name: /^Sync/ }));
  fireEvent.click(await screen.findByRole("option", { name: "Synced — stock pending" }));
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));

  await waitFor(() => {
    expect(lastHistoryQuery().get("channel")).toBe("offline");
    expect(lastHistoryQuery().get("offlineSyncState")).toBe("pending_stock_posting");
  });
});

it("resets branch-scoped filters when the branch changes", async () => {
  const { rerender } = renderList();
  await screen.findByText("INV-2610-000042");

  fireEvent.click(screen.getByRole("button", { name: /^Counter/ }));
  fireEvent.click(await screen.findByRole("option", { name: "Counter 1 Floor 2" }));
  await waitFor(() => expect(lastHistoryQuery().get("registerId")).toBe("reg-1"));

  branchId = "branch-b";
  rerender(<SalesHistory showNeedsLook />);
  await waitFor(() => {
    const query = lastHistoryQuery();
    expect(query.has("registerId")).toBe(false);
    expect(query.has("shiftId")).toBe(false);
  });
});

it("asks the server for the next page", async () => {
  historyPages = [
    { items: [row()], total: 60, page: 1, pageSize: 25 },
    { items: [row({ id: "sale-26", invoiceNo: "INV-2610-000026" })], total: 60, page: 2, pageSize: 25 },
  ];
  renderList();
  await screen.findByText("INV-2610-000042");

  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(await screen.findByText("INV-2610-000026")).toBeInTheDocument();
  expect(lastHistoryQuery().get("page")).toBe("2");
});

it("searches by receipt once typing pauses, scoped to the chosen counter", async () => {
  jest.useFakeTimers();
  try {
    renderList();
    await act(async () => {
      await Promise.resolve();
    });

    fireEvent.click(screen.getByRole("button", { name: /^Counter/ }));
    fireEvent.click(await screen.findByRole("option", { name: "Counter 1 Floor 2" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search sales" }), {
      target: { value: "186" },
    });

    await act(async () => {
      jest.advanceTimersByTime(300);
    });

    await waitFor(() => {
      const query = lastHistoryQuery();
      expect(query.get("q")).toBe("186");
      expect(query.get("registerId")).toBe("reg-1");
      // A receipt is found whatever day it was sold, not only today.
      expect(query.get("from")).toBeNull();
      expect(query.get("to")).toBeNull();
    });
    expect(screen.getByText("Searching all dates")).toBeInTheDocument();
  } finally {
    jest.useRealTimers();
  }
});

it("says what is empty in words that match the dates and tab", async () => {
  historyPages = [{ items: [], total: 0, page: 1, pageSize: 25 }];
  renderList();
  expect(await screen.findByText("No sales today")).toBeInTheDocument();

  historyPages = [{ items: [], total: 0, page: 1, pageSize: 25 }];
  fireEvent.click(screen.getByRole("tab", { name: /Voided/ }));
  expect(await screen.findByText("No voided sales today")).toBeInTheDocument();
});

it("shows no-results when filters match nothing", async () => {
  historyPages = [
    { items: [row()], total: 1, page: 1, pageSize: 25 },
    { items: [], total: 0, page: 1, pageSize: 25 },
  ];
  renderList();
  await screen.findByText("INV-2610-000042");
  fireEvent.click(screen.getByRole("button", { name: /^Payment/ }));
  fireEvent.click(await screen.findByRole("option", { name: "Cash" }));
  expect(await screen.findByText("No sales match these filters")).toBeInTheDocument();
});

it("shows loading status text while sales load", async () => {
  let resolveHistory: (value: SalesHistoryPage) => void = () => {};
  jest.mocked(apiJson).mockImplementation((path: string) => {
    if (path === "/sales/history/options") return Promise.resolve(OPTIONS);
    if (path.startsWith("/sales/history/views")) return Promise.resolve(viewCounts);
    if (path.startsWith("/sales/history?")) {
      return new Promise<SalesHistoryPage>((resolve) => {
        resolveHistory = resolve;
      });
    }
    return Promise.reject(new Error(`Unexpected ${path}`));
  });
  renderList();
  expect(screen.getByText("Loading sales…")).toBeInTheDocument();
  await act(async () => {
    resolveHistory({ items: [row()], total: 1, page: 1, pageSize: 25 });
  });
  expect(await screen.findByText("INV-2610-000042")).toBeInTheDocument();
});

it("shows the API error without empty-state copy", async () => {
  jest.mocked(apiJson).mockImplementation(async (path: string) => {
    if (path === "/sales/history/options") return OPTIONS;
    throw new Error("You can't view sales at that branch");
  });
  renderList();
  expect(await screen.findByText("You can't view sales at that branch")).toBeInTheDocument();
  expect(screen.queryByText("No sales today")).not.toBeInTheDocument();
});

it("maps filters to query params", () => {
  const query = new URLSearchParams(
    salesHistoryQuery(
      {
        ...DEFAULT_FILTERS,
        channel: "desktop_online",
        registerId: "reg-1",
        q: "AMX-2311",
        minTotal: "1000",
        maxTotal: "",
        customerPhone: "071 482",
        soldBy: "user-cashier",
        paymentMethod: "cash",
        shiftId: "shift-1",
        offlineSyncState: "held",
        view: "offline",
      },
      2,
    ),
  );
  expect(query.get("channel")).toBe("desktop_online");
  expect(query.get("registerId")).toBe("reg-1");
  expect(query.get("q")).toBe("AMX-2311");
  expect(query.get("minTotal")).toBe("1000");
  expect(query.has("maxTotal")).toBe(false);
  expect(query.get("customerPhone")).toBe("071 482");
  expect(query.get("soldBy")).toBe("user-cashier");
  expect(query.get("shiftId")).toBe("shift-1");
  expect(query.get("offlineSyncState")).toBe("held");
  expect(query.get("view")).toBe("offline");
  expect(query.get("page")).toBe("2");
  // "Needs a look" lists work records; the sales query never sends it.
  expect(new URLSearchParams(salesHistoryQuery({ ...DEFAULT_FILTERS, view: "needs-look" }, 1)).has("view")).toBe(
    false,
  );
});

it.each([
  ["refund_waiting", "Refund waiting"],
  ["payment_issue", "Card not paid"],
  ["not_sent", "Not yet sent"],
  ["part_refunded", "Part refunded"],
  ["refunded", "Refunded"],
  ["voided", "Voided"],
] as const)("shows %s as %p", async (displayStatus, label) => {
  historyPages = [{ items: [row({ displayStatus })], total: 1, page: 1, pageSize: 25 }];
  renderList();
  await screen.findByText("INV-2610-000042");
  const inTable = screen.getAllByText(label).filter((el) => el.closest("td"));
  expect(inTable).toHaveLength(1);
});

it("strikes through a voided sale's total", async () => {
  historyPages = [{ items: [row({ displayStatus: "voided" })], total: 1, page: 1, pageSize: 25 }];
  renderList();
  expect(await screen.findByText("LKR 1,250.00")).toHaveClass("amountVoided");
});

it("reads a status from the sale itself when the API sends none", async () => {
  historyPages = [
    { items: [row({ status: "partially_refunded", offlineSyncState: "pending_stock_posting" })], total: 1, page: 1, pageSize: 25 },
  ];
  renderList();
  expect(await screen.findByText("Not yet sent")).toBeInTheDocument();
});

function detailFor(id: string, invoiceNo: string) {
  return {
    ...row({ id, invoiceNo }),
    subtotal: "1250.00",
    discountTotal: "0.00",
    taxTotal: "0.00",
    amountPaid: "1250.00",
    changeDue: "0.00",
    costTotal: null,
    notes: null,
    customer: null,
    prescription: null,
    seller: { id: "user-cashier", fullName: "Nimal Perera" },
    dispenser: null,
    items: [],
    payments: [],
    refunds: [],
  };
}

it("opens a sale in the panel beside the list, and keeps its full page a link away", async () => {
  historyPages = [
    {
      items: [row(), row({ id: "sale-2", invoiceNo: "INV-2610-000043", summary: "1× Vitamin C" })],
      total: 2,
      page: 1,
      pageSize: 25,
    },
  ];
  const base = jest.mocked(apiJson).getMockImplementation()!;
  jest.mocked(apiJson).mockImplementation(async (path: string, init?: unknown) => {
    if (path === "/sales/history/sale-1") return detailFor("sale-1", "INV-2610-000042");
    if (path === "/sales/history/sale-2") return detailFor("sale-2", "INV-2610-000043");
    return base(path, init as never);
  });
  renderList();
  fireEvent.click(await screen.findByText("2× Paracetamol, 1× Cetirizine"));
  expect(push).not.toHaveBeenCalled();

  const panel = await screen.findByRole("region", { name: "Sale INV-2610-000042" });
  expect(within(panel).getByRole("link", { name: "Open full page" })).toHaveAttribute("href", "/sales/sale-1");
  // The list folds to four columns while the panel is open.
  expect(screen.getByRole("columnheader", { name: "Time · where" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "INV-2610-000042" })).toHaveAttribute("href", "/sales/sale-1");

  fireEvent.keyDown(document.body, { key: "ArrowDown" });
  expect(await screen.findByRole("region", { name: "Sale INV-2610-000043" })).toBeInTheDocument();

  fireEvent.keyDown(document.body, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("region", { name: /^Sale INV/ })).not.toBeInTheDocument());
  expect(screen.getByRole("columnheader", { name: "Payment" })).toBeInTheDocument();
});

it("opens the sale's own page on a narrow screen, where the panel would sit under the list", async () => {
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => ({ ...original(query), matches: query === "(max-width: 1100px)" })) as never;
  try {
    renderList();
    fireEvent.click(await screen.findByText("2× Paracetamol, 1× Cetirizine"));
    expect(push).toHaveBeenCalledWith("/sales/sale-1");
    expect(screen.queryByRole("complementary", { name: "Sale details" })).not.toBeInTheDocument();
  } finally {
    window.matchMedia = original;
  }
});

it("shows the offline counter's receipt number in the header when it differs", async () => {
  const base = jest.mocked(apiJson).getMockImplementation()!;
  jest.mocked(apiJson).mockImplementation(async (path: string, init?: unknown) => {
    if (path === "/sales/history/sale-1") {
      return {
        ...detailFor("sale-1", "INV-2610-000042"),
        offlineReceipt: { receiptNumber: "C2-0187", recordedAt: "2026-10-20T04:00:00.000Z", syncedAt: "2026-10-20T05:00:00.000Z" },
      };
    }
    return base(path, init as never);
  });
  renderList();
  fireEvent.click(await screen.findByText("2× Paracetamol, 1× Cetirizine"));
  const panel = await screen.findByRole("region", { name: "Sale INV-2610-000042" });
  expect(within(panel).getByText("Counter receipt C2-0187")).toBeInTheDocument();
});

it("leaves Esc and arrows to an open row menu while the panel is open", async () => {
  const base = jest.mocked(apiJson).getMockImplementation()!;
  jest.mocked(apiJson).mockImplementation(async (path: string, init?: unknown) => {
    if (path === "/sales/history/sale-1") return detailFor("sale-1", "INV-2610-000042");
    return base(path, init as never);
  });
  renderList();
  fireEvent.click(await screen.findByText("2× Paracetamol, 1× Cetirizine"));
  await screen.findByRole("region", { name: "Sale INV-2610-000042" });
  const menu = document.createElement("div");
  menu.setAttribute("role", "menu");
  document.body.appendChild(menu);
  fireEvent.keyDown(menu, { key: "Escape" });
  expect(screen.getByRole("region", { name: "Sale INV-2610-000042" })).toBeInTheDocument();
  menu.remove();
});

it("keeps the panel open when a control in it has already used Esc", async () => {
  const base = jest.mocked(apiJson).getMockImplementation()!;
  jest.mocked(apiJson).mockImplementation(async (path: string, init?: unknown) => {
    if (path === "/sales/history/sale-1") return detailFor("sale-1", "INV-2610-000042");
    return base(path, init as never);
  });
  renderList();
  fireEvent.click(await screen.findByText("2× Paracetamol, 1× Cetirizine"));
  await screen.findByRole("region", { name: "Sale INV-2610-000042" });
  // Like SelectField in a browser: its list is closed again by the time the page hears the key,
  // so only the handled event says so.
  const dropdown = document.createElement("button");
  dropdown.setAttribute("aria-expanded", "true");
  dropdown.addEventListener("keydown", (event) => {
    event.preventDefault();
    dropdown.setAttribute("aria-expanded", "false");
  });
  document.body.appendChild(dropdown);
  fireEvent.keyDown(dropdown, { key: "Escape" });
  expect(screen.getByRole("region", { name: "Sale INV-2610-000042" })).toBeInTheDocument();
  dropdown.remove();
});

it("routes receipt copy from the row menu", async () => {
  renderList();
  await screen.findByText("INV-2610-000042");
  fireEvent.click(screen.getByRole("button", { name: /Actions for INV-2610-000042/ }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Receipt copy" }));
  expect(push).toHaveBeenCalledWith("/sales/sale-1?receipt=1");
});

it("filters by amount and, for someone who may see customers, by phone under More filters", async () => {
  renderList();
  await screen.findByText("INV-2610-000042");
  fireEvent.click(screen.getByRole("button", { name: /More filters/ }));
  fireEvent.change(screen.getByRole("textbox", { name: "Lowest total" }), { target: { value: "5000" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Highest total" }), { target: { value: "100" } });
  expect(screen.getByRole("alert")).toHaveTextContent("The lowest amount is more than the highest");
  expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();

  fireEvent.change(screen.getByRole("textbox", { name: "Highest total" }), { target: { value: "7000" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Customer phone" }), { target: { value: "071 482" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  await waitFor(() => {
    const query = lastHistoryQuery();
    expect(query.get("minTotal")).toBe("5000");
    expect(query.get("maxTotal")).toBe("7000");
    expect(query.get("customerPhone")).toBe("071 482");
  });
});

it("doesn't offer a phone search without customers.view", async () => {
  mockPermissionKeys = ["sales.view"];
  renderList();
  await screen.findByText("INV-2610-000042");
  fireEvent.click(screen.getByRole("button", { name: /More filters/ }));
  expect(screen.getByRole("textbox", { name: "Lowest total" })).toBeInTheDocument();
  expect(screen.queryByRole("textbox", { name: "Customer phone" })).not.toBeInTheDocument();
});

it("reads every branch at once and names the branch on each row", async () => {
  renderList();
  await screen.findByText("INV-2610-000042");
  expect(lastHistoryQuery().get("branchId")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^Branch/ }));
  fireEvent.click(screen.getByRole("option", { name: "All 2" }));
  await waitFor(() => expect(lastHistoryQuery().get("branchId")).toBe("all"));
  expect(viewCalls().at(-1)).toContain("branchId=all");
  // Counters belong to one branch, so the Counter pick steps aside.
  expect(screen.queryByRole("button", { name: /^Counter/ })).not.toBeInTheDocument();
  expect(await screen.findByText("Colombo · Counter 1 Floor 2")).toBeInTheDocument();
  expect(screen.getByText(/All branches · the 2 branches you can see/)).toBeInTheDocument();
});

function fakeResponse(status: number, body: string): Response {
  const blob = new Blob([body], { type: "text/csv" });
  return { ok: status < 400, status, text: async () => body, blob: async () => blob } as unknown as Response;
}

it("exports the list for someone with sales.export, and says why an export was refused", async () => {
  mockPermissionKeys = ["sales.view", "sales.export"];
  const createObjectURL = jest.fn(() => "blob:x");
  Object.assign(URL, { createObjectURL, revokeObjectURL: jest.fn() });
  const click = jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  jest
    .mocked(apiFetch)
    .mockResolvedValueOnce(fakeResponse(200, "Receipt\r\n"))
    .mockResolvedValueOnce(
      fakeResponse(400, JSON.stringify({ message: "These filters match 6,200 sales; one export holds 5,000." })),
    );
  renderList();
  await screen.findByText("INV-2610-000042");
  fireEvent.click(screen.getByRole("button", { name: "Export" }));
  await waitFor(() => expect(click).toHaveBeenCalled());
  // The bytes as sent (with Excel's byte-order mark), not re-encoded text.
  expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
  const path = String(jest.mocked(apiFetch).mock.calls[0]![0]);
  expect(path.startsWith("/sales/history/export?")).toBe(true);
  expect(path).not.toContain("page=");

  fireEvent.click(screen.getByRole("button", { name: "Export" }));
  expect(await screen.findByText(/one export holds 5,000/)).toBeInTheDocument();
  click.mockRestore();
});

it("doesn't offer Export without sales.export", async () => {
  renderList();
  await screen.findByText("INV-2610-000042");
  expect(screen.queryByRole("button", { name: "Export" })).not.toBeInTheDocument();
});

it("shows where a batch went when the search is a batch number, and widens the list to every sale", async () => {
  const base = jest.mocked(apiJson).getMockImplementation()!;
  jest.mocked(apiJson).mockImplementation(async (path: string, init?: RequestInit) => {
    if (path.startsWith("/sales/history/batch-trace")) {
      return {
        truncated: false,
        batches: [
          {
            batchNo: "AMX-2311",
            product: { id: "p1", name: "Amoxil 500 mg capsules", genericName: null },
            expiryDate: "2027-08-31",
            quarantined: false,
            sales: 4,
            branches: 2,
            units: 10,
            namedCustomers: 1,
            walkIn: 2,
            firstSoldAt: "2026-09-02T04:30:00.000Z",
            lastSoldAt: "2026-10-20T04:00:00.000Z",
          },
        ],
      };
    }
    return base(path, init);
  });
  renderList();
  await screen.findByText("INV-2610-000042");
  fireEvent.change(screen.getByRole("searchbox", { name: "Search sales" }), { target: { value: "AMX-2311" } });
  const strip = await screen.findByRole("region", { name: "Batch AMX-2311" });
  expect(strip).toHaveTextContent("Sold in 4 sales at 2 branches");
  expect(
    jest
      .mocked(apiJson)
      .mock.calls.some(([p]) => String(p) === "/sales/history/batch-trace?batchNo=AMX-2311"),
  ).toBe(true);
  // No sales.export here, so only the widening button.
  expect(within(strip).queryByRole("button", { name: /Export list/ })).not.toBeInTheDocument();
  fireEvent.click(within(strip).getByRole("button", { name: "Show every sale" }));
  await waitFor(() => {
    const query = lastHistoryQuery();
    // The batch's own sales from its first sale to today at every branch: by batch and
    // product, not by the search text, which would also match receipts and other products.
    expect(query.get("from")).toBe("2026-09-02");
    expect(query.get("branchId")).toBe("all");
    expect(query.get("q")).toBeNull();
    expect(query.get("batchNo")).toBe("AMX-2311");
    expect(query.get("productId")).toBe("p1");
  });
  expect(screen.getByRole("searchbox", { name: "Search sales" })).toHaveValue("");
  expect(screen.getByText("Batch AMX-2311 · Amoxil 500 mg capsules")).toBeInTheDocument();
  const widened = screen.getByRole("region", { name: "Batch AMX-2311" });
  expect(within(widened).queryByRole("button", { name: "Show every sale" })).not.toBeInTheDocument();
});
