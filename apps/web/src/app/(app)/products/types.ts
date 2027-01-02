import type { SortDir } from "@/components/ui";

export type ProductCategory = {
  id: string;
  name: string;
  parentCategoryId: string | null;
  /** Stable SaaS-level key for seeded categories, e.g. "MEDICINES". Null for tenant-created ones. */
  canonicalKey?: string | null;
  /** Departments a tenant hasn't opted into stay inactive rather than being deleted. */
  isActive?: boolean;
  productCount?: number;
};

export type ProductTag = {
  id: string;
  name: string;
  /** Applied by the NMRA import and re-applied on every refresh — not renameable or deletable. */
  isSystem?: boolean;
  canonicalKey?: string | null;
  productCount?: number;
  /** Products the pharmacy sells carrying this tag — the headline number. */
  rangedCount?: number;
  /** Reference-catalog rows carrying it. Context beside the ranged count. */
  referenceCount?: number;
};

export type ProductAlias = {
  id: string;
  aliasText: string;
  aliasType: string;
};

export type TenantProductAlias = ProductAlias & {
  productId: string;
  product: { id: string; sku: string; name: string };
};

export type StockStatus = "out" | "low" | "ok";

/**
 * Does this pharmacy sell the product?
 *
 * REFERENCE — an imported registry record, searchable in Search Catalog but kept out of the
 * shop's own product list and out of transaction pickers.
 * RANGED — part of what the pharmacy stocks and sells.
 *
 * Separate from `isActive`, which is the pharmacist-owned "is this record enabled" flag:
 * a RANGED product that is inactive is a discontinued line.
 */
export type ProductRangeStatus = "REFERENCE" | "RANGED";

/** Catalog record origin. NMRA-specific fields only apply when source = NMRA. */
export type CatalogSource =
  | "NMRA"
  | "MANUAL"
  | "SUPPLIER"
  | "CSV_IMPORT"
  | "BARCODE";

/** One code that scans as a product, and how many sellable units one scan stands for. */
export type ProductBarcode = {
  id: string;
  code: string;
  quantity: number;
  label: string | null;
  isPrimary: boolean;
};

export type Product = {
  id: string;
  tenantId: string;
  sku: string;
  /** What new stock sells for at the branch unless another price is typed. */
  startingPrice?: string | null;
  source: CatalogSource;
  barcode: string | null;
  name: string;
  brandName: string | null;
  genericName: string | null;
  manufacturer: string | null;
  dosageForm: string | null;
  strength: string | null;
  unit: string | null;
  packSize: string | null;
  packType: string | null;
  /** Units in one purchasing pack; 1 when the pharmacy buys singles. */
  unitsPerPack: number;
  packLabel: string | null;
  storage: string | null;
  shelfLife: string | null;
  taxCategory: string | null;
  imageUrl: string | null;
  registrationNo: string | null;
  registrationDate: string | null;
  schedule: string | null;
  regType: string | null;
  dossierNo: string | null;
  countryOfOrigin: string | null;
  localAgent: string | null;
  isControlled: boolean;
  requiresPrescription: boolean;
  reorderLevel: number;
  isActive: boolean;
  rangeStatus: ProductRangeStatus;
  /** When the product joined the pharmacy's range. Null while REFERENCE. */
  rangedAt: string | null;
  /** NMRA registration currency — import-owned, only set for source = NMRA. */
  nmraRegistrationValid?: boolean | null;
  /** The NMRA reference-catalog product this one has been linked to, if any. */
  nmraReferenceId?: string | null;
  createdAt: string;
  updatedAt: string;
  categories?: ProductCategory[];
  tags?: ProductTag[];
  aliases?: ProductAlias[];
  qtyOnHand?: number | null;
  stockStatus?: StockStatus | null;
  reorderGap?: number | null;
  /** Count of products sharing this display name (multi-registration groups). */
  sameNameCount?: number;
  /**
   * Why this row matched the search term, when one was given. Carried over from Search
   * Catalog, whose search this list absorbed — "matched an alias" and "matched the
   * registration number" are different enough answers that hiding the difference makes the
   * results look arbitrary.
   */
  matchType?: "exact" | "generic" | "alias" | "partial";
  matchField?: string;
  /** Tablets or capsules in one sold unit: 10 in a strip of 10. Shown to people only. */
  unitHolds?: number | null;
  /** The price for every branch. */
  sellingPrice?: string | null;
  /** The NMRA maximum for later deliveries. */
  maxRetailPrice?: string | null;
  barcodes?: ProductBarcode[];
  /** List rows: what this branch charges, and every price its shelf still sells at. */
  price?: string | null;
  stockPrices?: string[];
};

