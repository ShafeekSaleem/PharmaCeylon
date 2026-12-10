/**
 * The real Stock page on fixture answers, for screenshot captures (UI1 #205). Not shipped in the
 * Electron app — built only into screenshot.html. `?page=stock`: a cough syrup counted in
 * bottles, as the catalogue writes it ("BOTTLE"), with one batch past expiry to write off.
 */
import type { ProductStock, StockAttention, StockBatch, StockRow } from "../../shared/ipc-contract";

export function stockShot(search: string): boolean {
  return new URLSearchParams(search).get("page") === "stock";
}

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SYRUP = id(901);
const day = (offset: number) => {
  const d = new Date(Date.now() + offset * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const row = (n: number, overrides: Partial<StockRow>): StockRow => ({
  productId: id(900 + n),
  name: "Product",
  strength: null,
  unit: "BOTTLE",
  manufacturer: null,
  unitsPerPack: 1,
  packLabel: null,
  requiresPrescription: false,
  isControlled: false,
  reorderLevel: 10,
  stockStatus: "ok",
  available: 40,
  onHand: 40,
  quarantined: 0,
  reserved: 0,
  batchCount: 2,
  nearExpiryBatchCount: 0,
  expiredBatchCount: 0,
  nextExpiry: day(200),
  lastSoldAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
  ...overrides,
});

const batch = (n: number, overrides: Partial<StockBatch>): StockBatch => ({
  batchId: id(950 + n),
  batchNo: `BD-${4400 + n}`,
  expiryDate: day(200),
  daysToExpiry: 200,
  expired: false,
  nearExpiry: false,
  needsExpiryReview: false,
  isQuarantined: false,
  quarantineReason: null,
  onHand: 0,
  available: 0,
  reserved: 0,
  quarantined: 0,
  sellingPrice: "1150.00",
  costPrice: "860.00",
  ...overrides,
});

const syrup: ProductStock = {
  product: {
    productId: SYRUP,
    name: "Benadryl Cough Syrup 100ml",
    genericName: "Diphenhydramine",
    strength: null,
    manufacturer: "Johnson & Johnson",
    unit: "BOTTLE",
    unitsPerPack: 12,
    packLabel: "Carton of 12",
    requiresPrescription: false,
    isControlled: false,
    reorderLevel: 10,
  },
  stockStatus: "ok",
  totals: { onHand: 31, available: 28, quarantined: 3, reserved: 0, expired: 3 },
  batches: [
    batch(1, { expiryDate: day(-12), daysToExpiry: -12, expired: true, isQuarantined: true, onHand: 3, quarantined: 3 }),
    batch(2, { expiryDate: day(21), daysToExpiry: 21, nearExpiry: true, onHand: 4, available: 4 }),
    batch(3, { expiryDate: day(260), daysToExpiry: 260, onHand: 24, available: 24 }),
  ],
  reservations: [],
  otherBranches: {
    allowed: true,
    branches: [
      { branchId: id(981), name: "Bambalapitiya", band: "in_stock" },
      { branchId: id(982), name: "Galle", band: "low" },
    ],
  },
  movements: [
    {
      id: id(990),
      occurredAt: new Date(Date.now() - 3 * 86_400_000).toISOString(),
      movementType: "purchase_in",
      batchNo: "BD-4403",
      qtyDelta: 24,
      quarantineDelta: 0,
      actorName: "Hemas",
    },
    {
      id: id(991),
      occurredAt: new Date(Date.now() - 86_400_000).toISOString(),
      movementType: "sale_out",
      batchNo: "BD-4402",
      qtyDelta: -2,
      quarantineDelta: 0,
      actorName: "Sachini R.",
    },
  ],
  writeOffLimit: "10000.00",
};

const attention: StockAttention = {
  expiringBatches: 4,
  expiredBatches: 1,
  quarantinedProducts: 2,
  quarantinedUnits: 5,
  lowStockProducts: 6,
  expiryWarningDays: 30,
};

export function installStockFixture() {
  const ok = <T,>(value: T) => Promise.resolve({ ok: true as const, value });
  const items = [
    row(1, { name: "Benadryl Cough Syrup 100ml", available: 28, onHand: 31, quarantined: 3, batchCount: 3,
      nearExpiryBatchCount: 1, expiredBatchCount: 1, nextExpiry: day(21) }),
    row(2, { name: "Benadryl Dry Cough 100ml", available: 6, onHand: 6, stockStatus: "low", batchCount: 1 }),
    row(3, { name: "Piriton Syrup 60ml", available: 0, onHand: 0, stockStatus: "out", batchCount: 0, nextExpiry: null }),
  ];
  const pos = {
    stockSearch: () => ok({ items, total: items.length, expiryWarningDays: 30 }),
    stockAttention: () => ok(attention),
    productStock: () => ok(syrup),
    stockPermissions: () => ok({ quarantine: true, releaseQuarantine: true, writeOff: true }),
    adjustStock: () => ok({ qty: 0, movementType: "adjustment_out" }),
  };
  Object.defineProperty(window, "pos", { value: pos, configurable: true, writable: true });
}
