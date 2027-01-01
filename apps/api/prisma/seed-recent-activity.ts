/**
 * Tops the demo up with recent activity — the last N days through today, in every Operations
 * section — so the screens read like a pharmacy that traded this week, not on the day it was
 * seeded.
 *
 * Unlike the bulk seeds, everything here goes through the real services (checkout, receiving,
 * the supplier ledger, transfers, stocktakes, returns, adjustments) with the clock set to the
 * moment each event happens. Stock moves through `StockService`, documents get their real
 * numbers, held deliveries and write-offs carry the payloads their Accept buttons expect, and
 * every timestamp — including the database's own defaults — lands on the day it describes.
 *
 * Events form chains (order → delivery two days later → invoice → payment), and any step that
 * falls after now is simply not run, so the newest documents are naturally still in progress.
 *
 * Safe to run again: each document has a deterministic key (idempotency key, supplier reference,
 * title or note) and is skipped when it already exists. Sales are topped up to a daily target, so
 * days the main seed already filled get nothing extra. Run it once a day (or later the same day
 * to top up today's trading); a backdated document is only consistent when nothing after its
 * date existed yet, which is why each run plays a branch's events strictly in time order.
 * An order, transfer, count or return an earlier run left part-way (it was cut off, or the next
 * step wasn't due yet) is carried on from where it stands while its day is still in range.
 *
 * The database may be an ocean away, where a sale is around fifty round trips. Branches therefore
 * trade side by side: each has its own lane, played in time order, and everything that isn't a
 * sale shares one more lane, so tenant-wide document numbers still follow the clock too.
 *
 * The first run on the demo pharmacy also turns Customer loyalty on and gives it members in every
 * tier, with months of points behind them (see "Loyalty members"); from then on they earn on the
 * sales above like anyone else.
 *
 * Exits with an error when any step failed, after playing the rest and listing what went wrong.
 *
 * A branch live on PharmaCeylon POS (W8 #70) is left alone at the till: the web refuses checkout,
 * refunds and parked carts there, so those are counter work, as are its deliveries, counts and
 * sending or receiving transfers. Its sales, shifts, offline sales and discrepancy case come from
 * `npm run seed:counters`, which should run after this script.
 *
 * Usage (from apps/api, API not required):
 *   npm run seed:recent                 # last 10 days
 *   npm run seed:recent -- --days=14
 *   npm run seed:recent -- --today-until=20:00   # play today's till through 8 pm (e.g. just after midnight)
 */
import "dotenv/config";
import "reflect-metadata";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { ConfigService } from "@nestjs/config";
import {
  GoodsReturnStatus,
  GoodsReturnType,
  LoyaltyMemberStatus,
  LoyaltyTierChangeReason,
  PaymentMethod,
  PoStatus,
  Prisma,
  SaleStatus,
  StocktakeStatus,
  TransferStatus,
} from "@prisma/client";
import { LOYALTY_CONSENT_TEXT } from "@pharmaceylon/shared";
import { PrismaService } from "../src/prisma/prisma.service";
import { AuditService } from "../src/audit/audit.service";
import { StockService } from "../src/inventory/stock/stock.service";
import { StockReadService } from "../src/inventory/stock/stock-read.service";
import { InventoryService } from "../src/inventory/inventory.service";
import { AdjustmentService } from "../src/inventory/adjustment.service";
import type { StockAdjustmentDto } from "../src/inventory/dto/stock-adjustment.dto";
import { TaxService } from "../src/pricing/tax.service";
import { PermissionsService } from "../src/security/permissions.service";
import { AccessService, type ActorAccess } from "../src/security/access.service";
import { ManagementApprovalsService } from "../src/security/management-approvals.service";
import { DailyWorkService } from "../src/dashboard/daily-work.service";
import { NotificationsService } from "../src/notifications/notifications.service";
import { PinAlerts } from "../src/terminals/pin-alerts.service";
import { PharmacistRegistrationService } from "../src/clinical/pharmacist-registration.service";
import { PharmacistApprovalService } from "../src/sales/pharmacist-approval.service";
import { SalesService } from "../src/sales/sales.service";
import type { SetupReadinessService } from "../src/setup/setup-readiness.service";
import { PurchasingService } from "../src/purchasing/purchasing.service";
import { HeldDeliveryService } from "../src/purchasing/held-delivery.service";
import { SupplierLedgerService } from "../src/purchasing/ledger/supplier-ledger.service";
import { TransfersService } from "../src/transfers/transfers.service";
import { StocktakesService } from "../src/stocktakes/stocktakes.service";
import { ReturnsService } from "../src/returns/returns.service";
import { LoyaltyService } from "../src/loyalty/loyalty.service";
import { LoyaltyEarningService } from "../src/loyalty/loyalty-earning.service";
import { LoyaltyJobsService } from "../src/loyalty/loyalty-jobs.service";
import { LoyaltyMembersService } from "../src/loyalty/loyalty-members.service";
import type { RequestUser } from "../src/security/interfaces/authenticated-request.interface";

// ── Clock ───────────────────────────────────────────────────────────────────

// The dashboard preset is for the seeded Sri Lankan demo only. Play a
// deterministic sample up to the actual clock, including before opening.
const dashboard = process.argv.includes("--dashboard");
if (dashboard) process.env.TZ = "Asia/Colombo";
const RealDate = Date;

/**
 * The event each async call chain is playing, and its clock. Events of different branches overlap,
 * so the time travels with the work instead of being swapped globally around one event at a time.
 */
const playing = new AsyncLocalStorage<{ t: number; lanes: readonly string[] }>();

/** Inside an event, `new Date()` and `Date.now()` read its clock (advancing a few ms per call). */
class ClockDate extends RealDate {
  constructor(...args: unknown[]) {
    const clock = args.length === 0 ? playing.getStore() : undefined;
    if (clock) {
      super(clock.t);
      clock.t += 5;
    } else {
      super(...(args as []));
    }
  }
  static now() {
    return playing.getStore()?.t ?? RealDate.now();
  }
  static [Symbol.hasInstance](value: unknown) {
    return value instanceof RealDate;
  }
}
(globalThis as { Date: DateConstructor }).Date = ClockDate as unknown as DateConstructor;

/** Local calendar day `offset` days from today, at hh:mm. */
function dayAt(offset: number, hour: number, minute = 0): Date {
  const d = new RealDate();
  d.setDate(d.getDate() + offset);
  d.setHours(hour, minute, 0, 0);
  return d;
}

/**
 * When something left in progress "today" should have happened. Before the pharmacy opens the
 * planned hour hasn't come yet, so it is placed at yesterday's close instead — it still reads as
 * the current, waiting item.
 */
function pendingAt(hour: number, minute = 0): Date {
  const planned = dayAt(0, hour, minute);
  return planned <= new RealDate() ? planned : dayAt(-1, 18, minute);
}

function ymd(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function tag(d: Date): string {
  return ymd(d).slice(2).replace(/-/g, "");
}

/**
 * Counts calendar days, so what a date gets never depends on which day, or with how many `--days`,
 * the script runs.
 */
function dayNumber(offset: number): number {
  const d = dayAt(offset, 0);
  return Math.round(RealDate.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000);
}

/** Deterministic per seed string, so a rerun plans the same events. */
function rngFor(seed: string) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, list: readonly T[]): T {
  return list[Math.floor(rng() * list.length)]!;
}

// ── Setup ───────────────────────────────────────────────────────────────────

const config = new ConfigService();
const prisma = new PrismaService(config);
const audit = new AuditService(prisma);
const stock = new StockService();
const stockRead = new StockReadService(prisma);
const permissions = new PermissionsService(prisma, config);
const access = new AccessService(prisma, permissions);
const approvals = new ManagementApprovalsService(access, audit);
const notifications = new NotificationsService(prisma, permissions, new DailyWorkService(prisma, access), stockRead);
// Controlled checkouts check the dispenser's SLMC registration, and so do co-signer lists.
const registrations = new PharmacistRegistrationService(prisma, access, audit);
const loyalty = new LoyaltyService(prisma);
const earning = new LoyaltyEarningService(loyalty);
const members = new LoyaltyMembersService(prisma, loyalty, earning, audit);
const loyaltyJobs = new LoyaltyJobsService(prisma, loyalty, earning);
const salesWith = (loyaltyEarning?: LoyaltyEarningService) =>
  new SalesService(
    prisma,
    audit,
    new TaxService(config),
    new PharmacistApprovalService(prisma, audit, permissions, registrations, new PinAlerts(prisma, notifications)),
    // The demo tenant is set up; the readiness gate is for brand-new pharmacies.
    { assertCanSell: async () => undefined } as Partial<SetupReadinessService> as SetupReadinessService,
    stock,
    undefined,
    undefined,
    registrations,
    undefined,
    undefined,
    loyaltyEarning,
  );