/** Quick views above the list; the API counts and filters them (`GET /products?view=`). */
export type ProductView = "medicine" | "other" | "low" | "no_barcode" | "no_price";

export type ProductSummary = {
  total: number;
  reference: number;
  medicines: number;
  otherItems: number;
  lowOrOut: number;
  noBarcode: number;
  noPrice: number;
  /** Codes counters scanned that no product has. */
  unknownBarcodes: number;
};

/** Quick edit's own views, beside All and No price. */
export type QuickEditView = "no_price" | "over_max" | "low_margin";

export type QuickEditRow = Product & {
  lastCost: string | null;
  marginPercent: number | null;
  /** This branch charges its own price, which a change in the grid leaves alone. */
  hasBranchPrice: boolean;
};

export type QuickEditCounts = { total: number; noPrice: number; overMaximum: number; lowMargin: number | null };

export type QuickEditChange = {
  productId: string;
  sellingPrice?: number;
  priceWas?: number | null;
  reorderLevel?: number;
  barcode?: string;
};

export type QuickEditResult =
  | { productId: string; ok: true }
  | { productId: string; ok: false; code: string | null; message: string };

export type PriceSheet = {
  items: Array<{ id: string; name: string; price: string; maximum: string | null }>;
  total: number;
  max: number;
};

/** A product waiting for a barcode on Scan barcodes. */
export type QueueProduct = Pick<
  Product,
  "id" | "name" | "unit" | "unitsPerPack" | "packLabel" | "genericName" | "manufacturer" | "brandName"
> & { price: string | null; qtyOnHand: number };

export type LabelProduct = {
  id: string;
  name: string;
  unit: string | null;
  about: string | null;
  price: string | null;
  barcode: string | null;
  /** The code was made here, for a pack that carries none. */
  ownCode: boolean;
  qtyOnHand: number | null;
  expiryDate: string | null;
};

export type UnknownBarcode = {
  id: string;
  code: string;
  scans: number;
  firstScannedAt: string;
  lastScannedAt: string;
  branchName: string | null;
  scannedBy: string | null;
  register: { id: string; name: string } | null;
};

export type PriceSetBy = { at: string; by: string | null; source: string } | null;

export type ProductBranchPrice = {
  branchId: string;
  branchName: string;
  /** False where this person may not change the branch's own price. */
  canPrice?: boolean;
  ownPrice: string | null;
  price: string | null;
  marginPercent: number | null;
  set: PriceSetBy;
  unitsHeld: number;
  stockPrices: string[];
};

export type ProductPrices = {
  productId: string;
  unit: string | null;
  sellingPrice: string | null;
  maxRetailPrice: string | null;
  marginPercent: number | null;
  lastCost: string | null;
  set: PriceSetBy;
  branches: ProductBranchPrice[];
};

export type PriceChange = {
  id: string;
  kind: "selling" | "branch" | "maximum";
  branchId: string | null;
  branchName: string | null;
  oldPrice: string | null;
  newPrice: string | null;
  appliedToStock: boolean;
  batchesChanged: number;
  source: string;
  changedBy: string | null;
  createdAt: string;
};

export type ProductInsights = {
  sold30Days: { units: number; amount: string | null } | null;
  usualSupplier: { id: string; name: string } | null;
  branches: Array<{
    branchId: string;
    branchName: string;
    qty: number;
    batchCount: number;
    nextExpiry: { batchNo: string; expiryDate: string } | null;
    daysLeft: number | null;
    onOrder: number | null;
  }>;
};

export type BarcodeLookup = {
  code: string;
  match: {
    code: string;
    quantity: number;
    label: string | null;
    isPrimary: boolean;
    product: {
      id: string;
      name: string;
      strength: string | null;
      brandName: string | null;
      rangeStatus: ProductRangeStatus;
      isActive: boolean;
    };
  } | null;
};

export type ProductList = {
  items: Product[];
  total: number;
  skip: number;
  take: number;
};

export type ProductBatch = {
  id: string;
  batchNo: string;
  expiryDate: string;
  costPrice: string | null;
  sellingPrice: string;
  receivedAt: string;
  qtyOnHand: number;
  daysToExpiry: number;
  nearExpiry: boolean;
  expired: boolean;
  fefoPriority: number;
};

export type ProductBranchStockRow = {
  branchId: string;
  branchName: string;
  qtyOnHand: number;
  availableQty: number;
  reservedQty: number;
  reorderLevel: number;
  stockStatus: StockStatus;
  lastMovementAt: string | null;
  lastMovementType: string | null;
  isCurrentBranch: boolean;
};

