import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import SalesHistory, { presetFor, presetRange } from "./sales-history";
import { pickedDatesLabel } from "./components/sales-date-control";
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

const chip = (name: RegExp) =>
  within(screen.getByRole("group", { name: "Which sales" })).getByRole("button", { name });

/** Everything that narrows the list sits behind Filter, as on Products. */
async function openFilters() {
  fireEvent.click(screen.getByRole("button", { name: "Filter" }));
  return screen.findByRole("dialog", { name: "Sales filters" });
}
async function choose(panel: HTMLElement, filter: RegExp, option: string) {
  fireEvent.click(within(panel).getByRole("button", { name: filter }));
  fireEvent.click(await within(panel).findByRole("option", { name: option }));
}
const apply = () => fireEvent.click(screen.getByRole("button", { name: "Apply" }));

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

it("splits the list with chips that carry their counts, opening on All", async () => {
  renderList();
  await screen.findByText("INV-2610-000042");

  await waitFor(() => expect(chip(/^All/)).toHaveTextContent("All128"));
  expect(chip(/^All/)).toHaveAttribute("aria-pressed", "true");
  expect(chip(/^Needs a look/)).toHaveTextContent("5");
  expect(chip(/^Refunds/)).toHaveTextContent("6");
  expect(chip(/^Voided/)).toHaveTextContent("1");
  expect(chip(/^Sent from offline/)).toHaveTextContent("3");
  expect(viewCalls().at(-1)).not.toContain("view=");
});

it("hides Needs a look from someone who can't act on it", async () => {
  renderList({ showNeedsLook: false });
  await screen.findByText("INV-2610-000042");
  expect(chip(/^Refunds/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Needs a look/ })).not.toBeInTheDocument();
});

it("narrows the list to a chip, keeps it in the URL, and goes back to All when pressed again", async () => {
  renderList();
  await screen.findByText("INV-2610-000042");

  fireEvent.click(chip(/^Refunds/));
  await waitFor(() => expect(lastHistoryQuery().get("view")).toBe("refunds"));
  expect(replace).toHaveBeenCalledWith("/sales?tab=refunds", { scroll: false });

  fireEvent.click(chip(/^Refunds/));
  await waitFor(() => expect(lastHistoryQuery().get("view")).toBeNull());
  expect(replace).toHaveBeenLastCalledWith("/sales", { scroll: false });

  fireEvent.click(chip(/^Needs a look/));
  expect(await screen.findByText("All clear")).toBeInTheDocument();
  expect(replace).toHaveBeenLastCalledWith("/sales?tab=needs-look", { scroll: false });
});

