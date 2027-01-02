/** @jest-environment jsdom */
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import {
  act,
  cleanup,
  fireEvent,
  screen,
  within,
} from "@testing-library/react";
import type {
  CatalogProduct,
  CompletedSale,
  LocalShift,
} from "../../shared/ipc-contract";
import { press, renderWithKeys, stubPos } from "../test/harness";
import { KeyScope } from "./keymap";
import { Sell } from "./Sell";
import { RECENT_SOLD_KEY } from "./sell-empty-model";

/** UI1 #205, "Sell — empty sale" and the pay panel once cash is typed. */

const panadol: CatalogProduct = {
  productId: "00000000-0000-4000-8000-00000000a001",
  name: "Panadol 500mg Tablets",
  sku: "PAN500",
  barcode: "4791234567890",
  strength: null,
  unit: "strip",
  unitPrice: "96.00",
  available: 40,
  needsPharmacist: false,
  requiresPrescription: false,
  isControlled: false,
};
const piriton: CatalogProduct = {
  ...panadol,
  productId: "00000000-0000-4000-8000-00000000a003",
  name: "Piriton 4mg Tablets",
  sku: "PIR4",
  barcode: "4790000000003",
  unitPrice: "40.00",
  available: 0,
};

const sold: CompletedSale = {
  saleId: "00000000-0000-4000-8000-0000000000c1",
  invoiceNo: "INV-0042",
  soldAt: "2026-12-07T04:10:00.000Z",
  subtotal: "96.00",
  taxTotal: "0.00",
  discountTotal: "0.00",
  grandTotal: "96.00",
  amountPaid: "100.00",
  changeDue: "4.00",
  sellerName: "Ana",
  discountApproverName: null,
  lines: [],
  payments: [{ method: "cash", amount: "100.00", reference: null }],
};

const shift = (openedAt: string): LocalShift => ({
  workSessionId: "00000000-0000-4000-8000-0000000000d1",
  shiftNumber: "S-0412",
  staffUserId: "00000000-0000-4000-8000-0000000000d2",
  staffName: "Nimal Perera",
  openedAt,
  openingCashMinor: 0,
  openingCount: [],
  status: "open",
  sync: "synced",
  error: null,
  expectedCashMinor: 0,
  closedAt: null,
  closedByName: null,
  closingCashCountMinor: null,
  serverExpectedCashMinor: null,
  varianceMinor: null,
  varianceNote: null,
  assistanceReason: null,
  needsManagerPin: false,
  summary: null,
  summaryAt: null,
});

let pos: Record<string, jest.Mock>;

beforeEach(() => {
  window.localStorage.clear();
  pos = stubPos({
    catalog: async () => ({
      ok: true,
      value: {
        products: [panadol, piriton],
        vatRatePercent: 0,
        maxDiscountPercent: 10,
      },
    }),
    listHolds: async () => ({ ok: true, value: [] }),
    pendingCheckouts: async () => [],
    listPrinters: async () => [{ name: "EPSON", displayName: "EPSON TM-T82" }],
    printSaleReceipt: async () => ({ ok: true }),
    submitCheckout: async () => ({ ok: true, value: sold }),
  });
});
afterEach(cleanup);

async function renderSell(props: Parameters<typeof Sell>[0] = {}) {
  renderWithKeys(
    <KeyScope active>
      <Sell {...props} />
    </KeyScope>,
  );
  await act(async () => undefined);
}

const search = () =>
  screen.getByLabelText("Scan or search") as HTMLInputElement;
const cash = () => document.getElementById("sell-cash") as HTMLInputElement;
const payment = () => screen.getByRole("region", { name: "Payment" });

async function scan(code: string) {
  fireEvent.change(search(), { target: { value: code } });
  fireEvent.submit(search().closest("form")!);
  await act(async () => undefined);
}

