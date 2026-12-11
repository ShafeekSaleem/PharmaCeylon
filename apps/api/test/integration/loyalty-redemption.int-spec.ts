import { randomUUID } from "node:crypto";
import { LoyaltyLedgerKind, PaymentMethod, Prisma, RoleName, StockMovementType } from "@prisma/client";
import type {
  LocalAttendanceAttestation,
  TerminalEnrollmentCommand,
  TerminalIdentity,
  TerminalSessionCommand,
} from "@pharmaceylon/shared";
import { AuditService } from "../../src/audit/audit.service";
import { StockService } from "../../src/inventory/stock/stock.service";
import { LoyaltyEarningService } from "../../src/loyalty/loyalty-earning.service";
import { LoyaltyRedemptionService } from "../../src/loyalty/loyalty-redemption.service";
import { LoyaltyService } from "../../src/loyalty/loyalty.service";
import type { LoyaltySmsSender } from "../../src/loyalty/sms/loyalty-sms";
import { TaxService } from "../../src/pricing/tax.service";
import { SalesService } from "../../src/sales/sales.service";
import { AccessService } from "../../src/security/access.service";
import type { RequestUser } from "../../src/security/interfaces/authenticated-request.interface";
import { AttendanceProofsService } from "../../src/terminals/attendance-proofs.service";
import { LocalAttendanceVerifier } from "../../src/terminals/local-attendance.verifier";
import { OperatingHoursEvidence } from "../../src/terminals/operating-hours.evidence";
import { TillShiftsService } from "../../src/terminals/shifts/till-shifts.service";
import { TerminalTrustService } from "../../src/terminals/terminal-trust.service";
import { boundedCanonical, sha256 } from "../../src/terminals/terminal-wire";
import { terminalDevice } from "../fixtures/terminal-device";
import { actor, createPrisma, createTenant, daysFromToday, ensureTestShift, type TenantFixture } from "./fixtures";

/**
 * C1 #397 phase 3b: spending points at an enrolled counter. A code goes to the member's mobile
 * through the programme's SMS provider (none means no redemption), wrong tries lock it, checkout
 * pays with points only with a code checked at that counter for that customer and within the
 * programme's limits, the points share earns nothing, and voids and refunds give points back as
 * points with their old expiry. Real enrollment, sessions, shifts and checkout.
 */
const prisma = createPrisma();
const audit = new AuditService(prisma as never);
const access = new AccessService(prisma as never, {} as never);
const trust = new TerminalTrustService(access, audit, new LocalAttendanceVerifier());
const proofs = new AttendanceProofsService(prisma as never, access);
const stock = new StockService();
const loyalty = new LoyaltyService(prisma as never);
const earning = new LoyaltyEarningService(loyalty);

const sent: Array<{ to: string; message: string }> = [];
let failNext = false;
const fakeSms: LoyaltySmsSender = {
  id: "test-sms",
  async send(input) {
    if (failNext) {
      failNext = false;
      throw new Error("provider down");
    }
    sent.push(input);
    return { messageId: `msg-${sent.length}` };
  },
};
const redemption = new LoyaltyRedemptionService(prisma as never, loyalty, earning, audit, [fakeSms]);
const noSms = new LoyaltyRedemptionService(prisma as never, loyalty, earning, audit, []);
const sales = new SalesService(
  prisma as never,
  audit,
  new TaxService({ get: () => "0" } as never),
  {} as never,
  { assertCanSell: async () => undefined } as never,
  stock,
  trust,
  new OperatingHoursEvidence(),
  undefined,
  undefined,
  new TillShiftsService(prisma as never, trust, new OperatingHoursEvidence(), access, audit, {} as never),
  earning,
  redemption,
);
const tx = <T>(run: (client: Prisma.TransactionClient) => Promise<T>) => prisma.$transaction(run, { timeout: 15_000 });

let fx: TenantFixture;
let clerk: RequestUser;
let workSessionId: string;
let otherSessionId: string;
let batchId: string;

function user(userId: string): RequestUser {
  return {
    userId,
    tenantId: fx.tenantId,
    tokenVersion: 0,
    email: "test@example.test",
    fullName: "Test",
    authMethod: "bearer",
    branchRoles: [{ branchId: fx.mainBranchId, role: RoleName.cashier }],
  };
}

