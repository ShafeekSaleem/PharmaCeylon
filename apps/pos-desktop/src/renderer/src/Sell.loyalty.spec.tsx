/** @jest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import type { CatalogProduct, CounterLoyalty, PointsCode } from "../../shared/ipc-contract";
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
const codeId = "00000000-0000-4000-8000-00000000d001";

const membership: CounterLoyalty = {
  programEnabled: true,
  consentText: "I agree to join the PharmaCeylon rewards programme.",
  hasMobile: true,
  member: {
    status: "active",
    tier: { id: "00000000-0000-4000-8000-00000000e001", name: "Gold", rank: 2 },
    pointsBalance: 1240,
    pointsValue: "1240.00",
    expiringSoon: null,
    perks: { memberDiscountPercent: "0.00", freeDelivery: true, priority: true },
  },
  program: {
    pointValue: "1.00",
    minRedeemPoints: 100,
    maxRedeemPercent: 50,
    smsReady: true,
    codeLength: 6,
    codeMinutes: 5,
    pointsPerSpendUnit: 1,
    spendUnit: "100.00",
    tiers: [
      { id: "00000000-0000-4000-8000-00000000e000", name: "Member", rank: 0, memberDiscountPercent: "0.00", freeDelivery: false, priority: false },
      { id: "00000000-0000-4000-8000-00000000e001", name: "Gold", rank: 2, memberDiscountPercent: "0.00", freeDelivery: true, priority: true },
    ],
  },
};
const sent: PointsCode = {
  codeId,
  points: 400,
  value: "400.00",
  sentTo: "••• 4567",
  expiresAt: "2026-12-11T10:05:00.000Z",
  verified: false,
  attemptsLeft: 3,
  useBy: null,
};

let pos: Record<string, jest.Mock>;
let loyaltyReply: CounterLoyalty;
/** The points the last code was asked for. */
let asked = 0;

beforeEach(() => {
  jest.useFakeTimers();
  loyaltyReply = membership;
  pos = stubPos({
    catalog: async () => ({
      ok: true,
      value: { products: [panadol], vatRatePercent: 0, maxDiscountPercent: 10 },
    }),
    listHolds: async () => ({ ok: true, value: [] }),
    pendingCheckouts: async () => [],
    searchCustomers: async () => ({ ok: true, value: [customer] }),
    customerLoyalty: async () => ({ ok: true, value: loyaltyReply }),
    requestPointsCode: async ({ points }: { points: number }) => {
      asked = points;
      return { ok: true, value: { ...sent, points, value: `${points}.00` } };
    },
    verifyPointsCode: async () => ({
      ok: true,
      value: { ...sent, points: asked, verified: true, useBy: "2026-12-11T10:15:00.000Z" },
    }),
  });
});
afterEach(() => {
  cleanup();
  jest.useRealTimers();
});

async function renderSell() {
  renderWithKeys(
    <KeyScope active>
      <Sell />
    </KeyScope>,
  );
  await act(async () => undefined);
}

const search = () => screen.getByLabelText("Scan or search") as HTMLInputElement;