describe("the pay panel before the first item", () => {
  it("shows only the total and why, with Complete sale visibly disabled", async () => {
    await renderSell();
    const pay = payment();
    expect(
      within(pay).getByText(/Payment opens once the first item is on the sale/),
    ).toBeTruthy();
    expect(within(pay).queryByText("Change to give")).toBeNull();
    expect(
      within(pay).queryByRole("group", { name: "Payment method" }),
    ).toBeNull();
    expect(document.getElementById("sell-cash")).toBeNull();
    const complete = within(pay).getByRole("button", {
      name: /Complete sale/,
    }) as HTMLButtonElement;
    expect(complete.disabled).toBe(true);
    expect(complete.getAttribute("aria-describedby")).toBe("sell-complete-why");
    expect(screen.getByText("Add an item to complete a sale.")).toBeTruthy();
  });

  it("opens payment once an item is on, and shows change only once cash covers the total", async () => {
    await renderSell();
    await scan(panadol.barcode!);
    expect(
      within(payment()).getByRole("group", { name: "Payment method" }),
    ).toBeTruthy();
    expect(screen.queryByRole("status", { name: "Change to give" })).toBeNull();

    fireEvent.change(cash(), { target: { value: "50" } });
    expect(screen.getByText("Still to pay")).toBeTruthy();

    fireEvent.change(cash(), { target: { value: "500" } });
    expect(
      screen.getByRole("status", { name: "Change to give" }).textContent,
    ).toContain("404.00");
  });

  it("groups Hold with Discount above Complete sale", async () => {
    await renderSell();
    await scan(panadol.barcode!);
    const group = screen.getByRole("group", { name: "Before completing" });
    expect(within(group).getByRole("button", { name: /Hold/ })).toBeTruthy();
    expect(
      within(group).getByRole("button", { name: /Discount/ }),
    ).toBeTruthy();
  });
});