const sales = salesWith();
/** For sales with a customer on them. Looking for a member on the rest is round trips for nothing. */
const customerSales = salesWith(earning);
const purchasing = new PurchasingService(prisma, audit, stock, stockRead);
const heldDeliveries = new HeldDeliveryService(prisma, purchasing, notifications, audit, access, approvals);
const ledger = new SupplierLedgerService(prisma, audit);
const transfers = new TransfersService(prisma, audit, stock, access, approvals);
const stocktakes = new StocktakesService(prisma, audit, stock, access, approvals);
const returns = new ReturnsService(prisma, audit, stock, access, approvals);
const inventory = new InventoryService(prisma, audit, stock, stockRead);
const adjustments = new AdjustmentService(prisma, inventory, notifications, audit, access, approvals);

type Actor = { id: string; user: RequestUser };
type Branch = { id: string; code: string; name: string };

let tenantId = "";
const actors = new Map<string, Actor>();
let branches: Branch[] = [];

async function actor(email: string): Promise<Actor> {
  const hit = actors.get(email);
  if (hit) return hit;
  const row = await prisma.appUser.findFirstOrThrow({
    where: { tenantId, email },
    include: { userBranchRoles: true },
  });
  const found: Actor = {
    id: row.id,
    user: {
      userId: row.id,
      tenantId,
      email: row.email,
      fullName: row.fullName,
      // Live-authority paths (direct adjustments) compare this with the account row.
      tokenVersion: row.tokenVersion,
      authMethod: "bearer",
      branchRoles: row.userBranchRoles.map((r) => ({ branchId: r.branchId, role: r.role, roleId: r.roleId })),
    },
  };
  actors.set(email, found);
  return found;
}

const accessFor = (who: Actor, branchId: string): Promise<ActorAccess> => access.resolve(who.user, branchId);

/**
 * Who decides a document `requester` raised: themselves where their role may approve its own
 * requests (the services then approve it on creation), otherwise the owner.
 */
async function approverFor(requester: Actor, branchId: string): Promise<Actor> {
  return (await accessFor(requester, branchId)).canSelfApprove ? requester : actor("owner@pharmaceylon.demo");
}

/** An approver's decision on exactly the version a service just showed them. */
function approvalOf(review: { expectedVersion: number; expectedDigest: string } | null | undefined, what: string) {
  if (!review) throw new Error(`${what} has nothing to approve`);
  return { approvalId: randomUUID(), ...review };
}

function branch(code: string): Branch {
  const b = branches.find((x) => x.code === code);
  if (!b) throw new Error(`No branch ${code}`);
  return b;
}

const managerOf: Record<string, string> = {
  MAIN: "manager@pharmaceylon.demo",
  BRANCH2: "manager@pharmaceylon.demo",
  NEGOMBO: "manager2@pharmaceylon.demo",
  GALLE: "manager2@pharmaceylon.demo",
};
const cashiersOf: Record<string, string[]> = {
  MAIN: ["cashier@pharmaceylon.demo", "cashier2@pharmaceylon.demo", "cashier3@pharmaceylon.demo"],
  BRANCH2: ["cashier4@pharmaceylon.demo", "cashier5@pharmaceylon.demo"],
  NEGOMBO: ["cashier@pharmaceylon.demo"],
  GALLE: ["cashier@pharmaceylon.demo"],
};
/** Sales a branch rings up on a weekday; weekends run at 80%. */
const dailySales: Record<string, number> = { MAIN: 34, BRANCH2: 20, NEGOMBO: 14, GALLE: 12 };

// ── Stock the script can use ────────────────────────────────────────────────

type Lot = {
  batchId: string;
  productId: string;
  name: string;
  available: number;
  sellingPrice: Prisma.Decimal;
  costPrice: Prisma.Decimal;
  expiry: Date;
};

/** Sellable, in-date, over-the-counter lots at a branch, freshest data from batch_stock. */
async function lotsAt(branchId: string, onDay: Date, minDays = 45): Promise<Lot[]> {
  const horizon = new RealDate(onDay.getTime() + minDays * 86_400_000);
  const rows = await prisma.batchStock.findMany({
    where: {
      tenantId,
      branchId,
      onHandQty: { gt: 0 },
      batch: {
        expiryDate: { gt: horizon },
        needsExpiryReview: false,
        saleBlocks: { none: { releasedAt: null } },
        product: { rangeStatus: "RANGED", isActive: true, isControlled: false, requiresPrescription: false },
      },
    },
    select: {
      batchId: true,
      productId: true,
      onHandQty: true,
      quarantinedQty: true,
      reservedQty: true,
      batch: {
        select: { sellingPrice: true, costPrice: true, expiryDate: true, product: { select: { name: true } } },
      },
    },
    take: 600,
  });
  return rows
    .map((r) => ({
      batchId: r.batchId,
      productId: r.productId,
      name: r.batch.product.name,
      available: r.onHandQty - r.quarantinedQty - r.reservedQty,
      sellingPrice: r.batch.sellingPrice,
      costPrice: r.batch.costPrice,
      expiry: r.batch.expiryDate,
    }))
    .filter((l) => l.available > 0 && Number(l.sellingPrice) > 0);
}

/**
 * What each branch can sell, kept between its sales so the till doesn't re-read hundreds of lots
 * per sale. Sales take their own units off it; any other event at the branch drops it. It only
 * suggests what to ring up: checkout still locks and checks the real stock.
 */
const shelves = new Map<string, Lot[]>();

async function shelfAt(branchId: string, when: Date): Promise<Lot[]> {
  let lots = shelves.get(branchId);
  if (!lots) shelves.set(branchId, (lots = await lotsAt(branchId, when)));
  const horizon = new RealDate(when.getTime() + 45 * 86_400_000);
  return lots.filter((l) => l.available > 0 && l.expiry > horizon);
}

// ── Events ──────────────────────────────────────────────────────────────────

/** The lane every event but a sale is in, besides its branches' own. */
const OFFICE = "office";

type Event = { at: Date; label: string; lanes: readonly string[]; run: () => Promise<unknown> };
const events: Event[] = [];
const stats = new Map<string, { ok: number; skipped: number }>();

function count(section: string, outcome: "ok" | "skipped") {
  const s = stats.get(section) ?? { ok: 0, skipped: 0 };
  s[outcome] += 1;
  stats.set(section, s);
}

function schedule(when: Date, label: string, lanes: readonly string[], run: () => Promise<unknown>) {
  const from = playing.getStore();
  // A follow-up on a lane its event doesn't hold could land behind what that lane already played.
  if (from && !lanes.every((lane) => from.lanes.includes(lane))) {
    throw new Error(`${label} was scheduled by an event that doesn't hold its lanes`);
  }
  events.push({ at: when, label, lanes, run });
}

const officeLanes = (...at: Branch[]) => [OFFICE, ...at.map((b) => b.id)];

const now = new RealDate();

/** Branches live on PharmaCeylon POS (and not in a fallback): sales there are rung up at counters. */
let liveBranchIds = new Set<string>();

/**
 * How far today's till activity (sales) is played. Normally now; with
 * --today-until=HH:MM a demo seeded early in the day still has a day's trading. Only the till
 * moves — orders, deliveries, transfers and the rest still stop at the real time.
 */
const tillNow = (() => {
  const arg = process.argv.find((a) => a.startsWith("--today-until="))?.split("=")[1];
  const m = arg?.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return now;
  const until = dayAt(0, Math.min(23, Number(m[1])), Math.min(59, Number(m[2])));
  return until > now ? until : now;
})();

// ── Sales ───────────────────────────────────────────────────────────────────