async function scan(code: string) {
  fireEvent.change(search(), { target: { value: code } });
  fireEvent.submit(search().closest("form")!);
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

describe("rewards at the counter (C1 #397)", () => {
  it("shows the member's tier, points and perks on the customer card", async () => {
    await renderSell();
    await addCustomer();
    expect(pos.customerLoyalty).toHaveBeenCalledWith({ customerId: customer.customerId });
    expect(screen.getByText("Gold")).toBeTruthy();
    expect(screen.getByText("1,240 pts")).toBeTruthy();
    expect(screen.getByText("Free delivery")).toBeTruthy();
    expect(screen.getByText("and refill priority")).toBeTruthy();
  });

  it("pays part of the bill with points once the customer reads back the code", async () => {
    pos.submitCheckout!.mockImplementation(() => new Promise(() => undefined));
    await renderSell();
    await addCustomer();
    // Two strips: Rs 1,000.00, so up to 500 points.
    await scan(panadol.barcode!);
    await scan(panadol.barcode!);
    press("F4");
    await act(async () => undefined);
    const dialog = screen.getByRole("dialog", { name: "Use points" });
    const amount = screen.getByLabelText(/How many points/) as HTMLInputElement;
    expect(amount.value).toBe("500");
    fireEvent.change(amount, { target: { value: "400" } });
    fireEvent.click(screen.getByRole("button", { name: /Text the code/ }));
    await act(async () => undefined);
    expect(pos.requestPointsCode).toHaveBeenCalledWith({ customerId: customer.customerId, points: 400 });
    expect(dialog.textContent).toContain("Kamala Silva · Gold · 1,240 pts");
    expect(dialog.textContent).toContain("Sent to ••• 4567. Works for 5 minutes.");
    // Rs 1,000.00 less the 400 points.
    expect(dialog.textContent).toContain("Left to payRs 600.00");

    fireEvent.change(screen.getByLabelText("Code the customer reads out"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: /Check code/ }));
    await act(async () => undefined);
    expect(pos.verifyPointsCode).toHaveBeenCalledWith({ customerId: customer.customerId, codeId, code: "123456" });
    // The right code puts the points on the bill straight away.
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("400 pts used")).toBeTruthy();
    expect(screen.getByText("Left to pay")).toBeTruthy();

    // The quick "Exact" cash is what's left after the points.
    fireEvent.click(screen.getByRole("button", { name: "Exact" }));
    press("F12");
    expect(pos.submitCheckout).toHaveBeenCalledWith(
      expect.objectContaining({
        tender: { cashAmount: "600.00", loyalty: { codeId, amount: "400.00" } },
        dispensing: { customerId: customer.customerId },
      }),
    );
  });

  it("spends points from the keyboard alone, from F4 to F12", async () => {
    pos.submitCheckout!.mockImplementation(() => new Promise(() => undefined));
    await renderSell();
    await addCustomer();
    await scan(panadol.barcode!);
    await scan(panadol.barcode!);
    // Typing goes into whatever has focus, as it would with a real keyboard.
    const type = (text: string) => fireEvent.change(document.activeElement!, { target: { value: text } });

    press("F4");
    await act(async () => undefined);
    expect(document.activeElement).toBe(screen.getByLabelText(/How many points/));
    type("400");
    press("Enter");
    await act(async () => undefined);
    expect(pos.requestPointsCode).toHaveBeenCalledWith({ customerId: customer.customerId, points: 400 });

    // The code box takes focus once the text has gone.
    expect(document.activeElement).toBe(screen.getByLabelText("Code the customer reads out"));
    type("123456");
    press("Enter");
    await act(async () => undefined);
    expect(pos.verifyPointsCode).toHaveBeenCalledWith({ customerId: customer.customerId, codeId, code: "123456" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("Left to pay")).toBeTruthy();

    // The first digit typed on the sale moves into the cash box; the rest are typed there.
    press("6");
    await act(async () => {
      jest.runOnlyPendingTimers();
    });
    expect(document.activeElement?.id).toBe("sell-cash");
    type("600.00");
    press("F12");
    expect(pos.submitCheckout).toHaveBeenCalledWith(
      expect.objectContaining({ tender: { cashAmount: "600.00", loyalty: { codeId, amount: "400.00" } } }),
    );
  });

  it("closes the points sheet with Escape and leaves the bill as it was", async () => {
    await renderSell();
    await addCustomer();
    await scan(panadol.barcode!);
    press("F4");
    await act(async () => undefined);
    expect(screen.getByRole("dialog", { name: "Use points" })).toBeTruthy();
    press("Escape");
    await act(async () => undefined);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(pos.requestPointsCode).not.toHaveBeenCalled();
    expect(screen.queryByText("Left to pay")).toBeNull();
  });

  it("takes the points off when the code can't pay the sale any more", async () => {
    pos.submitCheckout!.mockImplementation(async () => ({
      ok: false,
      error: { code: "LOYALTY_CODE_EXPIRED", message: "This code has expired. Send a new one." },
    }));
    await renderSell();
    await addCustomer();
    await scan(panadol.barcode!);
    await scan(panadol.barcode!);
    press("F4");
    await act(async () => undefined);
    fireEvent.click(screen.getByRole("button", { name: /Text the code/ }));
    await act(async () => undefined);
    fireEvent.change(screen.getByLabelText("Code the customer reads out"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: /Check code/ }));
    await act(async () => undefined);
    fireEvent.click(screen.getByRole("button", { name: "Exact" }));
    press("F12");
    await act(async () => undefined);
    expect(screen.getByText("This code has expired. Send a new one.")).toBeTruthy();
    expect(screen.queryByText("Left to pay")).toBeNull();
  });

  it("signs a customer up with the wording read to them (F3)", async () => {
    loyaltyReply = { ...membership, member: null };
    pos.enrolLoyalty!.mockImplementation(async () => ({ ok: true, value: membership }));
    await renderSell();
    await addCustomer();
    expect(screen.getByText("Not a rewards member")).toBeTruthy();
    press("F3");
    await act(async () => undefined);
    const sheet = screen.getByRole("dialog", { name: "Join rewards" });
    expect(within(sheet).getByText("1 pt for every Rs 100, and each point is worth Rs 1.")).toBeTruthy();
    expect(within(sheet).getByText("Free delivery and refill priority from Gold.")).toBeTruthy();
    const signUp = within(sheet).getByRole("button", { name: /^Join rewards/ }) as HTMLButtonElement;
    expect(signUp.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("The customer heard this and agreed"));
    fireEvent.click(signUp);
    await act(async () => undefined);
    await act(async () => undefined);
    expect(pos.enrolLoyalty).toHaveBeenCalledWith({
      customerId: customer.customerId,
      consentText: membership.consentText,
    });
    expect(screen.getByText("Kamala Silva is now a rewards member.")).toBeTruthy();
    expect(screen.getByText("Gold")).toBeTruthy();
  });

  it("lowers the points on a checked code without a new text, and takes them off", async () => {
    await renderSell();
    await addCustomer();
    await scan(panadol.barcode!);
    await scan(panadol.barcode!);
    press("F4");
    await act(async () => undefined);
    fireEvent.click(screen.getByRole("button", { name: "400" }));
    fireEvent.click(screen.getByRole("button", { name: /Text the code/ }));
    await act(async () => undefined);
    fireEvent.change(screen.getByLabelText("Code the customer reads out"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: /Check code/ }));
    await act(async () => undefined);

    fireEvent.click(screen.getByRole("button", { name: /400 pts used/ }));
    fireEvent.click(screen.getByRole("button", { name: "200" }));
    fireEvent.click(screen.getByRole("button", { name: /^Use 200 pts/ }));
    expect(screen.getByText("200 pts used")).toBeTruthy();
    expect(pos.requestPointsCode).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /200 pts used/ }));
    fireEvent.click(screen.getByRole("button", { name: "Take points off" }));
    expect(screen.queryByText("Left to pay")).toBeNull();
    expect(screen.getByText("Total to pay")).toBeTruthy();
  });

  it("says on the bill why a member's points can't be used", async () => {
    loyaltyReply = { ...membership, member: { ...membership.member!, pointsBalance: 80 } };
    await renderSell();
    await addCustomer();
    await scan(panadol.barcode!);
    const row = screen.getByRole("button", { name: /Use points/ }) as HTMLButtonElement;
    expect(row.disabled).toBe(true);
    expect(row.textContent).toContain("they have 80 pts");
  });

  it("finds a customer as the name is typed, shows who is a member, and picks from the keyboard", async () => {
    const gold = membership.member!.tier!;
    const other = { customerId: "00000000-0000-4000-8000-00000000c002", fullName: "Nethmi Silva", phone: null };
    pos.searchCustomers!.mockImplementation(async () => ({
      ok: true,
      value: [
        { ...customer, rewards: { member: true, tier: gold } },
        { ...other, rewards: { member: false, tier: null } },
      ],
    }));
    await renderSell();
    press("F7");
    const field = screen.getByLabelText("Find a customer");
    fireEvent.change(field, { target: { value: "silva" } });
    expect(pos.searchCustomers).not.toHaveBeenCalled();
    await act(async () => {
      jest.advanceTimersByTime(400);
    });
    expect(pos.searchCustomers).toHaveBeenCalledWith({ q: "silva" });
    expect(screen.getByText("Gold")).toBeTruthy();
    expect(screen.getByText("Not a member")).toBeTruthy();
    fireEvent.keyDown(field, { key: "ArrowDown" });
    fireEvent.submit(field.closest("form")!);
    await act(async () => undefined);
    expect(screen.getByText("Nethmi Silva")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Change customer" })).toBeTruthy();
    expect(pos.searchCustomers).toHaveBeenCalledTimes(1);
  });

  it("never picks from the last search's list while a new one is out", async () => {
    const other = { customerId: "00000000-0000-4000-8000-00000000c003", fullName: "Sita Perera", phone: null };
    let answer: (value: unknown) => void = () => undefined;
    pos.searchCustomers!.mockImplementation(((input: { q: string }) =>
      input.q === "si"
        ? Promise.resolve({ ok: true, value: [other] })
        : new Promise((resolve) => (answer = resolve))) as never);
    await renderSell();
    press("F7");
    const field = screen.getByLabelText("Find a customer");
    const typeAndWait = async (text: string) => {
      fireEvent.change(field, { target: { value: text } });
      await act(async () => {
        jest.advanceTimersByTime(400);
      });
    };
    await typeAndWait("si");
    expect(screen.getByText("Sita Perera")).toBeTruthy();
    await typeAndWait("silva");
    fireEvent.submit(field.closest("form")!);
    await act(async () => undefined);
    // Still searching: Sita isn't on the sale.
    expect(screen.getByLabelText("Find a customer")).toBeTruthy();
    expect(pos.customerLoyalty).not.toHaveBeenCalled();
    await act(async () => answer({ ok: true, value: [customer] }));
    fireEvent.submit(field.closest("form")!);
    await act(async () => undefined);
    expect(pos.customerLoyalty).toHaveBeenCalledWith({ customerId: customer.customerId });
  });

  it("leaves the bill alone when the points sheet is closed while a code is being checked", async () => {
    let answer: (value: unknown) => void = () => undefined;
    pos.verifyPointsCode!.mockImplementation((() => new Promise((resolve) => (answer = resolve))) as never);
    await renderSell();
    await addCustomer();
    await scan(panadol.barcode!);
    await scan(panadol.barcode!);
    press("F4");
    await act(async () => undefined);
    fireEvent.click(screen.getByRole("button", { name: /Text the code/ }));
    await act(async () => undefined);
    fireEvent.change(screen.getByLabelText("Code the customer reads out"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: /Check code/ }));
    press("Escape");
    await act(async () => undefined);
    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => answer({ ok: true, value: { ...sent, points: 500, verified: true, useBy: "2026-12-11T10:15:00.000Z" } }));
    expect(screen.queryByText(/pts used/)).toBeNull();
    expect(screen.queryByText("Left to pay")).toBeNull();
  });

  it("does on Enter what the button says, after the points are changed", async () => {
    await renderSell();
    await addCustomer();
    await scan(panadol.barcode!);
    await scan(panadol.barcode!);
    press("F4");
    await act(async () => undefined);
    fireEvent.click(screen.getByRole("button", { name: "400" }));
    press("Enter");
    await act(async () => undefined);
    expect(pos.requestPointsCode).toHaveBeenCalledTimes(1);
    // Fewer points: the code already sent still covers them, so Enter goes to the code.
    fireEvent.click(screen.getByRole("button", { name: "200" }));
    expect(screen.getByRole("button", { name: /Check code/ })).toBeTruthy();
    press("Enter");
    await act(async () => undefined);
    expect(pos.requestPointsCode).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(screen.getByLabelText("Code the customer reads out"));
    // More points than it was sent for: the button and Enter both text a new one.
    fireEvent.click(screen.getByRole("button", { name: /^Most, 500/ }));
    expect(screen.getByRole("button", { name: /Text a new code/ })).toBeTruthy();
    press("Enter");
    await act(async () => undefined);
    expect(pos.requestPointsCode).toHaveBeenLastCalledWith({ customerId: customer.customerId, points: 500 });
  });

  it("leaves points off while the counter is offline", async () => {
    renderWithKeys(
      <KeyScope active>
        <Sell online={false} />
      </KeyScope>,
    );
    await act(async () => undefined);
    await addCustomer();
    expect(pos.customerLoyalty).not.toHaveBeenCalled();
    await scan(panadol.barcode!);
    press("F4");
    await act(async () => undefined);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  describe("the member discount on retail items (phase 5c)", () => {
    const vitamins: CatalogProduct = {
      ...panadol,
      productId: "00000000-0000-4000-8000-00000000a002",
      name: "Vitamin C 1000mg",
      barcode: "4790000000001",
      unitPrice: "1050.00",
      loyaltyClass: "retail",
    };
    beforeEach(() => {
      loyaltyReply = {
        ...membership,
        member: {
          ...membership.member!,
          perks: { memberDiscountPercent: "5.00", freeDelivery: true, priority: true },
        },
      };
      pos.catalog!.mockImplementation(async () => ({
        ok: true,
        value: {
          products: [{ ...panadol, loyaltyClass: "otc" }, vitamins],
          vatRatePercent: 0,
          maxDiscountPercent: 10,
        },
      }));
      pos.holdCart = jest.fn(async () => ({ ok: true, value: { holdRef: "H-0001" } })) as never;
    });

    it("marks a member's retail line, shows it in the totals and sends it with the sale", async () => {
      pos.submitCheckout!.mockImplementation(() => new Promise(() => undefined));
      await renderSell();
      await addCustomer();
      await scan(vitamins.barcode!);
      await scan(vitamins.barcode!);
      await scan(panadol.barcode!);
      expect(screen.getAllByText("5% member discount")).toHaveLength(1); // not on the OTC line
      expect(screen.getByText("Gold discount")).toBeTruthy();
      expect(screen.getByText("−105.00")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Exact" }));
      press("F12");
      expect(pos.submitCheckout).toHaveBeenCalledWith(
        expect.objectContaining({
          lines: [
            { productId: vitamins.productId, qty: 2, memberDiscountMinor: 10_500 },
            { productId: panadol.productId, qty: 1 },
          ],
          tender: { cashAmount: "2495.00" },
        }),
      );
    });

    it("leaves the member discount off a held sale", async () => {
      await renderSell();
      await addCustomer();
      await scan(vitamins.barcode!);
      press("F8");
      await act(async () => undefined);
      expect(pos.holdCart).toHaveBeenCalledWith(
        expect.objectContaining({ lines: [{ productId: vitamins.productId, qty: 1 }] }),
      );
    });

    it("gives no member discount while offline", async () => {
      renderWithKeys(
        <KeyScope active>
          <Sell online={false} />
        </KeyScope>,
      );
      await act(async () => undefined);
      await addCustomer();
      await scan(vitamins.barcode!);
      expect(screen.queryByText(/member discount/i)).toBeNull();
    });
  });
});
