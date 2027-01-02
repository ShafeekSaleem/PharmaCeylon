/**
 * The real Sell page on fixture answers, for screenshot captures (UI1 #205). Not shipped in the
 * Electron app — built only into screenshot.html. `?page=sell&state=empty|long-shift|progress|member`.
 */
import type { CatalogProduct } from "../../shared/ipc-contract";

export type SellShotState = "empty" | "long-shift" | "progress" | "journey" | "member";

export function sellShotState(search: string): SellShotState | null {
  const params = new URLSearchParams(search);
  if (params.get("page") !== "sell") return null;
  const state = params.get("state");
  return state === "long-shift" || state === "progress" || state === "journey" || state === "member"
    ? state
    : "empty";
}

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const product = (
  n: number,
  name: string,
  unitPrice: string,
  available: number,
  extra: Partial<CatalogProduct> = {},
): CatalogProduct => ({
  productId: id(n),
  name,
  sku: `SKU${n}`,
  barcode: `47900000000${n}`,
  strength: null,
  unit: "strip",
  unitPrice,
  available,
  needsPharmacist: false,
  requiresPrescription: false,
  isControlled: false,
  ...extra,
});

export const sellShotProducts: CatalogProduct[] = [
  product(11, "Panadol 500mg Tablets", "96.00", 140),
  product(12, "Vitamin C 500mg Tablets", "220.00", 36),
  product(13, "Amoxicillin 500mg Capsules", "185.00", 60, {
    needsPharmacist: true,
    requiresPrescription: true,
  }),
  product(14, "Piriton 4mg Tablets", "40.00", 0),
  product(15, "Siddhalepa Balm 25g", "310.00", 18, { unit: "jar", loyaltyClass: "retail" }),
  product(16, "Dettol Antiseptic 125ml", "450.00", 9, { unit: "bottle", loyaltyClass: "retail" }),
];

export function installSellFixture() {
  const ok = <T,>(value: T) => Promise.resolve({ ok: true as const, value });
  try {
    window.localStorage.setItem(
      "pos.sell.recent-sold",
      JSON.stringify([id(11), id(15), id(12), id(14), id(16)]),
    );
  } catch {
    // No storage: the list stays empty.
  }
  const pos = {
    catalog: () =>
      ok({
        products: sellShotProducts,
        vatRatePercent: 0,
        maxDiscountPercent: 10,
        quickKeys: [11, 12, 14, 13, 16, 15].map((n, i) => ({
          key: i + 1,
          productId: id(n),
          name: sellShotProducts.find((p) => p.productId === id(n))!.name,
        })),
      }),
    listHolds: () =>
      ok([
        {
          holdId: id(90),
          holdRef: "H-0009",
          label: null,
          itemCount: 2,
          total: "316.00",
          createdAt: "2026-11-11T09:12:00.000Z",
          heldBy: "Sachini Rathnayake",
        },
      ]),
    pendingCheckouts: () => Promise.resolve([]),
    listPrinters: () =>
      Promise.resolve([
        { name: "EPSON_TM_T82III", displayName: "EPSON TM-T82III" },
      ]),
    printSaleReceipt: () => Promise.resolve({ ok: true }),
    searchPrescriptions: () => ok([]),
    listApprovers: () => ok([]),
  };
  // T1 #275: `state=journey` answers every call a whole sale makes, and keeps each request on
  // `window.__journey` so a browser test driven by the keyboard alone can check what was sent.
  const state = new URLSearchParams(window.location.search).get("state");
  const journey = state === "journey";
  Object.defineProperty(window, "pos", {
    value: journey
      ? { ...pos, ...journeyAnswers(ok) }
      : state === "member"
        ? { ...pos, ...memberAnswers(ok) }
        : pos,
    configurable: true,
    writable: true,
  });
}