type Device = ReturnType<typeof terminalDevice>;

function attestation(
  challenge: TerminalEnrollmentCommand | TerminalSessionCommand,
  purpose: "enrollment" | "session",
  who: RequestUser,
): LocalAttendanceAttestation {
  const counter =
    "registerId" in challenge
      ? { registerId: challenge.registerId, tillId: challenge.tillId }
      : { registerId: challenge.session.registerId, tillId: challenge.session.tillId };
  return {
    contractVersion: 1,
    kind: "local_attendance",
    proofId: randomUUID(),
    purpose,
    identity: challenge.identity,
    actorUserId: who.userId,
    ...counter,
    payloadDigest: sha256(boundedCanonical(challenge)),
    windowsSession: { sessionId: 1, protocol: "console", remoteSession: false },
    appVersion: "0.0.1",
    observedAt: Date.now(),
  };
}

const record = (device: Device, a: LocalAttendanceAttestation, who: RequestUser) =>
  proofs.record(who, fx.mainBranchId, device.sign(a, a.identity.keyId, "attendance"));

async function enroll(owner: RequestUser) {
  const device = terminalDevice();
  const { id: registerId } = await tx((c) => trust.createCounter(c, owner, fx.mainBranchId, `Counter ${randomUUID()}`));
  const challenge = await tx((c) =>
    trust.beginEnrollment(c, owner, fx.mainBranchId, {
      registerId,
      keyId: randomUUID(),
      publicKeyHex: device.publicKeyHex,
      label: "Front desk",
    }),
  );
  const proof = await record(device, attestation(challenge, "enrollment", owner), owner);
  const identity = await tx((c) =>
    trust.finishEnrollment(c, owner, fx.mainBranchId, device.sign(challenge, challenge.identity.keyId), proof.proofId),
  );
  return { device, identity };
}

async function openSession(device: Device, identity: TerminalIdentity, who: RequestUser) {
  const challenge = await tx((c) => trust.beginSession(c, who, fx.mainBranchId, identity));
  const proof = await record(device, attestation(challenge, "session", who), who);
  return tx((c) => trust.finishSession(c, who, fx.mainBranchId, device.sign(challenge, identity.keyId), proof.proofId));
}

/** A member holding two lots: 300 points expiring in 2 months and 2,000 in 10 months. */
async function member(label: string) {
  const customer = await prisma.customer.create({
    data: { tenantId: fx.tenantId, fullName: `Member ${label}`, phone: `07${Math.floor(1e8 + Math.random() * 9e8)}` },
  });
  const tier = await prisma.loyaltyTier.findFirstOrThrow({ where: { tenantId: fx.tenantId, rank: 0 } });
  const row = await prisma.customerLoyalty.create({
    data: {
      tenantId: fx.tenantId,
      customerId: customer.id,
      enrolledBy: fx.ownerId,
      enrolledBranchId: fx.mainBranchId,
      consentText: "test consent",
      consentAt: new Date(),
      tierId: tier.id,
      tierSince: new Date(),
      tierHeldUntil: daysFromToday(365),
    },
  });
  await tx(async (c) => {
    for (const [points, days] of [
      [300, 60],
      [2000, 300],
    ] as const) {
      await loyalty.post(c, {
        tenantId: fx.tenantId,
        memberId: row.id,
        kind: LoyaltyLedgerKind.adjust,
        points,
        dedupeKey: `seed:${row.id}:${points}`,
        occurredAt: new Date(),
        expiresAt: daysFromToday(days),
        reason: "Test points",
      });
    }
  });
  return { customerId: customer.id, memberId: row.id, phone: customer.phone! };
}

/** Sends a code and returns it with the digits read off the fake text. */
async function codeFor(customerId: string, points: number, session = workSessionId) {
  const view = await redemption.requestCode(clerk, fx.mainBranchId, customerId, { points, terminalSession: session });
  const digits = /: (\d+) is your code/.exec(sent[sent.length - 1]!.message)![1]!;
  return { view, digits };
}

async function checkedCode(customerId: string, points: number) {
  const { view, digits } = await codeFor(customerId, points);
  await redemption.verifyCode(clerk, fx.mainBranchId, customerId, view.codeId, { code: digits, terminalSession: workSessionId });
  return view.codeId;
}

