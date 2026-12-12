/**
 * Desktop POS demo: counters, enrollments, shifts, an offline outage and one stock discrepancy.
 *
 * W8 #70. The demo branch MAIN goes live on PharmaCeylon POS a few days ago, so the Counters,
 * Sales, Shifts, Offline and Stock-cases screens have something real to show:
 *
 * - four enrolled counters at MAIN (three tills and a dispensary) plus one counter still waiting
 *   for its enrollment code; Counter 1 is the branch's nominated offline counter;
 * - staff prepared on each counter (their till PIN is set for the demo), a test receipt per
 *   counter, and a recent check-in from each computer (one gone quiet);
 * - one shift per counter per trading day since go-live, opened and closed with a counted drawer
 *   (two shifts end short/over with a note; today's shifts are still open);
 * - the sales the base seed already put on those days are attributed to the seller's counter and
 *   shift, as they would have been rung up there (the web has no till);
 * - yesterday, Counter 1 loses its connection for 45 minutes: its sales are replayed through the
 *   same commit code the offline journal uses, and the last one sells more of a batch than
 *   central stock holds, so it waits in an open discrepancy case that blocks the batch.
 *
 * BRANCH2 stays not live, so the demo shows a mixed rollout.
 *
 * Idempotent: counters are keyed by label, shifts by counter and trading day, and the outage by
 * its receipt numbers. Run it after `prisma:seed` and `seed:recent` (it only attributes sales that
 * exist). `seed:recent` leaves a live branch's till alone, so run it before this, not after.
 *
 * Usage (from apps/api, API not required):
 *   npm run seed:counters
 *   npm run seed:counters -- --days=6      # trading days since go-live, including today
 */
import "dotenv/config";
import "reflect-metadata";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import * as bcrypt from "bcrypt";
import { ConfigService } from "@nestjs/config";
import { DesktopPosRollout, Prisma, type TillShift } from "@prisma/client";
import { offlineReceiptNumber } from "@pharmaceylon/shared";
import { PrismaService } from "../src/prisma/prisma.service";
import { AuditService } from "../src/audit/audit.service";
import { StockService } from "../src/inventory/stock/stock.service";
import { nextDocumentNumber } from "../src/common/document-sequence.util";
import {
  LKR_DENOMINATIONS_MINOR,
  toMinor,
} from "../src/terminals/shifts/till-shift-math";
import { OFFLINE_JOURNAL_OPERATION } from "../src/terminals/journal/journal-chain";
import {
  commitOfflineSale,
  type ResolvedSaleLine,
} from "../src/terminals/journal/offline-sale-commit";

// ── The demo floor plan ─────────────────────────────────────────────────────

type CounterPlan = {
  label: string;
  /** Whose till it is: the person whose shifts and sales sit on it. */
  seller: string;
  /** Who else has entered their PIN there. */
  prepared: string[];
  offlinePrefix?: string;
  /** Hours since this computer last checked in. */
  quietHours?: number;
};

const COUNTERS: CounterPlan[] = [
  {
    label: "Counter 1",
    seller: "cashier@pharmaceylon.demo",
    prepared: ["manager@pharmaceylon.demo", "pharmacist@pharmaceylon.demo"],
    offlinePrefix: "C1R",
  },
  {
    label: "Counter 2",
    seller: "cashier3@pharmaceylon.demo",
    prepared: ["manager@pharmaceylon.demo"],
  },
  {
    label: "Counter 3",
    seller: "cashier2@pharmaceylon.demo",
    prepared: [],
    quietHours: 52,
  },
  { label: "Dispensary", seller: "pharmacist@pharmaceylon.demo", prepared: [] },
];
/** Prepared on the counters above; the pharmacist already has a PIN from the base seed. */
const PIN_USERS = [
  "cashier@pharmaceylon.demo",
  "cashier2@pharmaceylon.demo",
  "cashier3@pharmaceylon.demo",
  "manager@pharmaceylon.demo",
];
const WAITING_COUNTER = "Counter 5 (new)";
const OPENING_FLOAT_MINOR = 1_000_000;
const OPENING_COUNT = [
  { denominationMinor: 500_000, count: 1 },
  { denominationMinor: 200_000, count: 2 },
  { denominationMinor: 100_000, count: 1 },
];
/** Shifts that end off, by counter label and days ago: (counted − expected, what the person said). */
const VARIANCES: Record<string, { minor: number; note: string }> = {
  "Counter 2:3": {
    minor: -50_000,
    note: "Short by Rs 500 — change given twice at lunch, will watch the drawer.",
  },
  "Counter 1:2": {
    minor: 10_000,
    note: "Rs 100 over — a customer left the change.",
  },
};

