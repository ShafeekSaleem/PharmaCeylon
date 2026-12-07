/**
 * The real Sell page on fixture answers, for screenshot captures (UI1 #205). Not shipped in the
 * Electron app — built only into screenshot.html. `?page=sell&state=empty|long-shift|progress`.
 */
import type { CatalogProduct } from "../../shared/ipc-contract";

export type SellShotState = "empty" | "long-shift" | "progress";

export function sellShotState(search: string): SellShotState | null {
  const params = new URLSearchParams(search);
  if (params.get("page") !== "sell") return null;
  const state = params.get("state");
  return state === "long-shift" || state === "progress" ? state : "empty";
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
  product(15, "Siddhalepa Balm 25g", "310.00", 18, { unit: "jar" }),
  product(16, "Dettol Antiseptic 125ml", "450.00", 9, { unit: "bottle" }),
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
  Object.defineProperty(window, "pos", {
    value: pos,
    configurable: true,
    writable: true,
  });
}