function sell(
  customerId: string,
  qty: number,
  payments: Array<{ method: PaymentMethod; amount: string }>,
  codeId?: string,
  session: string | null = workSessionId,
) {
  return ensureTestShift(prisma, fx.tenantId, workSessionId).then(() =>
    sales.checkout(
      fx.tenantId,
      fx.mainBranchId,
      clerk.userId,
      [],
      {
        customerId,
        items: [{ productId: fx.productId, batchId, qty, unitPrice: "1000.00" }],
        payments,
        ...(codeId ? { loyaltyRedemption: { codeId } } : {}),
      } as never,
      undefined,
      session ? { user: clerk, workSessionId: session } : undefined,
    ),
  );
}

const ownerAccess = actor("", "all", { canSelfApprove: true });
function refund(saleId: string, qty: number, refundMethod?: PaymentMethod) {
  return sales.refundSale(fx.tenantId, fx.mainBranchId, fx.ownerId, { ...ownerAccess, userId: fx.ownerId }, saleId, {
    reasonCode: "damaged",
    items: [{ productId: fx.productId, batchId, qty }],
    ...(refundMethod ? { refundMethod } : {}),
  } as never);
}

const balance = async (memberId: string) =>
  (await prisma.customerLoyalty.findUniqueOrThrow({ where: { id: memberId } })).pointsBalance;

beforeAll(async () => {
  fx = await createTenant(prisma, "loyalty-redemption");
  const owner = { ...user(fx.ownerId), branchRoles: [{ branchId: fx.mainBranchId, role: RoleName.owner }] };
  clerk = user(fx.clerkId);
  const manager = { ...user(fx.managerId), branchRoles: [{ branchId: fx.mainBranchId, role: RoleName.manager }] };
  await prisma.userBranchRole.createMany({
    data: [
      { tenantId: fx.tenantId, branchId: fx.mainBranchId, userId: fx.ownerId, role: RoleName.owner },
      { tenantId: fx.tenantId, branchId: fx.mainBranchId, userId: fx.clerkId, role: RoleName.cashier },
      { tenantId: fx.tenantId, branchId: fx.mainBranchId, userId: fx.managerId, role: RoleName.manager },
    ],
  });
  const counter = await enroll(owner);
  workSessionId = (await openSession(counter.device, counter.identity, clerk)).workSessionId;
  const second = await enroll(owner);
  otherSessionId = (await openSession(second.device, second.identity, manager)).workSessionId;

  const batch = await prisma.batch.create({
    data: {
      tenantId: fx.tenantId,
      branchId: fx.mainBranchId,
      productId: fx.productId,
      batchNo: `R-${randomUUID().slice(0, 6)}`,
      expiryDate: daysFromToday(365),
      costPrice: "10.00",
      sellingPrice: "1000.00",
      supplierId: fx.supplierId,
    },
  });
  batchId = batch.id;
  await tx((c) =>
    stock.receive(
      c,
      { tenantId: fx.tenantId, branchId: fx.mainBranchId, userId: fx.ownerId, referenceType: "adjustment", referenceId: randomUUID() },
      [{ productId: fx.productId, batchId, qty: 500, movementType: StockMovementType.opening_stock }],
    ),
  );
  await tx((c) => loyalty.ensureProgram(c, fx.tenantId, fx.ownerId));
  await prisma.loyaltyProgram.update({ where: { tenantId: fx.tenantId }, data: { enabled: true, smsProvider: "test-sms" } });
});
afterAll(async () => prisma.$disconnect());