async function planSales(offset: number, customers: ReadonlyArray<{ id: string }>) {
  const day = dayAt(offset, 0);
  const weekend = day.getDay() === 0 || day.getDay() === 6;
  for (const b of branches) {
    if (liveBranchIds.has(b.id)) {
      count("Sales (live branch, at the counter)", "skipped");
      continue;
    }
    const rng = rngFor(`sales-${ymd(day)}-${b.code}`);
    let target = Math.round((dailySales[b.code] ?? 10) * (weekend ? 0.8 : 1) * (0.9 + rng() * 0.2));
    // Today only trades up to now (or --today-until): that share of the day's sales, rung up by then.
    let openMinutes = 13 * 60;
    if (offset === 0) {
      openMinutes = Math.max(0, Math.min(openMinutes, tillNow.getHours() * 60 + tillNow.getMinutes() - 8 * 60));
      target = Math.round(target * (openMinutes / (13 * 60)));
    }
    if (dashboard && offset === 0) {
      const samples: Record<string, number> = { MAIN: 12, BRANCH2: 32, NEGOMBO: 16, GALLE: 21 };
      target = samples[b.code] ?? 12;
    }
    // Before opening, seed the same elapsed interval yesterday as well.
    // A full-day count would otherwise leave yesterday's comparison empty.
    const earlyComparison = dashboard && offset === -1 && now.getHours() < 9;
    const cutoff = earlyComparison
      ? new RealDate(now.getTime() - 86_400_000)
      : offset === 0 && dashboard ? now : dayAt(offset + 1, 0);
    if (earlyComparison) target = Math.ceil((dailySales[b.code] ?? 12) / 2);
    const existing = await prisma.sale.count({
      where: { tenantId, branchId: b.id, soldAt: { gte: day, lt: cutoff } },
    });
    const toAdd = Math.max(0, target - existing);
    if (toAdd === 0) continue;
    const times = dashboard && (offset === 0 || earlyComparison)
      ? Array.from({ length: toAdd }, (_, i) => {
          const start = Math.min(dayAt(offset, 8).getTime(), day.getTime() + (cutoff.getTime() - day.getTime()) / 2);
          return new RealDate(start + (cutoff.getTime() - start) * (i + 1) / (toAdd + 1));
        })
      : Array.from({ length: toAdd }, () => 8 * 60 + Math.floor(rng() * openMinutes))
      .sort((a, z) => a - z)
      .map((m) => dayAt(offset, Math.floor(m / 60), m % 60))
      .filter((t) => t < tillNow);
    times.forEach((when, i) => {
      const key = `demo-sale-${earlyComparison ? "early-" : ""}${ymd(day)}-${b.code}-${existing}-${i}`;
      schedule(when, `sale ${b.code}`, [b.id], async () => {
        const seller = await actor(pick(rng, cashiersOf[b.code] ?? cashiersOf.MAIN!));
        const customerId = customers.length && rng() < 0.2 ? pick(rng, customers).id : undefined;
        const ring = async () => {
          const shelf = await shelfAt(b.id, when);
          // Known customers pick up small things: at full baskets, weeks of demo sales would carry
          // every member to the top tier.
          const small = customerId ? shelf.filter((lot) => Number(lot.sellingPrice) <= 600) : [];
          const lots = small.length > 0 ? small : shelf;
          if (lots.length === 0) return false;
          const basket = new Map<string, BasketLine>();
          const lineCount = 1 + Math.floor(rng() * 3);
          for (let l = 0; l < lineCount; l++) {
            const lot = pick(rng, lots);
            if (!basket.has(lot.productId)) basket.set(lot.productId, { lot, qty: Math.min(lot.available, 1 + Math.floor(rng() * 3)) });
          }
          await ringUp(b, seller, [...basket.values()], key, rng, customerId);
          return true;
        };
        // Someone using the demo meanwhile may have sold what the kept shelf still shows: look again
        // once. Same seller, same key, so a sale that did go through is replayed, not rung up twice.
        const added = await ring().catch(() => {
          shelves.delete(b.id);
          return ring();
        });
        count("Sales", added ? "ok" : "skipped");
      });
    });
  }
}

type BasketLine = { lot: Lot; qty: number };

/** Check a basket out, and take it off the kept shelf its lots came from. */
async function ringUp(b: Branch, seller: Actor, lines: BasketLine[], key: string, rng: () => number, customerId?: string) {
  const total = lines.reduce((sum, { lot, qty }) => sum + Number(lot.sellingPrice.toFixed(2)) * qty, 0);
  await (customerId ? customerSales : sales).checkout(
    tenantId,
    b.id,
    seller.id,
    seller.user.branchRoles,
    {
      items: lines.map(({ lot, qty }) => ({
        productId: lot.productId,
        batchId: lot.batchId,
        qty,
        unitPrice: lot.sellingPrice.toFixed(2),
        taxAmount: "0",
      })),
      payments: paymentsFor(total, rng),
      ...(customerId ? { customerId } : {}),
    },
    key,
  );
  for (const { lot, qty } of lines) lot.available -= qty;
}

function paymentsFor(total: number, rng: () => number): Array<{ method: PaymentMethod; amount: string; reference?: string }> {
  const roll = rng();
  if (roll < 0.45) {
    // Cash, often handed over as a round note with change given.
    const tendered = rng() < 0.6 ? Math.ceil(total / 100) * 100 : total;
    return [{ method: PaymentMethod.cash, amount: tendered.toFixed(2) }];
  }
  if (roll < 0.8) {
    return [{ method: PaymentMethod.card, amount: total.toFixed(2), reference: `AUTH${Math.floor(rng() * 1e6)}` }];
  }
  if (roll < 0.9) {
    return [{ method: PaymentMethod.mobile_wallet, amount: total.toFixed(2), reference: `WAL${Math.floor(rng() * 1e6)}` }];
  }
  const cash = Math.min(total, Math.round(total * 0.4));
  return [
    { method: PaymentMethod.cash, amount: cash.toFixed(2) },
    { method: PaymentMethod.card, amount: (total - cash).toFixed(2), reference: `AUTH${Math.floor(rng() * 1e6)}` },
  ];
}

// ── Loyalty members ─────────────────────────────────────────────────────────

/** Members' history stops here: nearer days are the ordinary sales' to fill. */
const HISTORY_ENDS = -31;

type DemoMember = {
  /** Demo customers are seeded with fixed mobiles; anyone not listed stays a non-member to try joining with. */
  phone: string;
  /** Days ago they joined. */
  joined: number;
  /** What their last 12 months should count for at least, and over how many visits it is made up. */
  spend: number;
  visits: number;
  /** Points a manager added for goodwill, `daysAgo`. */
  goodwill?: { points: number; reason: string; daysAgo: number };
  /** The owner's hand-set tier, by rank. */
  handSet?: { rank: number; reason: string; daysAgo: number };
  left?: { reason: string; daysAgo: number };
};

// Spend is in rupees against the starting tiers: Silver 25,000, Gold 75,000, Platinum 200,000.
const DEMO_MEMBERS: readonly DemoMember[] = [
  { phone: "0771234515", joined: 170, spend: 215_000, visits: 12 },
  { phone: "0771234507", joined: 150, spend: 95_000, visits: 7 },
  { phone: "0771234501", joined: 125, spend: 85_000, visits: 7 },
  { phone: "0771234516", joined: 140, spend: 45_000, visits: 5 },
  { phone: "0771234512", joined: 95, spend: 38_000, visits: 4 },
  {
    phone: "0771234513",
    joined: 110,
    spend: 32_000,
    visits: 4,
    goodwill: { points: 150, reason: "Goodwill: waited two days for an item we had run out of", daysAgo: 50 },
  },
  {
    phone: "0771234508",
    joined: 80,
    spend: 34_000,
    visits: 3,
    handSet: { rank: 2, reason: "Cares for three patients we supply", daysAgo: 45 },
  },
  { phone: "0771234505", joined: 130, spend: 0, visits: 3 },
  { phone: "0771234522", joined: 75, spend: 0, visits: 2 },
  { phone: "0771234518", joined: 55, spend: 0, visits: 2 },
  { phone: "0771234502", joined: 120, spend: 0, visits: 3, left: { reason: "Moving to another town", daysAgo: 40 } },
];

/**
 * Plan the demo members' history: they join with the sales they already had, shop now and then,
 * and every sale since they joined earns at the tier held that day, through the same services the
 * counter uses. So the points, the ledger and the tier history agree with their purchases.
 *
 * Each step is made once. A run that was cut off is carried on; what a person did to a member
 * since (left, rejoined, cleared a hand-set tier) is left as they set it.
 */
