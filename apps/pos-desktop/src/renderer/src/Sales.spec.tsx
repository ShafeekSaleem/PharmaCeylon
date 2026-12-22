/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import type { CounterSaleRow } from "../../shared/ipc-contract";
import { press, renderWithKeys, stubPos } from "../test/harness";
import { KeyScope } from "./keymap";
import { Sales } from "./Sales";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const row: CounterSaleRow = {
  saleId: id(1),
  invoiceNo: "INV-MAIN-12747",
  soldAt: "2026-12-21T09:01:00.000Z",
  grandTotal: "3355.00",
  itemCount: 3,
  summary: "1× Digital thermometer, 2× Listerine",
  paymentMethods: ["card"],
  sellerName: "Dinesh W.",
  customerName: null,
  displayStatus: "paid",
  counterLabel: "Counter 2",
};

const detail = {
  sale: {
    saleId: id(1),
    invoiceNo: "INV-MAIN-12747",
    soldAt: "2026-12-21T09:01:00.000Z",
    subtotal: "3355.00",
    taxTotal: "0.00",
    discountTotal: "0.00",
    grandTotal: "3355.00",
    amountPaid: "3355.00",
    changeDue: "0.00",
    sellerName: "Dinesh W.",
    discountApproverName: null,
    lines: [{ name: "Digital thermometer", qty: 1, unitPrice: "2155.00", discountAmount: "0.00", lineTotal: "2155.00" }],
    payments: [{ method: "card", amount: "3355.00", reference: "4821" }],
  },
  status: "posted",
  customerName: "Nimali Perera",
  activity: [
    { id: "a1", kind: "sale.posted", at: "2026-12-21T09:01:00.000Z", actorName: "Dinesh W.", body: null, details: {} },
  ],
};

let pos: Record<string, jest.Mock>;

beforeEach(() => {
  pos = stubPos({
    salesList: async () => ({ ok: true, value: { sales: [row], total: 38, shiftNumber: "S-0215" } }),
    saleDetail: async () => ({ ok: true, value: detail }),
    listPrinters: async () => [{ name: "EPSON", displayName: "EPSON TM-T82III" }],
    reprintSale: async () => ({ ok: true, error: null }),
    addSaleNote: async (input: { body: string }) => ({
      ok: true,
      value: { id: "n1", kind: "sale.note", at: "2026-12-21T09:30:00.000Z", actorName: "Dinesh W.", body: input.body, details: {} },
    }),
  });
});
afterEach(cleanup);

async function renderSales(onReturn = jest.fn()) {
  renderWithKeys(
    <KeyScope active>
      <Sales hasShift onReturn={onReturn} />
    </KeyScope>,
  );
  await act(async () => {});
  return onReturn;
}

describe("Sales page", () => {
  it("lists this shift's sales with one status each", async () => {
    await renderSales();
    expect(pos.salesList).toHaveBeenCalledWith({ scope: "shift" });
    expect(screen.getByRole("button", { name: /This shift · 38/ })).toBeTruthy();
    expect(screen.getByText("INV-MAIN-12747")).toBeTruthy();
    expect(screen.getByText("Paid")).toBeTruthy();
    expect(screen.getByText(/Showing 1 of 38 sales this shift \(S-0215\)/)).toBeTruthy();
  });

  it("switches to the whole branch today", async () => {
    await renderSales();
    fireEvent.click(screen.getByRole("button", { name: /Whole branch today/ }));
    await act(async () => {});
    expect(pos.salesList).toHaveBeenLastCalledWith({ scope: "today" });
  });

  it("opens a sale, prints it again and hands its items to Returns", async () => {
    const onReturn = await renderSales();
    fireEvent.click(screen.getByText("INV-MAIN-12747"));
    await act(async () => {});
    expect(pos.saleDetail).toHaveBeenCalledWith({ invoiceNo: "INV-MAIN-12747" });
    expect(screen.getByText("Digital thermometer")).toBeTruthy();
    expect(screen.getByText("Sold")).toBeTruthy();

    await act(async () => {
      press("F9");
    });
    expect(pos.reprintSale).toHaveBeenCalledWith({ invoiceNo: "INV-MAIN-12747", printerName: "EPSON" });
    expect(screen.getByText(/Receipt printed again, marked REPRINT/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Return items/ }));
    expect(onReturn).toHaveBeenCalledWith("INV-MAIN-12747");
  });

  it("adds a note on top of what happened", async () => {
    await renderSales();
    fireEvent.click(screen.getByText("INV-MAIN-12747"));
    await act(async () => {});
    fireEvent.change(screen.getByRole("textbox", { name: "Add a note for the team" }), {
      target: { value: "Customer called back" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    });
    expect(pos.addSaleNote).toHaveBeenCalledWith({ saleId: id(1), body: "Customer called back" });
    const items = screen.getByRole("list", { name: "What happened" }).querySelectorAll("li");
    expect(items[0]!.textContent).toContain("Customer called back");
  });

  it("starts on the whole branch when no shift is open", async () => {
    renderWithKeys(
      <KeyScope active>
        <Sales hasShift={false} onReturn={jest.fn()} />
      </KeyScope>,
    );
    await act(async () => {});
    expect(pos.salesList).toHaveBeenCalledWith({ scope: "today" });
    expect((screen.getByRole("button", { name: /This shift/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("shows the sale asked for last when answers arrive out of order", async () => {
    const second: CounterSaleRow = { ...row, saleId: id(2), invoiceNo: "INV-MAIN-12748" };
    pos.salesList!.mockImplementation(async () => ({
      ok: true,
      value: { sales: [row, second], total: 2, shiftNumber: "S-0215" },
    }));
    const answers: Record<string, (value: unknown) => void> = {};
    pos.saleDetail!.mockImplementation(
      ((input: { invoiceNo: string }) =>
        new Promise((resolve) => {
          answers[input.invoiceNo] = resolve;
        })) as never,
    );
    await renderSales();
    fireEvent.click(screen.getByText("INV-MAIN-12747"));
    fireEvent.click(screen.getByText("INV-MAIN-12748"));
    const secondDetail = {
      ...detail,
      sale: { ...detail.sale, saleId: id(2), invoiceNo: "INV-MAIN-12748", lines: [{ ...detail.sale.lines[0]!, name: "Panadol" }] },
    };
    await act(async () => {
      answers["INV-MAIN-12748"]!({ ok: true, value: secondDetail });
    });
    await act(async () => {
      answers["INV-MAIN-12747"]!({ ok: true, value: detail });
    });
    expect(screen.getByText("Panadol")).toBeTruthy();
    expect(screen.queryByText("Digital thermometer")).toBeNull();
  });

  it("offers no return for a refunded sale, on the button or F8", async () => {
    pos.saleDetail!.mockImplementation(async () => ({ ok: true, value: { ...detail, status: "refunded" } }));
    const onReturn = await renderSales();
    fireEvent.click(screen.getByText("INV-MAIN-12747"));
    await act(async () => {});
    expect((screen.getByRole("button", { name: /Return items/ }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => {
      press("F8");
    });
    expect(onReturn).not.toHaveBeenCalled();
  });
});