export type ProductStockMovement = {
  id: string;
  occurredAt: string;
  movementType: string;
  referenceType: string;
  referenceId: string;
  reason?: string | null;
  batchNo: string | null;
  qtyDelta: number;
  balanceBefore: number;
  balanceAfter: number;
  actorName: string | null;
};

export type ProductBranchSummary = {
  branchId: string;
  branchName: string;
  lastMovementAt: string | null;
  nextExpiryBatchNo: string | null;
  nextExpiryDate: string | null;
  nextExpiryDays: number | null;
  nearExpiryBatchCount: number;
  primarySellingPrice: string | null;
  primaryCostPrice: string | null;
  marginPercent: number | null;
  avgMonthlyUsage?: number | null;
};

export type ProductPricing = {
  minSellingPrice: string | null;
  maxSellingPrice: string | null;
  minCostPrice: string | null;
  maxCostPrice: string | null;
  batchCount: number;
};

export type ProductDetailTab = "overview" | "stock" | "pricing" | "history";

export type AuditHistoryItem = {
  id: string;
  eventName: string;
  createdAt: string;
  payload: unknown;
  actor: { id: string; fullName: string; email: string } | null;
};

export type ProductDetail = {
  product: Product;
  qtyOnHand: number | null;
  stockStatus: StockStatus | null;
  reorderGap: number | null;
  branchName: string | null;
  batches: ProductBatch[];
  branchStock: ProductBranchStockRow[];
  movements: ProductStockMovement[];
  branchSummary: ProductBranchSummary | null;
  pricing: ProductPricing;
  history: AuditHistoryItem[];
  insights?: ProductInsights;
};

export type FacetEntry = { value: string; count: number; label?: string };

export type CommercialCategoryNode = {
  id: string;
  label: string;
  canonicalKey: string | null;
  count: number;
  children?: CommercialCategoryNode[];
};

export type SummaryFacets = {
  brands: FacetEntry[];
  dosageForms: FacetEntry[];
  schedules?: FacetEntry[];
  formGroups?: FacetEntry[];
  registrationTypes?: FacetEntry[];
  categories?: FacetEntry[];
  commercialDepartments?: CommercialCategoryNode[];
  tags?: FacetEntry[];
  controlled: { value: boolean; count: number }[];
  status?: FacetEntry[];
  /** Drives the "My products" / "Reference catalog" tab counts. */
  rangeStatus?: FacetEntry[];
  requiresPrescription?: { value: boolean; count: number }[];
  branchStockSummary: {
    inStockProductCount: number;
    lowStockProductCount: number;
    outOfStockProductCount?: number;
  } | null;
};

export type ProductForm = {
  sku: string;
  barcode: string;
  name: string;
  genericName: string;
  brandName: string;
  manufacturer: string;
  dosageForm: string;
  strength: string;
  unit: string;
  packSize: string;
  packType: string;
  unitsPerPack: string;
  packLabel: string;
  storage: string;
  shelfLife: string;
  taxCategory: string;
  registrationNo: string;
  registrationDate: string;
  schedule: string;
  regType: string;
  dossierNo: string;
  countryOfOrigin: string;
  localAgent: string;
  imageUrl: string | null;
  reorderLevel: number;
  isControlled: boolean;
  requiresPrescription: boolean;
  isActive: boolean;
  categoryIds: string[];
  tagIds: string[];
};

export type ColumnKey =
  | "sku"
  | "name"
  | "barcode"
  | "sellingPrice"
  | "brandName"
  | "dosageForm"
  | "manufacturer"
  | "registrationNo"
  | "schedule"
  | "stock"
  | "actions";

export type StatFilter =
  | "all"
  | "active"
  | "inactive"
  | "controlled"
  | "lowStock"
  | "rx";

/** Products page tab: the shop's own range, or the imported reference catalog. */
export type ProductScope = "mine" | "reference";

export type BulkProductAction =
  | "range"
  | "unrange"
  | "activate"
  | "deactivate"
  | "set_category"
  | "clear_category"
  | "add_tags"
  | "remove_tags";

export type BulkProductResult = {
  matched: number;
  updated: number;
  action: BulkProductAction;
};

/** Mirrors `BulkProductPreview` in apps/api/src/products/products.service.ts. */
export type BulkProductPreview = {
  action: BulkProductAction;
  matched: number;
  willChange: number;
  alreadyOnTarget: number;
  replacingExisting: number;
  replacingManual: number;
  categoryName: string | null;
  tagNames: string[];
};