async function planLoyalty() {
  const owner = await actor("owner@pharmaceylon.demo");
  const customers = await prisma.customer.findMany({
    where: { tenantId, isActive: true, phone: { in: DEMO_MEMBERS.map((m) => m.phone) } },
    select: { id: true, phone: true, loyalty: { select: { id: true, status: true, enrolledAt: true } } },
  });
  const settings = await members.getSettings(tenantId);
  if (!settings.enabled) {
    // Off with members in it is someone's choice; off without any is how every pharmacy starts.
    if (await prisma.customerLoyalty.count({ where: { tenantId } })) return count("Loyalty members (rewards are off)", "skipped");
    await members.saveSettings(owner.user, {
      ...settings,
      enabled: true,
      spendUnit: Number(settings.spendUnit),
      pointValue: Number(settings.pointValue),
      tiers: settings.tiers.map((tier) => ({
        ...tier,
        qualifyingSpend: Number(tier.qualifyingSpend),
        earnMultiplier: Number(tier.earnMultiplier),
        memberDiscountPercent: Number(tier.memberDiscountPercent),
      })),
    });
  }
  const customerIds = customers.map((c) => c.id);
  const [tiers, bought, shopped, tierMoves, adjusted, unearned] = await Promise.all([
    prisma.loyaltyTier.findMany({ where: { tenantId }, select: { id: true, rank: true } }),
    // What counts toward tiers: everything but prescription-only and controlled items.
    prisma.saleItem.findMany({
      where: {
        tenantId,
        sale: { customerId: { in: customerIds }, status: SaleStatus.posted },
        product: { isControlled: false, requiresPrescription: false },
      },
      select: { lineTotal: true, taxAmount: true, sale: { select: { customerId: true } } },
    }),
    prisma.idempotencyRecord.findMany({
      where: { tenantId, idempotencyKey: { startsWith: "demo-member-" } },
      select: { idempotencyKey: true },
    }),
    prisma.customerTierChange.findMany({
      where: {
        tenantId,
        member: { customerId: { in: customerIds } },
        reason: { in: [LoyaltyTierChangeReason.override, LoyaltyTierChangeReason.left] },
      },
      select: { memberId: true, reason: true },
    }),
    prisma.loyaltyLedgerEntry.findMany({
      where: { tenantId, member: { customerId: { in: customerIds } }, dedupeKey: { startsWith: "adjust:" } },
      select: { memberId: true },
    }),
    // Sales that haven't counted for anyone yet. One with a return is left out: its points would
    // have to be earned and taken back again to show nothing.
    prisma.sale.findMany({
      where: {
        tenantId,
        customerId: { in: customerIds },
        status: SaleStatus.posted,
        loyaltySale: { is: null },
        goodsReturns: { none: { type: GoodsReturnType.customer } },
      },
      select: { id: true, customerId: true, soldAt: true, soldBy: true },
    }),
  ]);
  const shoppedKeys = new Set(shopped.map((row) => row.idempotencyKey));
  const counters = branches.filter((b) => !liveBranchIds.has(b.id));

  DEMO_MEMBERS.forEach((plan, index) => {
    const customer = customers.find((c) => c.phone === plan.phone);
    if (!customer) return;
    const member = customer.loyalty;
    const rng = rngFor(`member-${plan.phone}`);
    const joinedAt = member?.enrolledAt ?? dayAt(-plan.joined, 9 + Math.floor(rng() * 8), Math.floor(rng() * 60));
    const historyEnd = dayAt(HISTORY_ENDS, 20);
    // Someone signed up by hand lately, or who has left, has no history of ours to fill in.
    const settled = member && (joinedAt > historyEnd || member.status === LoyaltyMemberStatus.left);
    if (member) count("Loyalty members", "skipped");
    if (settled) return;

    const lane = `member-${plan.phone}`;
    const home = counters[index % counters.length];
    const leftAt = plan.left && dayAt(-plan.left.daysAgo, 12, 20);
    if (!member) {
      schedule(joinedAt, `loyalty join ${plan.phone}`, [lane], async () => {
        const host = await actor(managerOf[home?.code ?? "MAIN"]!);
        await members.enrol(host.user, customer.id, { consentText: LOYALTY_CONSENT_TEXT, branchId: home?.id });
        count("Loyalty members", "ok");
      });
    }

    // Shopping since they joined, making up what their past sales don't reach.
    const until = leftAt ?? historyEnd;
    const visits = Array.from({ length: plan.visits }, (_, i) => {
      const at = new RealDate(joinedAt.getTime() + ((until.getTime() - joinedAt.getTime()) * (i + 0.5)) / plan.visits);
      at.setHours(9 + Math.floor(rng() * 11), Math.floor(rng() * 60), 0, 0);
      return { at, key: `demo-member-${plan.phone}-${i}` };
    }).filter((visit) => !shoppedKeys.has(visit.key));
    const spent = bought
      .filter((line) => line.sale.customerId === customer.id)
      .reduce((sum, line) => sum + Number(line.lineTotal) - Number(line.taxAmount), 0);
    const perVisit = Math.max(1_500, (plan.spend - spent) / Math.max(1, visits.length));
    for (const { at, key } of home ? visits : []) {
      schedule(at, `loyalty purchase ${plan.phone}`, [lane, home!.id], async () => {
        const seller = await actor(cashiersOf[home!.code]?.[0] ?? cashiersOf.MAIN![0]!);
        const basket = basketWorth(perVisit, await shelfAt(home!.id, now), rng);
        if (basket.length === 0) return count("Loyalty purchases", "skipped");
        await ringUp(home!, seller, basket, key, rng, customer.id);
        count("Loyalty purchases", "ok");
      });
    }

    // The sales they already had since joining, each in its place among the purchases.
    for (const sale of unearned) {
      if (sale.customerId !== customer.id || sale.soldAt <= joinedAt || (leftAt && sale.soldAt >= leftAt)) continue;
      schedule(sale.soldAt, `loyalty points ${plan.phone}`, [lane], async () => {
        await prisma.$transaction((tx) => earning.earnForSale(tx, { tenantId, saleId: sale.id, actorUserId: sale.soldBy }));
        count("Loyalty points on earlier sales", "ok");
      });
    }

    const moved = (reason: LoyaltyTierChangeReason) => tierMoves.some((move) => move.memberId === member?.id && move.reason === reason);
    const { goodwill, handSet, left } = plan;
    if (goodwill && !adjusted.some((entry) => entry.memberId === member?.id)) {
      schedule(dayAt(-goodwill.daysAgo, 15, 10), `loyalty goodwill ${plan.phone}`, [lane], async () => {
        const manager = await actor(managerOf[home?.code ?? "MAIN"]!);
        await members.adjust(manager.user, customer.id, { points: goodwill.points, reason: goodwill.reason, requestId: randomUUID() });
        count("Loyalty corrections", "ok");
      });
    }
    const handSetTier = handSet && tiers.find((tier) => tier.rank === handSet.rank);
    if (handSet && handSetTier && !moved(LoyaltyTierChangeReason.override)) {
      const at = dayAt(-handSet.daysAgo, 16, 30);
      schedule(at, `loyalty hand-set tier ${plan.phone}`, [lane], async () => {
        const aYearOn = new RealDate(at.getTime() + 365 * 86_400_000).toISOString();
        await members.setOverride(owner.user, customer.id, { tierId: handSetTier.id, reason: handSet.reason, until: aYearOn });
        count("Loyalty hand-set tiers", "ok");
      });
    }
    // Someone who rejoined after leaving stays.
    if (left && leftAt && !moved(LoyaltyTierChangeReason.left)) {
      schedule(leftAt, `loyalty leave ${plan.phone}`, [lane], async () => {
        const host = await actor(managerOf[home?.code ?? "MAIN"]!);
        await members.leave(host.user, customer.id, { reason: left.reason });
        count("Loyalty members who left", "ok");
      });
    }
  });
}

/** Lines worth about `amount` or a little more, without clearing out any one lot. */
function basketWorth(amount: number, shelf: Lot[], rng: () => number): BasketLine[] {
  const basket = new Map<string, BasketLine>();
  let left = amount;
  const lots = shelf.filter((lot) => lot.available >= 4 && Number(lot.sellingPrice) <= Math.max(amount / 2, 500));
  for (let tries = 0; left > 0 && lots.length > 0 && tries < 60; tries++) {
    const lot = pick(rng, lots);
    if (basket.has(lot.productId)) continue;
    const price = Number(lot.sellingPrice);
    const qty = Math.min(Math.floor(lot.available / 4), 5, Math.ceil(left / price));
    basket.set(lot.productId, { lot, qty });
    left -= price * qty;
  }
  return [...basket.values()];
}

// ── Purchasing: order → delivery → invoice → payment ───────────────────────

type PoChain = { branch: Branch; offset: number; ref: string; rng: () => number; leave?: "draft" | "pending" | "held" };