describe("sending a code", () => {
  it("is refused until an SMS provider is set up", async () => {
    const m = await member("no-sms");
    await expect(
      noSms.requestCode(clerk, fx.mainBranchId, m.customerId, { points: 200, terminalSession: workSessionId }),
    ).rejects.toMatchObject({ response: { code: "LOYALTY_SMS_NOT_SET_UP" } });
  });

  it("works only from an open counter session", async () => {
    const m = await member("no-counter");
    await expect(redemption.requestCode(clerk, fx.mainBranchId, m.customerId, { points: 200 })).rejects.toMatchObject({
      response: { code: "LOYALTY_COUNTER_ONLY" },
    });
    // The manager's session is not the clerk's.
    await expect(
      redemption.requestCode(clerk, fx.mainBranchId, m.customerId, { points: 200, terminalSession: otherSessionId }),
    ).rejects.toMatchObject({ response: { code: "LOYALTY_COUNTER_ONLY" } });
  });

  it("texts the member's mobile and keeps only a hash of the code", async () => {
    const m = await member("send");
    const { view, digits } = await codeFor(m.customerId, 400);
    expect(sent[sent.length - 1]!.to).toBe(m.phone);
    expect(digits).toHaveLength(6);
    expect(view).toMatchObject({ points: 400, value: "400.00", verified: false, attemptsLeft: 3 });
    expect(view.sentTo).toBe(`••• ${m.phone.slice(-4)}`);
    expect(JSON.stringify(view)).not.toContain(digits);
    const row = await prisma.loyaltyRedemptionCode.findUniqueOrThrow({ where: { id: view.codeId } });
    expect(row.codeHash).toHaveLength(64);
    expect(row.codeHash).not.toContain(digits);
    expect(row.providerMessageId).toBeTruthy();
  });

  it("refuses less than the minimum or more than the balance", async () => {
    const m = await member("bounds");
    await expect(codeFor(m.customerId, 50)).rejects.toMatchObject({ response: { code: "LOYALTY_BELOW_MINIMUM" } });
    await expect(codeFor(m.customerId, 5000)).rejects.toMatchObject({ response: { code: "LOYALTY_INSUFFICIENT_POINTS" } });
  });

  it("waits a minute between codes, and a new code replaces the last one", async () => {
    const m = await member("rate");
    const first = await codeFor(m.customerId, 200);
    await expect(codeFor(m.customerId, 200)).rejects.toMatchObject({
      status: 429,
      response: { code: "LOYALTY_CODE_RATE_LIMIT" },
    });
    await prisma.loyaltyRedemptionCode.update({
      where: { id: first.view.codeId },
      data: { createdAt: new Date(Date.now() - 2 * 60_000) },
    });
    await codeFor(m.customerId, 200);
    await expect(
      redemption.verifyCode(clerk, fx.mainBranchId, m.customerId, first.view.codeId, {
        code: first.digits,
        terminalSession: workSessionId,
      }),
    ).rejects.toMatchObject({ response: { code: "LOYALTY_CODE_EXPIRED" } });
  });

  it("withdraws the code when the text can't be sent", async () => {
    const m = await member("sms-down");
    failNext = true;
    await expect(codeFor(m.customerId, 200)).rejects.toMatchObject({ response: { code: "LOYALTY_SMS_FAILED" } });
    const row = await prisma.loyaltyRedemptionCode.findFirstOrThrow({ where: { memberId: m.memberId } });
    expect(row.expiresAt.getTime()).toBeLessThanOrEqual(Date.now());
  });
});

describe("checking a code", () => {
  it("counts wrong tries and locks after the programme's limit, even for the right code", async () => {
    const m = await member("wrong");
    const { view, digits } = await codeFor(m.customerId, 200);
    const wrong = digits === "000000" ? "111111" : "000000";
    const check = (code: string) =>
      redemption.verifyCode(clerk, fx.mainBranchId, m.customerId, view.codeId, { code, terminalSession: workSessionId });
    await expect(check(wrong)).rejects.toMatchObject({ response: { code: "LOYALTY_CODE_WRONG", attemptsLeft: 2 } });
    await expect(check(wrong)).rejects.toMatchObject({ response: { code: "LOYALTY_CODE_WRONG", attemptsLeft: 1 } });
    await expect(check(wrong)).rejects.toMatchObject({ response: { code: "LOYALTY_CODE_LOCKED", attemptsLeft: 0 } });
    await expect(check(digits)).rejects.toMatchObject({ response: { code: "LOYALTY_CODE_LOCKED" } });
  });

  it("is only answered for the counter and customer it was sent for", async () => {
    const m = await member("where");
    const other = await member("where-other");
    const { view, digits } = await codeFor(m.customerId, 200);
    await expect(
      redemption.verifyCode(clerk, fx.mainBranchId, other.customerId, view.codeId, { code: digits, terminalSession: workSessionId }),
    ).rejects.toMatchObject({ response: { code: "LOYALTY_CODE_NOT_FOUND" } });
    const ok = await redemption.verifyCode(clerk, fx.mainBranchId, m.customerId, view.codeId, {
      code: ` ${digits.slice(0, 3)} ${digits.slice(3)} `,
      terminalSession: workSessionId,
    });
    expect(ok).toMatchObject({ verified: true });
    expect(ok.useBy).not.toBeNull();
  });
});