// ── Run state ───────────────────────────────────────────────────────────────

const prisma = new PrismaService(new ConfigService());
const stock = new StockService();
const audit = new AuditService(prisma as never);

const stats = new Map<string, number>();
const bump = (what: string, n = 1) =>
  stats.set(what, (stats.get(what) ?? 0) + n);

function localDay(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

/** The instant a calendar day starts in a time zone (handles zones with a half-hour offset). */
function zonedMidnight(ymd: string, timeZone: string): Date {
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  const guess = Date.UTC(y, m - 1, d);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(new Date(guess));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const shown = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
  );
  return new Date(guess - (shown - guess));
}

const sha256 = (value: string) =>
  createHash("sha256").update(value).digest("hex");

/** A drawer count, largest notes first, from a whole-rupee total. */
function countOf(totalMinor: number) {
  let rest = totalMinor;
  const lines: Array<{ denominationMinor: number; count: number }> = [];
  for (const denominationMinor of LKR_DENOMINATIONS_MINOR) {
    const count = Math.floor(rest / denominationMinor);
    if (count > 0) lines.push({ denominationMinor, count });
    rest -= count * denominationMinor;
  }
  return lines;
}

// ── Main ────────────────────────────────────────────────────────────────────

async function main() {
  const daysArg = process.argv
    .find((a) => a.startsWith("--days="))
    ?.split("=")[1];
  const days = Math.max(2, Math.min(14, Number(daysArg ?? 5) || 5));
  const tenantCode =
    process.argv.find((a) => a.startsWith("--tenant="))?.split("=")[1] ??
    "demo";

  const tenant = await prisma.tenant.findFirstOrThrow({
    where: { code: tenantCode },
  });
  const tenantId = tenant.id;
  const branch = await prisma.branch.findFirstOrThrow({
    where: { tenantId, code: "MAIN" },
  });
  const branchId = branch.id;
  const tz = branch.timezone || tenant.timezone;
  const now = new Date();
  const today = localDay(now, tz);
  const dayKeys = Array.from({ length: days }, (_, i) =>
    localDay(new Date(now.getTime() - (days - 1 - i) * 86_400_000), tz),
  );
  const liveAt = zonedMidnight(dayKeys[0]!, tz);

  const users = new Map(
    (
      await prisma.appUser.findMany({
        where: { tenantId, email: { endsWith: "@pharmaceylon.demo" } },
        select: {
          id: true,
          email: true,
          posPinVersion: true,
          tokenVersion: true,
        },
      })
    ).map((u) => [u.email, u]),
  );
  const user = (email: string) => {
    const u = users.get(email);
    if (!u)
      throw new Error(`Demo user ${email} is missing — run prisma:seed first`);
    return u;
  };
  const owner = user("owner@pharmaceylon.demo");
  console.log(
    `Desktop POS demo for ${tenant.displayName}, ${branch.name}: live since ${dayKeys[0]} (${days} trading days)`,
  );

  // The base seed only gave the pharmacist a till PIN (at version 0); a counter is prepared at a
  // PIN version of 1 or more, so the cashiers and manager get the same demo PIN and all of them
  // are brought to version 1.
  const pinHash = await bcrypt.hash(
    process.env.SEED_PHARMACIST_POS_PIN ?? "1234",
    10,
  );
  for (const email of [...PIN_USERS, "pharmacist@pharmaceylon.demo"]) {
    const who = user(email);
    const hashed = await prisma.appUser.updateMany({
      where: { id: who.id, posPinHash: null },
      data: { posPinHash: pinHash },
    });
    const versioned = await prisma.appUser.updateMany({
      where: { id: who.id, posPinVersion: 0 },
      data: { posPinVersion: 1 },
    });
    if (versioned.count) users.set(email, { ...who, posPinVersion: 1 });
    bump("Till PINs set", Math.max(hashed.count, versioned.count));
  }

  // ── Go live ───────────────────────────────────────────────────────────────
  if (branch.desktopPosRollout !== DesktopPosRollout.live) {
    await prisma.branch.update({
      where: { id: branchId },
      data: {
        desktopPosRollout: DesktopPosRollout.live,
        desktopPosLiveAt: liveAt,
        setupRequired: false,
        setupCompletedAt: branch.setupCompletedAt ?? liveAt,
        salesSettingsReviewedAt: branch.salesSettingsReviewedAt ?? liveAt,
        openingStockConfirmedAt: branch.openingStockConfirmedAt ?? liveAt,
      },
    });
    bump("Branches taken live");
  }
  const goLiveAt =
    (await prisma.branch.findFirstOrThrow({ where: { id: branchId } }))
      .desktopPosLiveAt ?? liveAt;

  // ── Counters, enrollments and what proves them ready ──────────────────────
  type Counter = {
    plan: CounterPlan;
    registerId: string;
    tillId: string;
    terminalId: string;
    enrollmentId: string;
    keyId: string;
    sellerId: string;
  };
  const counters: Counter[] = [];
  for (const [index, plan] of COUNTERS.entries()) {
    let register = await prisma.terminalCounter.findFirst({
      where: { tenantId, branchId, label: plan.label },
    });
    if (!register) {
      register = await prisma.terminalCounter.create({
        data: {
          tenantId,
          branchId,
          label: plan.label,
          offlineReceiptPrefix: plan.offlinePrefix ?? null,
        },
      });
      bump("Counters");
    }
    let terminal = await prisma.operationalTerminal.findFirst({
      where: { tenantId, branchId, registerId: register.id, retiredAt: null },
    });
    if (!terminal) {
      terminal = await prisma.operationalTerminal.create({
        data: {
          tenantId,
          branchId,
          label: `${plan.label} computer`,
          registerId: register.id,
          tillId: register.tillId,
          createdAt: new Date(goLiveAt.getTime() - (2 + index) * 3_600_000),
        },
      });
    }
    let enrollment = await prisma.terminalEnrollment.findFirst({
      where: { tenantId, branchId, terminalId: terminal.id, revokedAt: null },
    });
    if (!enrollment) {
      enrollment = await prisma.terminalEnrollment.create({
        data: {
          tenantId,
          branchId,
          terminalId: terminal.id,
          keyId: `demo-${randomUUID()}`,
          publicKeyHex: randomBytes(32).toString("hex"),
          enrolledByUserId: owner.id,
          createdAt: new Date(goLiveAt.getTime() - (1 + index) * 3_600_000),
        },
      });
      bump("Enrollments");
    }
    const seen = new Date(
      now.getTime() - (plan.quietHours ?? 0.05) * 3_600_000,
    );
    await prisma.terminalCheckIn.upsert({
      where: {
        tenantId_enrollmentId: { tenantId, enrollmentId: enrollment.id },
      },
      update: { lastSeenAt: seen, staffUserId: user(plan.seller).id },
      create: {
        tenantId,
        enrollmentId: enrollment.id,
        branchId,
        terminalId: terminal.id,
        keyId: enrollment.keyId,
        lastSeenAt: seen,
        appVersion: "1.0.0",
        staffUserId: user(plan.seller).id,
      },
    });
    for (const email of [plan.seller, ...plan.prepared]) {
      const person = user(email);
      await prisma.terminalStaffPreparation.upsert({
        where: {
          tenantId_enrollmentId_staffUserId: {
            tenantId,
            enrollmentId: enrollment.id,
            staffUserId: person.id,
          },
        },
        update: {},
        create: {
          tenantId,
          branchId,
          terminalId: terminal.id,
          enrollmentId: enrollment.id,
          keyId: enrollment.keyId,
          staffUserId: person.id,
          pinVersion: person.posPinVersion,
          preparedAt: new Date(goLiveAt.getTime() - 30 * 60_000),
        },
      });
    }
    if (
      !(await prisma.terminalTestReceipt.findFirst({
        where: { tenantId, enrollmentId: enrollment.id },
      }))
    ) {
      await prisma.terminalTestReceipt.create({
        data: {
          tenantId,
          branchId,
          terminalId: terminal.id,
          enrollmentId: enrollment.id,
          keyId: enrollment.keyId,
          workSessionId: randomUUID(),
          confirmedBy: user(plan.seller).id,
          printerName: "EPSON TM-T82 Receipt",
          confirmedAt: new Date(goLiveAt.getTime() - 20 * 60_000),
        },
      });
      bump("Test receipts");
    }
    counters.push({
      plan,
      registerId: register.id,
      tillId: register.tillId,
      terminalId: terminal.id,
      enrollmentId: enrollment.id,
      keyId: enrollment.keyId,
      sellerId: user(plan.seller).id,
    });
  }

  // A counter registered but not enrolled yet, with a code its person can use.
  let waiting = await prisma.terminalCounter.findFirst({
    where: { tenantId, branchId, label: WAITING_COUNTER },
  });
  if (!waiting) {
    waiting = await prisma.terminalCounter.create({
      data: { tenantId, branchId, label: WAITING_COUNTER },
    });
    await prisma.terminalEnrollmentCode.create({
      data: {
        tenantId,
        branchId,
        registerId: waiting.id,
        tillId: waiting.tillId,
        codeHash: sha256(randomBytes(16).toString("hex")),
        createdByUserId: owner.id,
        expiresAt: new Date(now.getTime() + 86_400_000),
      },
    });
    bump("Counters waiting for enrollment");
  }

  // Counter 1 is the branch's offline counter (D13): authorized remotely, activated at the counter.
  const offline = counters[0]!;
  if (
    !(await prisma.offlineTerminalNomination.findFirst({
      where: { tenantId, branchId },
    }))
  ) {
    const authorizationId = randomUUID();
    const when = new Date(goLiveAt.getTime() + 15 * 60_000);
    await prisma.offlineTerminalAssignmentAuthorization.create({
      data: {
        id: authorizationId,
        tenantId,
        branchId,
        targetTerminalId: offline.terminalId,
        targetEnrollmentId: offline.enrollmentId,
        targetKeyId: offline.keyId,
        expectedNominationVersion: 0,
        reason: "First counter at the branch carries offline selling.",
        authorizedByUserId: owner.id,
        authority: "owner",
        authorizedAt: when,
        status: "consumed",
        consumedAt: when,
        consumedByUserId: owner.id,
      },
    });
    await prisma.offlineTerminalNomination.create({
      data: {
        tenantId,
        branchId,
        terminalId: offline.terminalId,
        enrollmentId: offline.enrollmentId,
        keyId: offline.keyId,
        version: 1,
        authorizationId,
        activatedAt: when,
        activatedByUserId: owner.id,
      },
    });
    bump("Offline counter nominated");
  }

  /** Closes a shift with a counted drawer: the server's expected cash, plus a planned slip on two of them. */
  async function closeShift(label: string, day: string, shift: TillShift) {
    const payments = await prisma.salePayment.findMany({
      where: { tenantId, shiftId: shift.id, method: "cash" },
      select: { amount: true, saleId: true },
    });
    const sales = await prisma.sale.findMany({
      where: {
        tenantId,
        id: { in: [...new Set(payments.map((p) => p.saleId))] },
      },
      select: { changeDue: true },
    });
    const taken = payments.reduce((sum, p) => sum + toMinor(p.amount), 0);
    const change = sales.reduce((sum, s) => sum + toMinor(s.changeDue), 0);
    const expected = OPENING_FLOAT_MINOR + taken - change;
    const daysAgo = dayKeys.length - 1 - dayKeys.indexOf(day);
    const planned = VARIANCES[`${label}:${daysAgo}`];
    const counted = Math.max(
      0,
      Math.round(expected / 100) * 100 + (planned?.minor ?? 0),
    );
    const lastEvent = await prisma.sale.findFirst({
      where: { tenantId, shiftId: shift.id },
      orderBy: { soldAt: "desc" },
      select: { soldAt: true },
    });
    const closedAt = new Date(
      Math.max(lastEvent?.soldAt.getTime() ?? 0, shift.openedAt.getTime()) +
        20 * 60_000,
    );
    await prisma.tillShift.update({
      where: { id: shift.id },
      data: {
        closedAt,
        closingCashCountMinor: counted,
        closingCount: countOf(counted),
        expectedCashMinor: expected,
        counterExpectedCashMinor: expected,
        varianceMinor: counted - expected,
        closedByUserId: shift.staffUserId,
        closedStaffSessionId: shift.openedStaffSessionId,
        closeKind: "self",
        varianceNote: planned?.note ?? null,
        closeCommandId: randomUUID(),
      },
    });
    if (shift.openedStaffSessionId) {
      await prisma.terminalStaffSession.updateMany({
        where: { id: shift.openedStaffSessionId, closedAt: null },
        data: { closedAt },
      });
    }
    bump("Shifts closed");
  }

  // ── Shifts, with the day's sales attributed to the counter that rang them up ──
  const counterOf = new Map(counters.map((c) => [c.sellerId, c]));
  const fallbackCounter = counterOf.get(user("cashier@pharmaceylon.demo").id)!;
  const outage = {
    day: dayKeys[dayKeys.length - 2]!,
    startHour: 11,
    startMinute: 20,
  };
  const outageStart = new Date(
    zonedMidnight(outage.day, tz).getTime() +
      (outage.startHour * 60 + outage.startMinute) * 60_000,
  );

  for (const day of dayKeys) {
    const from = zonedMidnight(day, tz);
    const to = new Date(from.getTime() + 86_400_000);
    for (const counter of counters) {
      const key = `${counter.plan.label}:${day}`;
      const existing = await prisma.tillShift.findFirst({
        where: {
          tenantId,
          branchId,
          tillId: counter.tillId,
          openedAt: { gte: from, lt: to },
        },
      });
      if (existing) {
        if (!existing.closedAt && day !== today)
          await closeShift(counter.plan.label, day, existing);
        continue;
      }
      // The day's sales at the branch since go-live, by this counter's seller (the till's owner
      // also takes anything rung up by someone with no counter of their own).
      const sales = await prisma.sale.findMany({
        where: {
          tenantId,
          branchId,
          shiftId: null,
          soldAt: { gte: goLiveAt > from ? goLiveAt : from, lt: to },
          ...(counter === fallbackCounter
            ? {
                soldBy: {
                  notIn: counters
                    .filter((c) => c !== counter)
                    .map((c) => c.sellerId),
                },
              }
            : { soldBy: counter.sellerId }),
        },
        select: { id: true, soldAt: true },
        orderBy: { soldAt: "asc" },
      });
      const isOutageCounter = counter === offline && day === outage.day;
      // A quiet counter keeps today's shift open even before its seller's first sale of the day,
      // so "quiet with an open shift" doesn't depend on which hours the demo sales landed in.
      const keepsQuietShift = day === today && counter.plan.quietHours !== undefined;
      if (sales.length === 0 && !isOutageCounter && !keepsQuietShift) continue;
      const times = sales.map((s) => s.soldAt.getTime());
      if (times.length === 0 && keepsQuietShift) times.push(now.getTime());
      if (isOutageCounter)
        times.push(outageStart.getTime(), outageStart.getTime() + 45 * 60_000);
      // Today's demo receipts can be scheduled later than the seed run. An
      // open session must already have started so its key can be revoked now.
      const openedAt = new Date(
        Math.min(now.getTime(), Math.min(...times) - 15 * 60_000),
      );
      const closes = day !== today;
      const closedAt = closes
        ? new Date(Math.max(...times) + 20 * 60_000)
        : null;
      const shiftId = randomUUID();
      const sessionId = randomUUID();
      await prisma.$transaction(async (tx) => {
        const shiftNumber = await nextDocumentNumber(
          tx,
          tenantId,
          branchId,
          "till_shift",
          "S-",
          4,
        );
        await tx.terminalStaffSession.create({
          data: {
            id: sessionId,
            tenantId,
            branchId,
            terminalId: counter.terminalId,
            enrollmentId: counter.enrollmentId,
            keyId: counter.keyId,
            registerId: counter.registerId,
            tillId: counter.tillId,
            staffUserId: counter.sellerId,
            tokenVersion: users.get(counter.plan.seller)?.tokenVersion ?? 0,
            openedAt,
            closedAt,
          },
        });
        await tx.tillShift.create({
          data: {
            id: shiftId,
            tenantId,
            branchId,
            shiftNumber,
            registerId: counter.registerId,
            tillId: counter.tillId,
            terminalId: counter.terminalId,
            enrollmentId: counter.enrollmentId,
            staffUserId: counter.sellerId,
            openedStaffSessionId: sessionId,
            openedAt,
            openingCashMinor: OPENING_FLOAT_MINOR,
            openingCount: OPENING_COUNT,
          },
        });
        if (sales.length) {
          const ids = sales.map((s) => s.id);
          await tx.sale.updateMany({
            where: { id: { in: ids } },
            data: {
              soldBy: counter.sellerId,
              terminalId: counter.terminalId,
              tillId: counter.tillId,
              workSessionId: sessionId,
              shiftId,
            },
          });
          await tx.salePayment.updateMany({
            where: { saleId: { in: ids } },
            data: { shiftId },
          });
        }
      });
      bump("Sales attributed to counters", sales.length);
      bump("Shifts");
      const created = (await prisma.tillShift.findFirst({
        where: { id: shiftId },
      }))!;
      if (
        isOutageCounter &&
        !(await prisma.sale.findFirst({
          where: {
            tenantId,
            branchId,
            invoiceNo: offlineReceiptNumber(offline.plan.offlinePrefix!, 1),
          },
        }))
      ) {
        await runOutage(created);
      }
      if (closes) {
        await closeShift(counter.plan.label, day, created);
      }
    }
  }

  // ── Yesterday: Counter 1 loses its connection (played while its shift is still open) ──
  async function runOutage(shift: TillShift) {
    const lots = await prisma.batchStock.findMany({
      where: {
        tenantId,
        branchId,
        onHandQty: { gt: 0 },
        batch: {
          expiryDate: { gt: new Date(now.getTime() + 60 * 86_400_000) },
          needsExpiryReview: false,
          saleBlocks: { none: { releasedAt: null } },
          product: {
            rangeStatus: "RANGED",
            isActive: true,
            isControlled: false,
            requiresPrescription: false,
          },
        },
      },
      include: { batch: true },
      take: 400,
    });
    const usable = lots
      .map((l) => ({
        ...l,
        available: l.onHandQty - l.quarantinedQty - l.reservedQty,
      }))
      .filter((l) => l.available > 0 && Number(l.batch.sellingPrice) > 0);
    // Plenty of stock for the ordinary sales; the scarcest batch for the one that overshoots.
    const plenty = usable.filter((l) => l.available >= 20);
    const scarcest = [...usable].sort((a, b) => a.available - b.available)[0];
    if (plenty.length < 4 || !scarcest) {
      console.warn(
        "  ✗ not enough stock at MAIN to play the offline outage — skipped",
      );
      return;
    }

    const snapshotId = randomUUID();
    await prisma.offlineStockSnapshot.create({
      data: {
        id: snapshotId,
        tenantId,
        branchId,
        enrollmentId: offline.enrollmentId,
        version: 1,
        generatedAt: new Date(outageStart.getTime() - 3 * 3_600_000),
        envelope: {
          demo: true,
          note: "Seeded stand-in for the signed snapshot this counter held",
        },
      },
    });
    const signInId = randomUUID();
    await prisma.offlineStaffSignIn.create({
      data: {
        tenantId,
        branchId,
        terminalId: offline.terminalId,
        enrollmentId: offline.enrollmentId,
        keyId: offline.keyId,
        signInId,
        signInHash: sha256(signInId),
        staffUserId: offline.sellerId,
        workSessionId: shift.id,
        grantId: randomUUID(),
        authenticatedAt: new Date(outageStart.getTime() - 10 * 60_000),
        envelope: { demo: true },
        receivedByUserId: offline.sellerId,
        receivedAt: new Date(outageStart.getTime() + 50 * 60_000),
      },
    });

    // Five sales over 45 minutes; the fifth asks for more than central stock holds.
    const plan = [
      { at: 2, lot: plenty[0]!, qty: 2, pay: "cash" as const },
      { at: 11, lot: plenty[1]!, qty: 1, pay: "card" as const },
      { at: 19, lot: plenty[2]!, qty: 3, pay: "cash" as const },
      { at: 28, lot: plenty[3]!, qty: 1, pay: "card" as const },
      {
        at: 41,
        lot: scarcest,
        qty: scarcest.available + 2,
        pay: "cash" as const,
      },
    ];
    for (const [i, p] of plan.entries()) {
      const occurredAt = new Date(outageStart.getTime() + p.at * 60_000);
      const unitPriceMinor = toMinor(p.lot.batch.sellingPrice);
      const totalMinor = unitPriceMinor * p.qty;
      const sequence = i + 1;
      const commandId = randomUUID();
      const receiptNumber = offlineReceiptNumber(
        offline.plan.offlinePrefix!,
        sequence,
      );
      const tendered = Math.ceil(totalMinor / 10_000) * 10_000;
      const payments =
        p.pay === "cash"
          ? [
              {
                method: "cash" as const,
                amountMinor: totalMinor,
                tenderedMinor: tendered,
                changeMinor: tendered - totalMinor,
              },
            ]
          : [
              {
                method: "external_card" as const,
                amountMinor: totalMinor,
                providerReference: `OFF${String(1000 + sequence * 37)}`,
                approvalCode: String(480_000 + sequence * 113),
                approvedAt: occurredAt.getTime(),
              },
            ];
      const command = {
        contractVersion: 1,
        kind: "ordinary_sale",
        commandId,
        sequence,
        occurredAt: occurredAt.toISOString(),
        offlineSessionId: shift.id,
        staffSignInId: signInId,
        session: {
          staffUserId: offline.sellerId,
          workSessionId: shift.id,
          tillId: offline.tillId,
        },
        receiptNumber,
        snapshotId,
        snapshotVersion: 1,
        currency: "LKR",
        payments,
        totalMinor,
      };
      const lines: ResolvedSaleLine[] = [
        {
          batchId: p.lot.batchId,
          productId: p.lot.productId,
          quantity: p.qty,
          unitPriceMinor,
          taxMinor: 0,
        },
      ];
      const identity = {
        tenantId,
        branchId,
        terminalId: offline.terminalId,
        enrollmentId: offline.enrollmentId,
        keyId: offline.keyId,
      };
      const committed = await prisma.$transaction(async (tx) => {
        const result = await commitOfflineSale(
          tx,
          { stock, audit },
          {
            identity: identity as never,
            command: command as never,
            commandHash: sha256(JSON.stringify(command)),
            snapshot: { snapshotId, snapshotVersion: 1 } as never,
            lines,
            uploadedByUserId: offline.sellerId,
          },
        );
        await tx.terminalCommandReceipt.create({
          data: {
            tenantId,
            branchId,
            terminalId: offline.terminalId,
            enrollmentId: offline.enrollmentId,
            keyId: offline.keyId,
            commandId,
            operation: `${OFFLINE_JOURNAL_OPERATION}ordinary_sale`,
            requestDigest: sha256(JSON.stringify(command)),
            offlineSequence: BigInt(sequence),
            actorUserId: offline.sellerId,
            command: command as unknown as Prisma.InputJsonValue,
            result: {
              saleId: result.saleId,
              invoiceNo: result.invoiceNo,
              outcome: result.outcome,
            } as Prisma.InputJsonValue,
            recordedAt: new Date(outageStart.getTime() + 50 * 60_000),
          },
        });
        return result;
      });
      bump("Offline sales");
      if (committed.outcome.stockPosting === "pending_reconciliation")
        bump("Offline stock discrepancy cases");
    }
  }

  console.log("\nDone:");
  if (stats.size === 0)
    console.log("  nothing to add — the counters were already set up");
  for (const [what, n] of [...stats.entries()].sort())
    if (n > 0) console.log(`  ${what.padEnd(34)} ${n}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