/** Orders with the supplier, or delivered: the ones whose next step this script may play. */
const OPEN_ORDER: readonly PoStatus[] = [PoStatus.issued, PoStatus.partially_received, PoStatus.received];

function planPurchasing(days: number) {
  const chains: PoChain[] = [];
  for (let offset = -days + 1; offset <= 0; offset++) {
    branches.forEach((b, idx) => {
      if ((dayNumber(offset) + idx) % 3 !== 0) return;
      const day = dayAt(offset, 0);
      chains.push({ branch: b, offset, ref: `RQ-${tag(day)}-${b.code}`, rng: rngFor(`po-${ymd(day)}-${b.code}`) });
    });
  }
  // Today's front of the pipeline: one order still a draft, one waiting for approval.
  chains.push({ branch: branch("MAIN"), offset: 0, ref: `RQ-${tag(dayAt(0, 0))}-MAIN-D`, rng: rngFor("po-draft"), leave: "draft" });
  chains.push({ branch: branch("BRANCH2"), offset: 0, ref: `RQ-${tag(dayAt(0, 0))}-BRANCH2-A`, rng: rngFor("po-pending"), leave: "pending" });
  // And a delivery that arrived over what was ordered, waiting for a manager.
  chains.push({ branch: branch("GALLE"), offset: -3, ref: `RQ-${tag(dayAt(-3, 0))}-GALLE-H`, rng: rngFor("po-held"), leave: "held" });

  for (const chain of chains) {
    const { branch: b, offset, ref, rng } = chain;
    const created =
      chain.leave === "draft" || chain.leave === "pending"
        ? pendingAt(9, 10 + Math.floor(rng() * 40))
        : dayAt(offset, 9, 10 + Math.floor(rng() * 40));
    if (created > now) continue;
    schedule(created, `PO ${ref}`, officeLanes(b), async () => {
      const exists = await prisma.purchaseOrder.findFirst({ where: { tenantId, supplierReference: ref } });
      if (exists) {
        count("Purchase orders", "skipped");
        return carryOn(chain, exists);
      }
      const manager = await actor(managerOf[b.code]!);
      // A supplier with a price list, and the products of theirs this branch is lowest on.
      const suppliers = await prisma.supplier.findMany({
        where: { tenantId, isActive: true, status: "active", productPrices: { some: {} } },
        select: { id: true },
        orderBy: { code: "asc" },
      });
      if (suppliers.length === 0) return count("Purchase orders", "skipped");
      const supplier = pick(rng, suppliers);
      const prices = await prisma.supplierProductPrice.findMany({
        where: { tenantId, supplierId: supplier.id, product: { rangeStatus: "RANGED", isActive: true } },
        include: { product: { select: { id: true, unitsPerPack: true } } },
        take: 200,
      });
      if (prices.length === 0) return count("Purchase orders", "skipped");
      const onHand = await prisma.batchStock.groupBy({
        by: ["productId"],
        where: { tenantId, branchId: b.id, productId: { in: prices.map((p) => p.productId) } },
        _sum: { onHandQty: true },
      });
      const have = new Map(onHand.map((r) => [r.productId, r._sum.onHandQty ?? 0]));
      const chosen = [...prices]
        .sort((x, y) => (have.get(x.productId) ?? 0) - (have.get(y.productId) ?? 0) || rng() - 0.5)
        .slice(0, 4 + Math.floor(rng() * 4));
      const po = await purchasing.createPurchaseOrder(tenantId, b.id, manager.id, {
        supplierId: supplier.id,
        supplierReference: ref,
        expectedOn: ymd(dayAt(offset + 2, 0)),
        submitForApproval: chain.leave === "pending",
        notes: chain.leave === "pending" ? "Weekly top-up — larger than usual for the season" : "Weekly top-up",
        items: chosen.map((p) => {
          const per = Math.max(1, p.unitsPerPack || p.product.unitsPerPack || 1);
          return per > 1
            ? { productId: p.productId, orderedPacks: 2 + Math.floor(rng() * 8), unitsPerPack: per, unitCost: p.unitCost.toFixed(4) }
            : { productId: p.productId, orderedQty: 12 + Math.floor(rng() * 60), unitCost: p.unitCost.toFixed(4) };
        }),
      });
      count("Purchase orders", "ok");
      await carryOn(chain, po);
    });
  }
}

/** Issue an order that is still a draft, then expect its delivery two days on. */
async function carryOn(chain: PoChain, po: { id: string; status: PoStatus }) {
  const { branch: b, offset, ref } = chain;
  if (chain.leave === "draft" || chain.leave === "pending") return;
  if (po.status === PoStatus.draft) {
    await purchasing.issuePurchaseOrder(tenantId, b.id, (await actor(managerOf[b.code]!)).id, po.id);
  } else if (!OPEN_ORDER.includes(po.status)) {
    return;
  }
  const rng = rngFor(`delivery-${ref}`);
  const deliveredAt = dayAt(offset + 2, 10 + Math.floor(rng() * 5), Math.floor(rng() * 60));
  if (deliveredAt > now) return;
  schedule(deliveredAt, `delivery ${ref}`, officeLanes(b), () => deliver(chain, po.id, deliveredAt));
}

async function deliver(chain: PoChain, poId: string, when: Date) {
  const { branch: b, rng, ref } = chain;
  const arrived = await prisma.goodsReceipt.findFirst({
    where: { tenantId, purchaseOrderId: poId },
    orderBy: { createdAt: "desc" },
  });
  if (arrived) {
    count("Deliveries", "skipped");
    return expectInvoice(chain, arrived.id);
  }
  if (liveBranchIds.has(b.id)) return count("Deliveries (live branch, at the counter)", "skipped");
  const clerk = await actor("clerk@pharmaceylon.demo");
  const po = await prisma.purchaseOrder.findFirstOrThrow({
    where: { id: poId, tenantId },
    include: { items: { include: { product: { select: { id: true } } } }, supplier: { select: { code: true } } },
  });
  const short = rng() < 0.2;
  const lines = await Promise.all(
    po.items.map(async (item, i) => {
      const last = await prisma.batch.findFirst({
        where: { tenantId, productId: item.productId, sellingPrice: { gt: 0 } },
        orderBy: { receivedAt: "desc" },
        select: { sellingPrice: true },
      });
      const cost = Number(item.unitCost);
      const selling = last ? Number(last.sellingPrice) : Math.ceil(cost * 1.3);
      const outstanding = item.orderedQty - item.receivedQty;
      const qty = chain.leave === "held" && i === 0 ? outstanding + Math.max(6, Math.ceil(outstanding * 0.5)) : short && i === 0 ? Math.max(1, Math.floor(outstanding / 2)) : outstanding;
      return {
        productId: item.productId,
        batchNo: `${po.supplier.code.replace(/[^A-Z0-9]/gi, "")}${tag(when)}${i}`,
        expiryDate: ymd(dayAt(300 + Math.floor(rng() * 500), 0)),
        receivedQty: qty,
        freeQty: rng() < 0.12 ? 2 : 0,
        rejectedQty: rng() < 0.1 ? 1 : 0,
        rejectedReason: "Crushed in transit",
        costPrice: cost.toFixed(4),
        sellingPrice: selling.toFixed(2),
      };
    }),
  );
  const delivery = {
    purchaseOrderId: po.id,
    receivedOn: ymd(when),
    supplierDeliveryNote: `DN-${tag(when)}-${b.code}`,
    lines: lines.map((l) => (l.rejectedQty ? l : { ...l, rejectedReason: undefined })),
  };
  if (chain.leave === "held") {
    const pending = await prisma.heldDelivery.findFirst({ where: { tenantId, purchaseOrderId: po.id } });
    if (pending) return count("Held deliveries", "skipped");
    await heldDeliveries.hold(tenantId, b.id, clerk.id, po.id, {
      reasons: ["over_delivery"],
      detail: `${lines[0]!.receivedQty} arrived against ${po.items[0]!.orderedQty} ordered — the supplier sent a full carton.`,
      delivery,
    });
    return count("Held deliveries", "ok");
  }
  await purchasing.receiveGoods(
    tenantId,
    b.id,
    clerk.id,
    await accessFor(clerk, b.id),
    delivery,
    `demo-receive-${ref}`,
  );
  count("Deliveries", "ok");
  const grn = await prisma.goodsReceipt.findFirst({ where: { tenantId, purchaseOrderId: po.id }, orderBy: { createdAt: "desc" } });
  if (grn) expectInvoice(chain, grn.id);
}