describe("the empty sale", () => {
  it("lists what this counter sold last while search is empty, and adds one like Enter", async () => {
    window.localStorage.setItem(
      RECENT_SOLD_KEY,
      JSON.stringify([piriton.productId, panadol.productId]),
    );
    await renderSell();
    const recent = screen.getByRole("region", {
      name: "Sold recently at this counter",
    });
    const buttons = within(recent).getAllByRole(
      "button",
    ) as HTMLButtonElement[];
    expect(buttons.map((b) => b.textContent)).toEqual([
      expect.stringContaining("Piriton"),
      expect.stringContaining("Panadol"),
    ]);
    // Out of stock can't go on the sale, and says so in words.
    expect(buttons[0]!.disabled).toBe(true);
    expect(buttons[0]!.textContent).toContain("Out of stock");

    fireEvent.click(buttons[1]!);
    expect(
      screen.getByRole("region", { name: "Current sale" }).textContent,
    ).toContain("Panadol");
    expect(document.activeElement).toBe(search());
  });

  it("remembers a completed sale's products, newest first", async () => {
    window.localStorage.setItem(
      RECENT_SOLD_KEY,
      JSON.stringify([piriton.productId]),
    );
    await renderSell();
    await scan(panadol.barcode!);
    fireEvent.change(cash(), { target: { value: "100" } });
    press("F12");
    await act(async () => undefined);
    expect(JSON.parse(window.localStorage.getItem(RECENT_SOLD_KEY)!)).toEqual([
      panadol.productId,
      piriton.productId,
    ]);
  });

  it("shows the last sale with its sync state, and reprints it", async () => {
    await renderSell();
    await scan(panadol.barcode!);
    fireEvent.change(cash(), { target: { value: "100" } });
    press("F12");
    await act(async () => undefined);
    fireEvent.click(screen.getByRole("button", { name: /New sale/ }));
    const last = screen.getByLabelText("Last sale");
    expect(last.textContent).toContain("INV-0042");
    expect(last.textContent).toContain("Saved on the server");
    fireEvent.click(
      within(last).getByRole("button", { name: /Reprint receipt/ }),
    );
    await act(async () => undefined);
    expect(pos.printSaleReceipt).toHaveBeenCalledWith({
      saleId: sold.saleId,
      printerName: "EPSON",
    });
    expect(last.textContent).toContain("Receipt sent to the printer.");
  });

  it("reaches held sales and returns", async () => {
    pos.listHolds = jest.fn(async () => ({
      ok: true,
      value: [
        {
          holdId: "00000000-0000-4000-8000-0000000000a9",
          holdRef: "H-0009",
          label: null,
          itemCount: 2,
          total: "144.00",
          createdAt: "",
          heldBy: "Ana",
        },
      ],
    })) as never;
    const onStartReturn = jest.fn();
    await renderSell({ onStartReturn });
    fireEvent.click(
      screen.getByRole("button", { name: "Recall a held sale (1)" }),
    );
    expect(
      screen.getByRole("menu", { name: "Held sales" }).textContent,
    ).toContain("H-0009");
    fireEvent.click(screen.getByRole("button", { name: "Start a return" }));
    expect(onStartReturn).toHaveBeenCalled();
  });

  it("calls out a shift open past a normal day, with Close shift", async () => {
    const onCloseShift = jest.fn();
    const openedAt = new Date(Date.now() - 26 * 3_600_000).toISOString();
    await renderSell({ shift: shift(openedAt), onCloseShift });
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(
      "Nimal Perera's shift has been open for 1 day 2 hours",
    );
    fireEvent.click(within(alert).getByRole("button", { name: "Close shift" }));
    expect(onCloseShift).toHaveBeenCalled();
  });

  it("says nothing about a shift inside a normal day", async () => {
    await renderSell({
      shift: shift(new Date(Date.now() - 3 * 3_600_000).toISOString()),
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("quick keys (UI1 #205, decision 2)", () => {
  beforeEach(() => {
    pos.catalog = jest.fn(async () => ({
      ok: true,
      value: {
        products: [panadol, piriton],
        vatRatePercent: 0,
        maxDiscountPercent: 10,
        quickKeys: [
          { key: 1, productId: piriton.productId, name: piriton.name },
          { key: 2, productId: panadol.productId, name: panadol.name },
        ],
      },
    })) as never;
  });

  it("shows the branch's keys on the empty search, an unsellable one saying why", async () => {
    await renderSell();
    const keys = within(screen.getByRole("region", { name: "Quick keys" })).getAllByRole("button") as HTMLButtonElement[];
    expect(keys.map((k) => k.getAttribute("aria-keyshortcuts"))).toEqual(["Control+1", "Control+2"]);
    expect(keys[0]!.disabled).toBe(true);
    expect(keys[0]!.textContent).toContain("Out of stock");
    expect(keys[1]!.textContent).toContain("Rs 96.00");
    expect(screen.getByText("Scan, search, or press Ctrl + 1–6 for a quick key.")).toBeTruthy();
  });

  it("Ctrl + n adds the key's product like Enter on a search result, from the search field", async () => {
    await renderSell();
    search().focus();
    press("2", { ctrlKey: true });
    await act(async () => undefined);
    expect(screen.getByRole("region", { name: "Current sale" }).textContent).toContain("Panadol");
    press("2", { ctrlKey: true });
    fireEvent.change(cash(), { target: { value: "500" } });
    press("F12");
    await act(async () => undefined);
    expect(pos.submitCheckout).toHaveBeenCalledWith(
      expect.objectContaining({ lines: [{ productId: panadol.productId, qty: 2 }] }),
    );
  });

  it("says why a key can't add its product, and ignores a key with nothing on it", async () => {
    await renderSell();
    press("1", { ctrlKey: true });
    await act(async () => undefined);
    expect(screen.getByRole("alert").textContent).toContain("Piriton 4mg Tablets isn't in stock here");
    press("5", { ctrlKey: true });
    expect(screen.getByRole("region", { name: "Current sale" }).textContent).not.toContain("Piriton");
  });
});


describe("a scan nothing here has (PD1 #559)", () => {
  it("says so, tells the catalog and empties the box for the next scan", async () => {
    pos.reportUnknownBarcode = jest.fn(async () => ({
      ok: true,
      value: { recorded: true, product: null },
    })) as never;
    await renderSell();
    await scan("4791234567898");
    expect(pos.reportUnknownBarcode).toHaveBeenCalledWith({ code: "4791234567898" });
    expect(screen.getByRole("alert").textContent).toContain("on the catalog list");
    expect(search().value).toBe("");
  });

  it("still says so with no connection, and leaves a mistyped name alone", async () => {
    pos.reportUnknownBarcode = jest.fn(async () => ({
      ok: false,
      error: { code: "OFFLINE", message: "No connection" },
    })) as never;
    await renderSell();
    await scan("zzzz");
    expect(pos.reportUnknownBarcode).not.toHaveBeenCalled();
    await scan("4791234567898");
    expect(screen.getByRole("alert").textContent).toBe(
      "No product has the barcode 4791234567898. Search for it by name.",
    );
  });
});