/** C1 #397: `state=member` finds a Gold member with points to use, and one customer who never joined. */
function memberAnswers(ok: <T>(value: T) => Promise<{ ok: true; value: T }>) {
  const gold = { id: id(82), name: "Gold", rank: 2 };
  const perks = { memberDiscountPercent: "5.00", freeDelivery: true, priority: true };
  const code = (points: number, verified: boolean) => ({
    codeId: id(83),
    points,
    value: `${points}.00`,
    sentTo: "••• 4504",
    expiresAt: new Date(Date.now() + 300_000).toISOString(),
    verified,
    attemptsLeft: 3,
    useBy: null,
  });
  let asked = 0;
  return {
    searchCustomers: () =>
      ok([
        { customerId: id(80), fullName: "Ruwan Silva", phone: "077 123 4504", rewards: { member: true, tier: gold } },
        { customerId: id(81), fullName: "Gayani Silva", phone: "077 123 4513", rewards: { member: false, tier: null } },
      ]),
    customerLoyalty: ({ customerId }: { customerId: string }) =>
      ok({
        programEnabled: true,
        consentText:
          "I agree to join the PharmaCeylon rewards programme. My mobile number and purchases will be used to give me points and member benefits, and I can leave at any time.",
        hasMobile: true,
        member:
          customerId === id(80)
            ? {
                status: "active",
                tier: gold,
                pointsBalance: 1240,
                pointsValue: "1240.00",
                expiringSoon: { points: 150, firstOn: "2027-01-08" },
                perks,
              }
            : null,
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
            { id: id(84), name: "Member", rank: 0, memberDiscountPercent: "0.00", freeDelivery: false, priority: false },
            { ...gold, ...perks },
          ],
        },
      }),
    requestPointsCode: ({ points }: { points: number }) => {
      asked = points;
      return ok(code(points, false));
    },
    verifyPointsCode: () => ok(code(asked, true)),
  };
}

/** A controlled prescription item, a customer, a prescription and the people who co-sign. */
export const journeyControlled = product(
  17,
  "Diazepam 5mg Tablets",
  "50.00",
  30,
  {
    needsPharmacist: true,
    requiresPrescription: true,
    isControlled: true,
  },
);

function journeyAnswers(ok: <T>(value: T) => Promise<{ ok: true; value: T }>) {
  const calls: Record<string, unknown[]> = {};
  (window as unknown as { __journey: typeof calls }).__journey = calls;
  const record =
    <T,>(name: string, answer: (input: unknown) => T) =>
    (input: unknown) => {
      (calls[name] ??= []).push(input);
      return answer(input);
    };
  const customer = {
    customerId: id(70),
    fullName: "Kamala Perera",
    phone: "+94 77 123 4567",
  };
  return {
    catalog: () =>
      ok({
        products: [...sellShotProducts, journeyControlled],
        vatRatePercent: 0,
        maxDiscountPercent: 10,
        quickKeys: [],
      }),
    searchCustomers: record("searchCustomers", () => ok([customer])),
    searchPrescriptions: record("searchPrescriptions", () =>
      ok([
        {
          prescriptionId: id(71),
          rxNumber: "RX-0042",
          patientName: customer.fullName,
          doctorName: "S. Fernando",
          issuedOn: "2026-12-01",
          validUntil: "2027-01-01",
          validByRule: false,
          expired: false,
          cancelled: false,
          checked: true,
          checkedByName: "Nirosha Pharmacist",
          revision: 1,
          customerId: customer.customerId,
          customerName: customer.fullName,
        },
      ]),
    ),
    listApprovers: () =>
      ok([{ userId: id(72), fullName: "Nirosha Pharmacist", hasPin: true }]),
    listDiscountApprovers: () =>
      ok([{ userId: id(73), fullName: "Nimal Manager", hasPin: true }]),
    submitCheckout: record("submitCheckout", () =>
      ok({
        saleId: id(74),
        invoiceNo: "KOL-T1-000123",
        soldAt: new Date().toISOString(),
        subtotal: "200.00",
        taxTotal: "0.00",
        discountTotal: "50.00",
        grandTotal: "150.00",
        amountPaid: "150.00",
        changeDue: "0.00",
        sellerName: "Sachini Rathnayake",
        discountApproverName: "Nimal Manager",
        lines: [],
        payments: [],
      }),
    ),
    printSaleReceipt: record("printSaleReceipt", () =>
      Promise.resolve({ ok: true }),
    ),
  };
}
