/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import type { CatalogProduct } from "../../shared/ipc-contract";
import { press, renderWithKeys, stubPos } from "../test/harness";
import { KeyScope } from "./keymap";
import { Sell } from "./Sell";

const panadol: CatalogProduct = {
  productId: "00000000-0000-4000-8000-00000000a001",
  name: "Panadol 500mg Tablets",
  sku: "PAN500",
  barcode: "4791234567890",
  strength: null,
  unit: "strip",
  unitPrice: "500.00",
  available: 40,
  needsPharmacist: false,
  requiresPrescription: false,
  isControlled: false,
};
const customer = {
  customerId: "00000000-0000-4000-8000-00000000c001",
  fullName: "Kamala Silva",
  phone: "0771234567",
};

let pos: Record<string, jest.Mock>;

beforeEach(() => {
  jest.useFakeTimers();
  pos = stubPos({
    catalog: async () => ({
      ok: true,
      value: { products: [panadol], vatRatePercent: 0, maxDiscountPercent: 10 },
    }),
    listHolds: async () => ({ ok: true, value: [] }),
    pendingCheckouts: async () => [],
    searchCustomers: async () => ({ ok: true, value: [customer] }),
    customerLoyalty: async () => ({
      ok: true,
      value: { programEnabled: false, consentText: "", hasMobile: true, member: null, program: null },
    }),
  });
  pos.submitCheckout!.mockImplementation(() => new Promise(() => undefined));
});
afterEach(() => {
  cleanup();
  jest.useRealTimers();
});

async function renderSell(online = true) {
  renderWithKeys(
    <KeyScope active>
      <Sell online={online} />
    </KeyScope>,
  );
  await act(async () => undefined);
}

async function scan(code: string) {
  const search = screen.getByLabelText("Scan or search") as HTMLInputElement;
  fireEvent.change(search, { target: { value: code } });
  fireEvent.submit(search.closest("form")!);
  await act(async () => undefined);
}

async function addCustomer() {
  press("F7");
  fireEvent.change(screen.getByLabelText("Find a customer"), { target: { value: "Kamala" } });
  fireEvent.submit(screen.getByLabelText("Find a customer").closest("form")!);
  await act(async () => undefined);
  fireEvent.click(screen.getByRole("button", { name: /Kamala Silva/ }));
  await act(async () => undefined);
  await act(async () => undefined);
}

const onAccount = () => screen.getByRole("button", { name: "On account" }) as HTMLButtonElement;

describe("selling on the customer's account", () => {
  it("needs a customer on the sale", async () => {
    await renderSell();
    await scan(panadol.barcode!);
    expect(onAccount().disabled).toBe(true);
    expect(onAccount().title).toBe("Choose the customer to put this sale on their account.");
  });

  it("needs the server", async () => {
    await renderSell(false);
    await scan(panadol.barcode!);
    expect(onAccount().disabled).toBe(true);
    expect(onAccount().title).toBe("Credit sales need the server.");
  });

  it("puts what is left to pay on the customer's account", async () => {
    await renderSell();
    await addCustomer();
    await scan(panadol.barcode!);
    await scan(panadol.barcode!);
    fireEvent.click(onAccount());
    expect(screen.getByText(/On Kamala Silva.s account/)).toBeTruthy();
    press("F12");
    expect(pos.submitCheckout).toHaveBeenCalledWith(
      expect.objectContaining({
        tender: { creditAmount: "1000.00" },
        dispensing: { customerId: customer.customerId },
      }),
    );
  });

  it("goes back to cash when the customer is taken off the sale", async () => {
    await renderSell();
    await addCustomer();
    await scan(panadol.barcode!);
    fireEvent.click(onAccount());
    expect(onAccount().getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Remove customer" }));
    await act(async () => undefined);
    expect(screen.getByRole("button", { name: "Cash" }).getAttribute("aria-pressed")).toBe("true");
  });
});