describe("paying with points", () => {
  it("spends the points with the sale, uses up the code, and earns only on the money share", async () => {
    const m = await member("pay");
    const codeId = await checkedCode(m.customerId, 500);
    const sale = await sell(
      m.customerId,
      2,
      [
        { method: PaymentMethod.loyalty_points, amount: "500.00" },
        { method: PaymentMethod.cash, amount: "1500.00" },
      ],
      codeId,
    );
    // 2,300 - 500 spent + 15 earned on the LKR 1,500 paid in cash.
    expect(await balance(m.memberId)).toBe(1815);
    const code = await prisma.loyaltyRedemptionCode.findUniqueOrThrow({ where: { id: codeId } });
    expect(code).toMatchObject({ saleId: sale!.id });
    expect(code.usedAt).not.toBeNull();
    const redeem = await prisma.loyaltyLedgerEntry.findFirstOrThrow({ where: { saleId: sale!.id, kind: LoyaltyLedgerKind.redeem } });
    expect(redeem.points).toBe(-500);
    // Oldest expiry first: all 300 of the short lot, then 200 of the long one.
    const allocations = await prisma.loyaltyPointAllocation.findMany({ where: { debitEntryId: redeem.id } });
    expect(allocations.map((a) => a.points).sort((a, b) => a - b)).toEqual([200, 300]);
    // The receipt's rewards box (phase 6) shows what was spent and earned, once the pharmacy prints points.
    expect(await earning.receiptFor(prisma as never, fx.tenantId, sale!.id)).toBeNull();
    await prisma.tenantSettings.upsert({
      where: { tenantId: fx.tenantId },
      create: { tenantId: fx.tenantId, receiptShowLoyaltyPoints: true },
      update: { receiptShowLoyaltyPoints: true },
    });
    try {
      expect(await earning.receiptFor(prisma as never, fx.tenantId, sale!.id)).toMatchObject({
        pointsUsed: 500,
        pointsEarned: 15,
        balance: 1815,
      });
    } finally {
      await prisma.tenantSettings.update({ where: { tenantId: fx.tenantId }, data: { receiptShowLoyaltyPoints: false } });
    }

    await expect(
      sell(m.customerId, 2, [
        { method: PaymentMethod.loyalty_points, amount: "500.00" },
        { method: PaymentMethod.cash, amount: "1500.00" },
      ], codeId),
    ).rejects.toMatchObject({ response: { code: "LOYALTY_CODE_USED" } });
  });

  it("refuses an unchecked code, another customer's code, another counter, or no counter", async () => {
    const m = await member("refuse");
    const other = await member("refuse-other");
    const pay = [
      { method: PaymentMethod.loyalty_points, amount: "200.00" },
      { method: PaymentMethod.cash, amount: "800.00" },
    ];
    const unchecked = await codeFor(m.customerId, 200);
    await expect(sell(m.customerId, 1, pay, unchecked.view.codeId)).rejects.toMatchObject({
      response: { code: "LOYALTY_CODE_NOT_VERIFIED" },
    });
    await redemption.verifyCode(clerk, fx.mainBranchId, m.customerId, unchecked.view.codeId, {
      code: unchecked.digits,
      terminalSession: workSessionId,
    });
    await expect(sell(other.customerId, 1, pay, unchecked.view.codeId)).rejects.toMatchObject({
      response: { code: "LOYALTY_CODE_OTHER_CUSTOMER" },
    });
    await expect(sell(m.customerId, 1, pay, unchecked.view.codeId, null)).rejects.toMatchObject({
      response: { code: "LOYALTY_COUNTER_ONLY" },
    });
    await expect(sell(m.customerId, 1, [{ method: PaymentMethod.loyalty_points, amount: "200.00" }, { method: PaymentMethod.cash, amount: "800.00" }])).rejects.toMatchObject({
      response: { code: "LOYALTY_POINTS_TENDER" },
    });
    // Nothing was spent by the refused sales.
    expect(await balance(m.memberId)).toBe(2300);
    const code = await prisma.loyaltyRedemptionCode.findUniqueOrThrow({ where: { id: unchecked.view.codeId } });
    expect(code.usedAt).toBeNull();
  });

  it("keeps to the programme's limits and whole points", async () => {
    const m = await member("limits");
    const codeId = await checkedCode(m.customerId, 1500);
    // At most half of a LKR 2,000 bill.
    await expect(
      sell(m.customerId, 2, [
        { method: PaymentMethod.loyalty_points, amount: "1500.00" },
        { method: PaymentMethod.cash, amount: "500.00" },
      ], codeId),
    ).rejects.toMatchObject({ response: { code: "LOYALTY_REDEEM_LIMIT", max: 1000 } });
    await expect(
      sell(m.customerId, 2, [
        { method: PaymentMethod.loyalty_points, amount: "200.50" },
        { method: PaymentMethod.cash, amount: "1799.50" },
      ], codeId),
    ).rejects.toMatchObject({ response: { code: "LOYALTY_POINTS_AMOUNT" } });
    expect(await balance(m.memberId)).toBe(2300);
    await sell(m.customerId, 2, [
      { method: PaymentMethod.loyalty_points, amount: "1000.00" },
      { method: PaymentMethod.cash, amount: "1000.00" },
    ], codeId);
    expect(await balance(m.memberId)).toBe(1310);
  });
});