/** The supplier's invoice a day after the delivery, for most of them. */
function expectInvoice(chain: PoChain, grnId: string) {
  const rng = rngFor(`invoice-${chain.ref}`);
  if (rng() >= 0.75) return;
  const invoicedAt = dayAt(chain.offset + 3, 15, Math.floor(rng() * 50));
  if (invoicedAt > now) return;
  schedule(invoicedAt, `invoice ${chain.ref}`, officeLanes(chain.branch), () => invoice(chain, grnId, invoicedAt));
}

async function invoice(chain: PoChain, grnId: string, when: Date) {
  const { branch: b, ref } = chain;
  const manager = await actor(managerOf[b.code]!);
  const grn = await prisma.goodsReceipt.findFirstOrThrow({
    where: { id: grnId, tenantId },
    include: { items: true, purchaseOrder: { select: { supplierId: true, supplier: { select: { code: true } } } } },
  });
  const number = `${grn.purchaseOrder.supplier.code.replace(/[^A-Z0-9]/gi, "")}-${tag(when)}-${b.code.slice(0, 3)}`;
  const exists = await prisma.supplierInvoice.findFirst({
    where: { tenantId, supplierId: grn.purchaseOrder.supplierId, invoiceNumber: number },
  });
  let invoiceId = exists?.id;
  if (!exists) {
    const created = await ledger.createInvoice(tenantId, b.id, manager.id, {
      supplierId: grn.purchaseOrder.supplierId,
      invoiceNumber: number,
      invoiceDate: ymd(dayAt(chain.offset + 2, 0)),
      receiptIds: [grn.id],
      lines: grn.items.map((it) => ({
        productId: it.productId,
        qty: it.receivedQty + it.rejectedQty,
        unitCost: (it.unitCost ?? new Prisma.Decimal(0)).toFixed(4),
      })),
    });
    invoiceId = created.id;
    count("Supplier invoices", "ok");
  } else {
    count("Supplier invoices", "skipped");
  }
  // Paid a few days later, sometimes in part.
  const rng = rngFor(`payment-${ref}`);
  if (invoiceId && rng() < 0.7) {
    const paidAt = dayAt(chain.offset + 6, 11, Math.floor(rng() * 50));
    if (paidAt <= now) schedule(paidAt, `payment ${ref}`, officeLanes(b), () => pay(chain, invoiceId!, paidAt));
  }
}

async function pay(chain: PoChain, invoiceId: string, when: Date) {
  const { branch: b, rng, ref } = chain;
  const manager = await actor(managerOf[b.code]!);
  const inv = await prisma.supplierInvoice.findFirstOrThrow({ where: { id: invoiceId, tenantId } });
  const balance = Number(inv.totalAmount) - Number(inv.paidAmount);
  if (balance <= 0 || Number(inv.paidAmount) > 0) return count("Supplier payments", "skipped");
  const amount = rng() < 0.3 ? Math.round(balance * 0.5) : balance;
  await ledger.recordPayment(
    tenantId,
    b.id,
    manager.id,
    {
      supplierId: inv.supplierId,
      paidOn: ymd(when),
      amount: amount.toFixed(2),
      method: rng() < 0.7 ? "bank_transfer" : "cheque",
      reference: `TRF${tag(when)}${Math.floor(rng() * 1000)}`,
      allocations: [{ invoiceId, amount: amount.toFixed(2) }],
    },
    `demo-pay-${ref}`,
  );
  count("Supplier payments", "ok");
}

// ── Transfers ───────────────────────────────────────────────────────────────

function planTransfers(days: number) {
  const routes: Array<[string, string]> = [
    ["MAIN", "BRANCH2"],
    ["MAIN", "NEGOMBO"],
    ["MAIN", "GALLE"],
    ["BRANCH2", "MAIN"],
  ];
  for (let offset = -days + 1; offset <= 0; offset++) {
    const dayNo = dayNumber(offset);
    // Every other day, plus yesterday's (still on the road) and today's (waiting for approval).
    // On the days between, one an earlier run made when that was today is only carried on.
    const makeOne = dayNo % 2 === 0 || offset >= -1;
    const [fromCode, toCode] = routes[dayNo % routes.length]!;
    const day = dayAt(offset, 0);
    const rng = rngFor(`transfer-${ymd(day)}`);
    const note = `Restock run ${tag(day)} ${fromCode}→${toCode}`;
    // Today's request waits for approval; the rest move along.
    const waitForApproval = offset === 0;
    const created = waitForApproval ? pendingAt(10, Math.floor(rng() * 40)) : dayAt(offset, 10, Math.floor(rng() * 40));
    if (created > now) continue;
    const from = branch(fromCode);
    const to = branch(toCode);
    const lanes = officeLanes(from, to);

    const receive = async (id: string) => {
      if (liveBranchIds.has(to.id)) return count("Transfers received (live branch, at the counter)", "skipped");
      const receiver = await actor(managerOf[toCode]!);
      await transfers.receive(receiver.user, to.id, id, {}, `demo-recv-${tag(day)}-${toCode}`);
      count("Transfers received", "ok");
    };
    const ship = async (id: string) => {
      if (liveBranchIds.has(from.id)) return count("Transfers sent (live branch, at the counter)", "skipped");
      const manager = await actor(managerOf[fromCode]!);
      const { executionApprovalId } = await transfers.getOne(tenantId, from.id, id);
      // The approval the sender sees on the transfer; none where the pharmacy doesn't ask for one.
      await transfers.ship(manager.user, from.id, id, { approvalId: executionApprovalId }, `demo-ship-${tag(day)}-${fromCode}`);
      count("Transfers sent", "ok");
      expectArrival(id);
    };
    const expectArrival = (id: string) => {
      const received = dayAt(offset + 1, 11, Math.floor(rng() * 50));
      // Yesterday's is still on the road.
      if (received > now || offset === -1) return;
      schedule(received, `receive ${note}`, lanes, () => receive(id));
    };
    /** Play the next step of a transfer, whether it was just created or an earlier run left it there. */
    const moveOn = async (transfer: { id: string; status: TransferStatus }) => {
      if (waitForApproval) return;
      if (transfer.status === TransferStatus.in_transit) return expectArrival(transfer.id);
      if (transfer.status === TransferStatus.requested) {
        const approver = await approverFor(await actor(managerOf[fromCode]!), from.id);
        const { approvalReview } = await transfers.getOne(tenantId, from.id, transfer.id);
        await transfers.approve(approver.user, from.id, transfer.id, approvalOf(approvalReview, note));
      } else if (transfer.status !== TransferStatus.approved) {
        return;
      }
      const shipped = dayAt(offset, 15, Math.floor(rng() * 50));
      if (shipped <= now) schedule(shipped, `ship ${note}`, lanes, () => ship(transfer.id));
    };

    schedule(created, `transfer ${note}`, lanes, async () => {
      const exists = await prisma.transfer.findFirst({ where: { tenantId, notes: note } });
      if (exists) {
        count("Transfers", "skipped");
        return moveOn(exists);
      }
      if (!makeOne) return;
      const requester = await actor(waitForApproval ? "clerk@pharmaceylon.demo" : managerOf[fromCode]!);
      const lots = (await lotsAt(from.id, created, 90)).filter((l) => l.available >= 20);
      if (lots.length < 3) return count("Transfers", "skipped");
      const chosen = new Map<string, Lot>();
      while (chosen.size < 3 + Math.floor(rng() * 3) && chosen.size < lots.length) {
        const lot = pick(rng, lots);
        if (!chosen.has(lot.productId)) chosen.set(lot.productId, lot);
      }
      const transfer = await transfers.create(requester.user, from.id, await accessFor(requester, from.id), {
        toBranchId: to.id,
        expectedOn: ymd(dayAt(offset + 1, 0)),
        notes: note,
        items: [...chosen.values()].map((l) => ({ productId: l.productId, batchId: l.batchId, qty: 4 + Math.floor(rng() * Math.min(16, l.available / 2)) })),
      });
      count("Transfers", "ok");
      await moveOn(transfer);
    });
  }
}

// ── Stocktakes ──────────────────────────────────────────────────────────────

const VARIANCE_REASONS = ["unrecorded_sale", "damaged_stock", "supplier_shortage", "wrong_batch_used"] as const;