it("keeps Filter, search and Export in place on Needs a look, greyed out", async () => {
  mockPermissionKeys = ["sales.view", "sales.export"];
  renderList();
  await screen.findByText("INV-2610-000042");
  expect(screen.getByRole("button", { name: "Filter" })).toBeEnabled();

  fireEvent.click(chip(/^Needs a look/));
  await screen.findByText("All clear");
  expect(screen.getByRole("button", { name: "Filter" })).toBeDisabled();
  expect(screen.getByRole("searchbox", { name: "Search sales" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Export" })).toBeDisabled();
});

it("opens on the chip a link asked for", async () => {
  renderList({ initialView: "voided" });
  await screen.findByText("INV-2610-000042");
  expect(lastHistoryQuery().get("view")).toBe("voided");
  expect(chip(/^Voided/)).toHaveAttribute("aria-pressed", "true");
});

it("follows the URL after the page has opened", async () => {
  const view = renderList({ initialView: "refunds" });
  await screen.findByText("INV-2610-000042");
  expect(chip(/^Refunds/)).toHaveAttribute("aria-pressed", "true");

  // The sidebar link drops ?tab=, so the page is given "all" again.
  view.rerender(<SalesHistory showNeedsLook initialView="all" />);
  await waitFor(() => expect(chip(/^All/)).toHaveAttribute("aria-pressed", "true"));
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

  // The dates open under the button; nothing is chosen until one is changed.
  fireEvent.click(screen.getByRole("button", { name: "Pick dates" }));
  const dates = screen.getByRole("dialog", { name: "Pick dates" });
  expect(screen.getByRole("button", { name: "7 days" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(within(dates).getByRole("button", { name: /^Sale dates: from/ }));
  // Pressing a day in the calendar, which lives on <body>, leaves the panel open.
  const day = document.querySelector<HTMLElement>(`[data-day="${presetRange("yesterday", today).to}"]`)!;
  fireEvent.mouseDown(day);
  fireEvent.click(day);
  await waitFor(() => expect(lastHistoryQuery().get("from")).toBe(presetRange("yesterday", today).to));
  expect(lastHistoryQuery().get("to")).toBe(today);
  expect(screen.getByRole("dialog", { name: "Pick dates" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /^Pick dates: / })).toHaveAttribute("aria-pressed", "true");

  fireEvent.mouseDown(document.body);
  expect(screen.queryByRole("dialog", { name: "Pick dates" })).not.toBeInTheDocument();
});

it("shows the picked range in the button, with the year only when it isn't this one", () => {
  expect(pickedDatesLabel("2026-11-28", "2026-12-27", "2026-12-27")).toBe("28 Nov – 27 Dec");
  expect(pickedDatesLabel("2026-12-28", "2027-01-03", "2027-01-03")).toBe("28 Dec 26 – 3 Jan 27");
  expect(pickedDatesLabel("2026-12-05", "2026-12-05", "2026-12-27")).toBe("5 Dec");
  expect(pickedDatesLabel("2026-12-05", "", "2026-12-27")).toBe("From 5 Dec");
  expect(pickedDatesLabel("", "2026-12-05", "2026-12-27")).toBe("Up to 5 Dec");
  expect(pickedDatesLabel("", "", "2026-12-27")).toBe("Any date");
});

it("works out date presets from today", () => {
  expect(presetRange("yesterday", "2026-03-01")).toEqual({ from: "2026-02-28", to: "2026-02-28" });
  expect(presetRange("30d", "2026-12-21")).toEqual({ from: "2026-11-22", to: "2026-12-21" });
  expect(presetFor("2026-12-15", "2026-12-21", "2026-12-21")).toBe("7d");
  expect(presetFor("2026-12-01", "2026-12-05", "2026-12-21")).toBe("custom");
});

it("filters by counter and payment", async () => {
  renderList();
  await screen.findByText("INV-2610-000042");

  const panel = await openFilters();
  fireEvent.click(within(panel).getByRole("button", { name: /^Counter/ }));
  expect(screen.queryByRole("option", { name: "Counter 1" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("option", { name: "Counter 1 Floor 2" }));
  await choose(panel, /^Payment/, "Cash");
  apply();
  await waitFor(() => {
    expect(lastHistoryQuery().get("registerId")).toBe("reg-1");
    expect(lastHistoryQuery().get("paymentMethod")).toBe("cash");
  });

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

  const panel = await openFilters();
  fireEvent.click(within(panel).getByRole("button", { name: /^Counter/ }));
  expect(screen.getByRole("option", { name: "Counter 1 Floor 2 · Colombo" })).toBeInTheDocument();
  expect(screen.getByRole("option", { name: "Counter 1 · Kandy" })).toBeInTheDocument();
});

it("filters by origin, shift, staff and sync", async () => {
  renderList();
  await screen.findByText("INV-2610-000042");

  const panel = await openFilters();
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

  await choose(await openFilters(), /^Counter/, "Counter 1 Floor 2");
  apply();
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

    await choose(await openFilters(), /^Counter/, "Counter 1 Floor 2");
    apply();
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
    expect(screen.getByText(/searching all dates/)).toBeInTheDocument();
  } finally {
    jest.useRealTimers();
  }
});

it("says what is empty in words that match the dates and chip", async () => {
  historyPages = [{ items: [], total: 0, page: 1, pageSize: 25 }];
  renderList();
  expect(await screen.findByText("No sales today")).toBeInTheDocument();

  historyPages = [{ items: [], total: 0, page: 1, pageSize: 25 }];
  fireEvent.click(chip(/^Voided/));
  expect(await screen.findByText("No voided sales today")).toBeInTheDocument();
});

it("shows no-results when filters match nothing", async () => {
  historyPages = [
    { items: [row()], total: 1, page: 1, pageSize: 25 },
    { items: [], total: 0, page: 1, pageSize: 25 },
  ];
  renderList();
  await screen.findByText("INV-2610-000042");
  await choose(await openFilters(), /^Payment/, "Cash");
  apply();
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

function mockSales() {
  const base = jest.mocked(apiJson).getMockImplementation()!;
  jest.mocked(apiJson).mockImplementation(async (path: string, init?: unknown) => {
    if (path === "/sales/history/sale-1") return detailFor("sale-1", "INV-2610-000042");
    if (path === "/tenant/settings") return {};
    if (path === "/tenant/profile") return { displayName: "PharmaCeylon", logoUrl: null };
    return base(path, init as never);
  });
}

it("opens a sale over the list from its view icon, keeps it in the address, and has no page to go to", async () => {
  mockSales();
  renderList();
  await screen.findByText("INV-2610-000042");
  // One icon that opens the sale, and no menu.
  expect(screen.queryByRole("button", { name: /^Actions for/ })).not.toBeInTheDocument();
  const view = screen.getByRole("button", { name: "View sale INV-2610-000042" });
  view.focus();
  fireEvent.click(view);
  expect(push).not.toHaveBeenCalled();

  const sheet = await screen.findByRole("dialog", { name: "INV-2610-000042" });
  expect(await within(sheet).findByRole("tab", { name: "Items & payment" })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: /Open full page|INV-2610-000042/ })).not.toBeInTheDocument();
  expect(replace).toHaveBeenLastCalledWith("/sales?sale=sale-1", { scroll: false });
  // The list underneath keeps every column.
  expect(screen.getByRole("columnheader", { name: "Payment" })).toBeInTheDocument();

  fireEvent.click(within(sheet).getByRole("button", { name: "Done" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(view).toHaveFocus();
  expect(replace).toHaveBeenLastCalledWith("/sales", { scroll: false });
});

it("opens the sale its address names, whatever the list shows, and follows the address to another", async () => {
  mockSales();
  historyPages = [{ items: [], total: 0, page: 1, pageSize: 25 }];
  const view = renderList({ linkedSale: "sale-1" });
  expect(await screen.findByRole("dialog", { name: "INV-2610-000042" })).toBeInTheDocument();
  // The list settles its dates once the timezone is in; the sale stays open.
  await waitFor(() => expect(historyCalls().length).toBeGreaterThan(0));
  expect(screen.getByRole("dialog", { name: "INV-2610-000042" })).toBeInTheDocument();

  view.rerender(<SalesHistory showNeedsLook linkedSale={null} />);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  view.rerender(<SalesHistory showNeedsLook linkedSale="sale-1" />);
  expect(await screen.findByRole("dialog", { name: "INV-2610-000042" })).toBeInTheDocument();
});

it("opens a refund's sale in place of the review, and comes back to the review", async () => {
  mockSales();
  mockPermissionKeys = ["sales.view", "returns.approve"];
  const base = jest.mocked(apiJson).getMockImplementation()!;
  const refund = {
    id: "refund:r-1", kind: "refund", status: "prepared", detail: "Asked by Kamal", reference: "r-1",
    branchId: "branch-a", createdAt: "2026-10-20T04:00:00.000Z", amount: 500,
    sale: { id: "sale-1", invoiceNo: "INV-2610-000042" },
  };
  jest.mocked(apiJson).mockImplementation(async (path: string, init?: unknown) => {
    if (path.startsWith("/sales/history/needs-look")) return { items: [refund], total: 1 };
    if (path === "/sales/refund-requests/r-1") {
      return {
        id: "r-1", requestNumber: "RFR-00001", saleId: "sale-1", invoiceNo: "INV-2610-000042", status: "prepared",
        lines: [], amount: "500.00", refundMethod: null, reasonCode: null, reason: "Damaged", approvalRequired: true,
        executionApprovalId: null, approvalRevoked: false, readyAtCounter: false,
        approvalReview: { expectedVersion: 1, expectedDigest: "d" }, approvalVersion: 1,
        requester: { id: "u-2", fullName: "Kamal Silva" }, requestedAt: "2026-10-20T04:00:00.000Z",
        approver: null, approvedAt: null, executor: null, executedAt: null, goodsReturnId: null,
        cancelledBy: null, cancelledAt: null,
      };
    }
    return base(path, init as never);
  });
  renderList({ initialView: "needs-look", initialItem: "refund:r-1" });
  const review = await screen.findByRole("dialog", { name: "Refund of LKR 500.00" });
  fireEvent.click(within(review).getByRole("button", { name: "INV-2610-000042" }));

  // One panel at a time.
  const sheet = await screen.findByRole("dialog", { name: "INV-2610-000042" });
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  fireEvent.click(within(sheet).getByRole("button", { name: "Done" }));
  expect(await screen.findByRole("dialog", { name: "Refund of LKR 500.00" })).toBeInTheDocument();
});

it("opens a sale from anywhere on its row, and closes it with Esc", async () => {
  mockSales();
  renderList();
  fireEvent.click(await screen.findByText("2× Paracetamol, 1× Cetirizine"));
  await screen.findByRole("dialog", { name: "INV-2610-000042" });
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("opens the receipt copy over the sale, and Esc closes only the copy", async () => {
  mockSales();
  renderList();
  fireEvent.click(await screen.findByText("2× Paracetamol, 1× Cetirizine"));
  const sheet = await screen.findByRole("dialog", { name: "INV-2610-000042" });
  fireEvent.click(await within(sheet).findByRole("button", { name: "Receipt copy" }));
  expect(await screen.findByRole("dialog", { name: "Receipt copy" })).toBeInTheDocument();

  fireEvent.keyDown(document.body, { key: "Escape" });
  expect(screen.queryByRole("dialog", { name: "Receipt copy" })).not.toBeInTheDocument();
  expect(screen.getByRole("dialog", { name: "INV-2610-000042" })).toBeInTheDocument();
});

it("says why a sale couldn't be opened, and can still be closed", async () => {
  const base = jest.mocked(apiJson).getMockImplementation()!;
  jest.mocked(apiJson).mockImplementation(async (path: string, init?: unknown) => {
    if (path === "/sales/history/sale-1") throw new Error("Sale not found");
    return base(path, init as never);
  });
  renderList();
  fireEvent.click(await screen.findByText("2× Paracetamol, 1× Cetirizine"));
  const sheet = await screen.findByRole("dialog", { name: "INV-2610-000042" });
  expect(await within(sheet).findByText("Sale not found")).toBeInTheDocument();
  expect(within(sheet).queryByRole("button", { name: "Receipt copy" })).not.toBeInTheDocument();
  fireEvent.click(within(sheet).getByRole("button", { name: "Done" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("shows the offline counter's receipt number when it differs", async () => {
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
  const sheet = await screen.findByRole("dialog", { name: "INV-2610-000042" });
  expect(await within(sheet).findByText("Counter receipt C2-0187")).toBeInTheDocument();
});

it("keeps the sale open when a control in it has already used Esc", async () => {
  mockSales();
  renderList();
  fireEvent.click(await screen.findByText("2× Paracetamol, 1× Cetirizine"));
  await screen.findByRole("dialog", { name: "INV-2610-000042" });
  // Like SelectField in a browser: its list is closed again by the time the sheet hears the key,
  // so only the handled event says so.
  const dropdown = document.createElement("button");
  dropdown.addEventListener("keydown", (event) => event.preventDefault());
  document.body.appendChild(dropdown);
  fireEvent.keyDown(dropdown, { key: "Escape" });
  expect(screen.getByRole("dialog", { name: "INV-2610-000042" })).toBeInTheDocument();
  dropdown.remove();
});

it("filters by amount and, for someone who may see customers, by phone", async () => {
  renderList();
  await screen.findByText("INV-2610-000042");
  await openFilters();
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

it("closes the filter menu on Apply, with something chosen or not, and keeps it open on Clear", async () => {
  renderList();
  await screen.findByText("INV-2610-000042");
  const trigger = screen.getByRole("button", { name: "Filter" });

  await choose(await openFilters(), /^Payment/, "Card");
  apply();
  expect(screen.queryByRole("dialog", { name: "Sales filters" })).not.toBeInTheDocument();
  expect(trigger).toHaveFocus();
  await waitFor(() => expect(lastHistoryQuery().get("paymentMethod")).toBe("card"));

  // Opened again it shows what is applied, and Apply with nothing changed closes it too.
  const panel = await openFilters();
  expect(within(panel).getByRole("button", { name: /^Payment/ })).toHaveTextContent("Card");
  apply();
  expect(screen.queryByRole("dialog", { name: "Sales filters" })).not.toBeInTheDocument();
  expect(lastHistoryQuery().get("paymentMethod")).toBe("card");

  fireEvent.click(within(await openFilters()).getByRole("button", { name: "Clear" }));
  await waitFor(() => expect(lastHistoryQuery().has("paymentMethod")).toBe(false));
  expect(screen.getByRole("dialog", { name: "Sales filters" })).toBeInTheDocument();
});

it("doesn't offer a phone search without customers.view", async () => {
  mockPermissionKeys = ["sales.view"];
  renderList();
  await screen.findByText("INV-2610-000042");
  await openFilters();
  expect(screen.getByRole("textbox", { name: "Lowest total" })).toBeInTheDocument();
  expect(screen.queryByRole("textbox", { name: "Customer phone" })).not.toBeInTheDocument();
});

it("reads every branch at once and names the branch on each row", async () => {
  renderList();
  await screen.findByText("INV-2610-000042");
  expect(lastHistoryQuery().get("branchId")).toBeNull();
  const panel = await openFilters();
  await choose(panel, /^Counter/, "Counter 1 Floor 2");
  await choose(panel, /^Branch/, "All 2 branches");
  // Counters belong to one branch, so the Counter pick steps aside.
  expect(within(panel).queryByRole("button", { name: /^Counter/ })).not.toBeInTheDocument();
  apply();
  await waitFor(() => expect(lastHistoryQuery().get("branchId")).toBe("all"));
  expect(lastHistoryQuery().has("registerId")).toBe(false);
  expect(viewCalls().at(-1)).toContain("branchId=all");
  expect(await screen.findByText("Colombo · Counter 1 Floor 2")).toBeInTheDocument();
  expect(screen.getByText(/All branches · the 2 branches you can see/)).toBeInTheDocument();

  // It is a filter like the others, so clearing the filters comes back to this branch.
  fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
  await waitFor(() => expect(lastHistoryQuery().get("branchId")).toBeNull());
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