describe("giving points back", () => {
  async function paidSale(label: string) {
    const m = await member(label);
    const codeId = await checkedCode(m.customerId, 500);
    const sale = await sell(
      m.customerId,
      2,
      [
        { method: PaymentMethod.loyalty_points, amount: "500.00" },
        { method: PaymentMethod.cash, amount: "1500.00" },
      ],
      codeId,
    );
    return { ...m, saleId: sale!.id };
  }

  it("refunds onto points first, with each lot's own expiry, and never as a chosen method", async () => {
    const s = await paidSale("refund");
    await expect(refund(s.saleId, 1, PaymentMethod.loyalty_points)).rejects.toMatchObject({
      response: { code: "LOYALTY_REFUND_METHOD" },
    });
    await refund(s.saleId, 1, PaymentMethod.cash);
    const refunded = await prisma.salePayment.findMany({
      where: { saleId: s.saleId, amount: { lt: 0 } },
      orderBy: { method: "asc" },
    });
    expect(refunded.map((p) => [p.method, p.amount.toFixed(2)]).sort()).toEqual([
      ["cash", "-500.00"],
      ["loyalty_points", "-500.00"],
    ]);
    const back = await prisma.loyaltyLedgerEntry.findMany({
      where: { saleId: s.saleId, kind: LoyaltyLedgerKind.redeem_reversal },
      orderBy: { points: "asc" },
    });
    expect(back.map((row) => row.points)).toEqual([200, 300]);
    const lots = await prisma.loyaltyLedgerEntry.findMany({ where: { id: { in: back.map((row) => row.sourceId!) } } });
    for (const row of back) {
      expect(row.expiresAt).toEqual(lots.find((lot) => lot.id === row.sourceId)!.expiresAt);
    }
    // Earned 15, then the refund took back half of that, rounded down (7).
    expect(await balance(s.memberId)).toBe(2300 + 15 - 7);

    // The rest goes back as money; no more points come back.
    await refund(s.saleId, 1);
    const total = await prisma.loyaltyLedgerEntry.aggregate({
      where: { saleId: s.saleId, kind: LoyaltyLedgerKind.redeem_reversal },
      _sum: { points: true },
    });
    expect(total._sum.points).toBe(500);
  });

  it("gives every spent point back on a void, once", async () => {
    const s = await paidSale("void");
    const owner = [{ branchId: fx.mainBranchId, role: RoleName.owner }];
    await sales.voidSale(fx.tenantId, fx.mainBranchId, fx.ownerId, owner as never, s.saleId, "test");
    expect(await balance(s.memberId)).toBe(2300);
    await tx((c) => redemption.giveBackForVoid(c, { tenantId: fx.tenantId, saleId: s.saleId, actorUserId: fx.ownerId }));
    expect(await balance(s.memberId)).toBe(2300);
  });
});