function planStocktakes() {
  const plans = [
    { code: "MAIN", offset: -6, finish: "approved" as const, title: "Cycle count — cough & cold shelf" },
    { code: "NEGOMBO", offset: -1, finish: "submitted" as const, title: "Cycle count — vitamins aisle" },
    { code: "BRANCH2", offset: 0, finish: "counting" as const, title: "Cycle count — front counter" },
  ];
  for (const p of plans) {
    const created = p.offset === 0 ? pendingAt(8, 30) : dayAt(p.offset, 8, 30);
    if (created > now) continue;
    const title = `${p.title} (${tag(dayAt(p.offset, 0))})`;
    const rng = rngFor(title);
    const b = branch(p.code);
    const lanes = officeLanes(b);

    const countLines = async (id: string) => {
      const clerk = await actor("clerk@pharmaceylon.demo");
      const clerkAccess = await accessFor(clerk, b.id);
      const lines = await prisma.stocktakeLine.findMany({ where: { tenantId, stocktakeId: id }, orderBy: { batchId: "asc" } });
      const toCount = p.finish === "counting" ? lines.slice(0, Math.ceil(lines.length / 2)) : lines;
      await stocktakes.upsertLines(
        tenantId,
        b.id,
        clerk.id,
        id,
        {
          lines: toCount.map((line, i) => ({
            batchId: line.batchId,
            countedQty: i === 1 ? Math.max(0, line.systemQty - 2) : i === 3 ? line.systemQty + 1 : line.systemQty,
            condition: i === 4 ? "damaged" : "saleable",
          })),
        },
        clerkAccess,
      );
      // Counts are stamped by the database's clock, which reads the day this script runs. Left
      // there, every sale since would pass for one made before the count, and look like a variance.
      const countedAt = new Date();
      await prisma.stocktakeLine.updateMany({
        where: { tenantId, stocktakeId: id, countedAt: { not: null } },
        data: { countedAt },
      });
      await prisma.stocktakeCountEntry.updateMany({ where: { tenantId, stocktakeId: id }, data: { countedAt } });
      if (p.finish === "counting") return;
      await stocktakes.submit(tenantId, b.id, clerk.id, id, clerkAccess);
      expectReview(id);
    };
    const expectReview = (id: string) => {
      const reviewedAt = dayAt(p.offset + 1, 10, 15);
      if (p.finish !== "approved" || reviewedAt > now) return;
      schedule(reviewedAt, `review ${title}`, lanes, () => review(id, b, rng));
    };
    const expectCount = (id: string) => {
      const countedAt = p.offset === 0 ? new RealDate(created.getTime() + 40 * 60_000) : dayAt(p.offset, 11, Math.floor(rng() * 40));
      if (countedAt <= now) schedule(countedAt, `count ${title}`, lanes, () => countLines(id));
    };

    schedule(created, `stocktake ${title}`, lanes, async () => {
      if (liveBranchIds.has(b.id)) return count("Stocktakes (live branch, at the counter)", "skipped");
      const manager = await actor(managerOf[p.code]!);
      const clerk = await actor("clerk@pharmaceylon.demo");
      const existing = await prisma.stocktake.findFirst({ where: { tenantId, title } });
      if (existing) {
        // One that stopped part-way is picked up again.
        count("Stocktakes", "skipped");
        if (existing.status === StocktakeStatus.submitted || existing.status === StocktakeStatus.under_review) {
          expectReview(existing.id);
        } else if (existing.status === StocktakeStatus.counting && p.finish !== "counting") {
          expectCount(existing.id);
        }
        return;
      }
      // A snapshot copies each batch's count as it is now. Backdated, that is only true of a batch
      // nothing has moved since — otherwise later movements would be counted twice at review.
      const candidates = await lotsAt(b.id, created, 30);
      const moved = await prisma.stockLedger.groupBy({
        by: ["batchId"],
        where: { tenantId, batchId: { in: candidates.map((l) => l.batchId) }, occurredAt: { gt: created } },
      });
      const movedSince = new Set(moved.map((m) => m.batchId));
      const lots = candidates.filter((l) => !movedSince.has(l.batchId));
      if (lots.length < 4) return count("Stocktakes", "skipped");
      const batchIds = [...new Set(Array.from({ length: 10 }, () => pick(rng, lots).batchId))];
      const managerAccess = await accessFor(manager, b.id);
      const st = await stocktakes.create(
        tenantId,
        b.id,
        manager.id,
        { title, scope: "custom", batchIds, counterIds: [clerk.id], reviewerId: manager.id, areaLabel: "Shelf A" },
        managerAccess,
      );
      await stocktakes.start(tenantId, b.id, manager.id, st.id, managerAccess);
      count("Stocktakes", "ok");
      expectCount(st.id);
    });
  }
}

/** Review the count, with a reason on every line that differs from what was expected, and approve it. */
async function review(id: string, b: Branch, rng: () => number) {
  const reviewer = await approverFor(await actor(managerOf[b.code]!), b.id);
  const reviewerAccess = await accessFor(reviewer, b.id);
  const row = await prisma.stocktake.findFirstOrThrow({ where: { id, tenantId } });
  if (row.status === StocktakeStatus.submitted) await stocktakes.startReview(tenantId, b.id, reviewer.id, id, reviewerAccess);
  let detail = await stocktakes.getOne(tenantId, b.id, id, reviewerAccess);
  const differing = detail.lines.filter((l) => l.adjustedVariance && !l.reviewReason);
  if (differing.length) {
    // The reasons are part of what gets approved, so approve the version that has them.
    detail = await stocktakes.reviewLines(
      tenantId,
      b.id,
      reviewer.id,
      id,
      { lines: differing.map((l) => ({ lineId: l.id, reviewReason: pick(rng, VARIANCE_REASONS) })) },
      reviewerAccess,
    );
  }
  await stocktakes.approve(reviewer.user, b.id, id, approvalOf(detail.approvalReview, "The stocktake"));
  count("Stocktake reviews", "ok");
}

// ── Adjustments ─────────────────────────────────────────────────────────────

function planAdjustments(days: number) {
  const kinds = ["damaged", "lost", "found", "damaged", "expired"] as const;
  for (let offset = -days + 1; offset <= 0; offset++) {
    const day = dayAt(offset, 0);
    const rng = rngFor(`adjust-${ymd(day)}`);
    const code = branches[dayNumber(offset) % branches.length]!.code;
    const kind = kinds[dayNumber(offset) % kinds.length]!;
    // Today's is a clerk's write-off, waiting for someone who may write off stock.
    const held = offset === 0;
    const when = held ? pendingAt(9, Math.floor(rng() * 50)) : dayAt(offset, 17, Math.floor(rng() * 50));
    if (when > now) continue;
    const note = `Shelf check ${tag(day)}`;
    const b = branch(held ? "MAIN" : code);
    schedule(when, `adjust ${b.code}`, officeLanes(b), async () => {
      // A live branch posts its adjustments at the counter, which the web refuses.
      if (liveBranchIds.has(b.id)) return count("Adjustments (live branch, at the counter)", "skipped");
      const already = held
        ? await prisma.heldAdjustment.findFirst({ where: { tenantId, note } })
        : await prisma.stockLedger.findFirst({ where: { tenantId, reason: { contains: note } } });
      if (already) return count("Adjustments", "skipped");
      const who = await actor(held ? "clerk@pharmaceylon.demo" : managerOf[b.code]!);
      const lots = await lotsAt(b.id, when, kind === "expired" ? 0 : 45);
      if (lots.length === 0) return count("Adjustments", "skipped");
      const lot = pick(rng, lots);
      const dto = {
        kind: held ? "damaged" : kind,
        productId: lot.productId,
        batchId: lot.batchId,
        qty: held ? 2 : 1 + Math.floor(rng() * 2),
        reason: note,
      } satisfies StockAdjustmentDto;
      // As the web does: post directly, and send it for approval when the write-off needs it.
      if (held) await adjustments.request(who.user, b.id, dto);
      else
        await adjustments.postDirect(who.user, b.id, dto).catch(async (error: { response?: { code?: string } }) => {
          if (error.response?.code !== "WRITE_OFF_APPROVAL_REQUIRED") throw error;
          await adjustments.request(who.user, b.id, dto);
        });
      count("Adjustments", "ok");
    });
  }
}

// ── Supplier returns ────────────────────────────────────────────────────────

function planSupplierReturns() {
  const plans = [
    { code: "MAIN", offset: -3, complete: true, reason: "Damaged on arrival — crushed cartons" },
    { code: "BRANCH2", offset: 0, complete: false, reason: "Short-dated stock to send back" },
  ];
  for (const p of plans) {
    const when = p.offset === 0 ? pendingAt(16, 20) : dayAt(p.offset, 16, 20);
    if (when > now) continue;
    const marker = `Demo return ${tag(dayAt(p.offset, 0))}`;
    const b = branch(p.code);
    /** Get the return approved and hand the goods back. */
    const moveOn = async (goodsReturn: { id: string; status: GoodsReturnStatus }) => {
      if (!p.complete) return;
      const { id } = goodsReturn;
      const manager = await actor(managerOf[p.code]!);
      let shown = await returns.getOne(tenantId, b.id, id);
      if (shown.status === GoodsReturnStatus.pending_approval) {
        const approver = await approverFor(manager, b.id);
        shown = await returns.approve(approver.user, b.id, id, approvalOf(shown.approvalReview, marker));
      }
      if (shown.status !== GoodsReturnStatus.awaiting_logistics) return;
      if (liveBranchIds.has(b.id)) return count("Supplier returns sent (live branch, at the counter)", "skipped");
      if (!shown.executionApprovalId) throw new Error(`${marker} has no approval to send it back with`);
      await returns.complete(manager.user, b.id, id, { approvalId: shown.executionApprovalId }, `demo-return-${tag(when)}`);
      count("Supplier returns sent", "ok");
    };
    schedule(when, `supplier return ${p.code}`, officeLanes(b), async () => {
      const exists = await prisma.goodsReturn.findFirst({ where: { tenantId, branchId: b.id, notes: marker } });
      if (exists) {
        count("Supplier returns", "skipped");
        return moveOn(exists);
      }
      const manager = await actor(managerOf[p.code]!);
      const grn = await prisma.goodsReceipt.findFirst({
        where: { tenantId, branchId: b.id, receivedOn: { lt: when } },
        orderBy: { receivedOn: "desc" },
        include: { items: true, purchaseOrder: { select: { id: true, supplierId: true } } },
      });
      // Something from the delivery that is still on the shelf to send back.
      const left = await prisma.batchStock.findMany({
        where: { tenantId, batchId: { in: grn?.items.map((i) => i.batchId) ?? [] } },
        select: { batchId: true, onHandQty: true, quarantinedQty: true, reservedQty: true },
      });
      const free = new Map(left.map((l) => [l.batchId, l.onHandQty - l.quarantinedQty - l.reservedQty]));
      const item = grn?.items.find((i) => i.receivedQty >= 4 && (free.get(i.batchId) ?? 0) >= 2);
      if (!grn || !item) return count("Supplier returns", "skipped");
      const created = await returns.create(manager.user, b.id, await accessFor(manager, b.id), {
        type: "supplier",
        supplierId: grn.purchaseOrder.supplierId,
        purchaseOrderId: grn.purchaseOrder.id,
        goodsReceiptId: grn.id,
        reason: p.reason,
        notes: marker,
        submit: p.complete,
        items: [{ productId: item.productId, batchId: item.batchId, qty: 2, unitPrice: Number((item.unitCost ?? new Prisma.Decimal(0)).toFixed(2)) }],
      });
      count("Supplier returns", "ok");
      await moveOn(created);
    });
  }
}

// ── Run ─────────────────────────────────────────────────────────────────────

async function main() {
  const daysArg = process.argv.find((a) => a.startsWith("--days="));
  const days = Math.max(1, Math.min(30, Number(daysArg?.split("=")[1] ?? 10) || 10));
  const tenantCode = process.argv.find((a) => a.startsWith("--tenant="))?.split("=")[1] ?? "demo";

  if (dashboard && (tenantCode !== "demo" || process.env.NODE_ENV === "production")) {
    throw new Error("The dashboard preset requires the local demo tenant.");
  }
  const tenant = await prisma.tenant.findFirstOrThrow({ where: { code: tenantCode } });
  tenantId = tenant.id;
  if (dashboard) {
    await prisma.appUser.findFirstOrThrow({ where: { tenantId, email: "owner@pharmaceylon.demo" } });
  }
  branches = await prisma.branch.findMany({
    where: { tenantId, isActive: true },
    select: { id: true, code: true, name: true },
    orderBy: { code: "asc" },
  });
  if (dashboard) {
    const yearMonth = ymd(now).slice(0, 7);
    const daysInMonth = new RealDate(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    for (const branch of branches) {
      const key = { tenantId, branchId: branch.id, yearMonth };
      await prisma.branchMonthlyTarget.upsert({
        where: { tenantId_branchId_yearMonth: key },
        create: {
          ...key,
          targetAmount: (dailySales[branch.code] ?? 12) * 1500 * daysInMonth,
          notes: "Dashboard demo monthly target",
        },
        update: {},
      });
    }
  }
  liveBranchIds = new Set(
    (
      await prisma.branch.findMany({
        where: { tenantId, desktopPosRollout: "live" },
        select: { id: true, posFallbackEndsAt: true },
      })
    )
      .filter((b) => !(b.posFallbackEndsAt && b.posFallbackEndsAt > now))
      .map((b) => b.id),
  );
  console.log(`Recent activity for ${tenant.displayName}: the last ${days} days through ${ymd(now)}`);

  // Members first: a sale only earns for someone who has already joined.
  const failures: string[] = [];
  const withLoyalty = !dashboard && tenantCode === "demo";
  if (withLoyalty) {
    await planLoyalty();
    failures.push(...(await play()));
  }

  const customers = await prisma.customer.findMany({ where: { tenantId, isActive: true }, select: { id: true }, take: 40 });
  await Promise.all(Array.from({ length: days }, (_, i) => planSales(i - days + 1, customers)));
  // The base seed already supplies operational queues. Leave those documents
  // intact when refreshing just the two dashboard comparison periods.
  if (!dashboard) {
    planPurchasing(days);
    planTransfers(days);
    planStocktakes();
    planAdjustments(days);
    planSupplierReturns();
  }

  failures.push(...(await play()));
  // What the nightly pass does: a member shopping at two branches ends on the same standing.
  if (withLoyalty && (await loyalty.getProgram(tenantId)).enabled) await loyaltyJobs.runForTenant(tenantId, now);

  console.log("\nDone:");
  for (const [section, s] of [...stats.entries()].sort()) {
    console.log(`  ${section.padEnd(20)} ${s.ok} added${s.skipped ? `, ${s.skipped} skipped or already there` : ""}`);
  }
  if (failures.length > 0) {
    console.error(`\n${failures.length} ${failures.length === 1 ? "step" : "steps"} failed. Everything else above was added, and a rerun tries these again:`);
    for (const failure of failures) console.error(`  ✗ ${failure}`);
    process.exitCode = 1;
  }
}

/**
 * Play every event, and the follow-ups they schedule as they run. An event starts once nothing
 * earlier that shares a lane with it is waiting or still running, so each lane keeps strict time
 * order while branches overlap. Returns what failed.
 */
async function play(): Promise<string[]> {
  const failures: string[] = [];
  const running = new Map<Event, Promise<void>>();
  let done = 0;

  const run = async (event: Event) => {
    try {
      await playing.run({ t: event.at.getTime(), lanes: event.lanes }, event.run);
    } catch (err) {
      if (dashboard) throw err;
      const failure = `${ymd(event.at)} ${event.label}: ${reasonOf(err)}`;
      failures.push(failure);
      console.warn(`  ✗ ${failure}`);
    } finally {
      // Anything but a sale may have moved stock the kept shelf doesn't know about.
      if (event.lanes.includes(OFFICE)) event.lanes.forEach((lane) => shelves.delete(lane));
      running.delete(event);
    }
    if (++done % 100 === 0) console.log(`  … ${done} events`);
  };

  while (events.length > 0 || running.size > 0) {
    events.sort((a, b) => a.at.getTime() - b.at.getTime());
    const taken = new Set([...running.keys()].flatMap((event) => event.lanes));
    const waiting: Event[] = [];
    for (const event of events.splice(0)) {
      if (event.lanes.some((lane) => taken.has(lane))) waiting.push(event);
      else running.set(event, run(event));
      event.lanes.forEach((lane) => taken.add(lane));
    }
    events.unshift(...waiting);
    await Promise.race(running.values());
  }
  return failures;
}

/** The line that says what went wrong: Prisma puts it last, after a page of code. */
function reasonOf(err: unknown): string {
  const lines = (err instanceof Error ? err.message : String(err)).split("\n").map((line) => line.trim()).filter(Boolean);
  return (lines.at(-1) ?? "unknown error").slice(0, 200);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
