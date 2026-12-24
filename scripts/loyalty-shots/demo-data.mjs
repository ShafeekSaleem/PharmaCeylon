// Temporary: made-up loyalty members on the seeded demo pharmacy, in a throwaway database.
// Points, tiers and history come from the app's own services, run at past dates.
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { writeFileSync } from "node:fs";

if (process.env.SHOTS_ACK !== "ephemeral-database") throw new Error("throwaway database only");
const api = resolve(import.meta.dirname, "../../apps/api");
process.chdir(api);
Object.assign(process.env, {
  JWT_ACCESS_SECRET: randomUUID(), JWT_REFRESH_SECRET: randomUUID(), JWT_ONBOARDING_SECRET: randomUUID(),
  EMAIL_DELIVERY_MODE: "console", WEB_ORIGINS: "http://localhost:3000", COOKIE_SECURE: "false",
});
const require = createRequire(resolve(api, "package.json"));
const { NestFactory } = require("@nestjs/core");
const { AppModule } = require(resolve(api, "dist/src/app.module.js"));
const { PrismaService } = require(resolve(api, "dist/src/prisma/prisma.service.js"));
const { LoyaltyMembersService } = require(resolve(api, "dist/src/loyalty/loyalty-members.service.js"));
const { LoyaltyEarningService } = require(resolve(api, "dist/src/loyalty/loyalty-earning.service.js"));
const { LoyaltyService } = require(resolve(api, "dist/src/loyalty/loyalty.service.js"));
const { LOYALTY_CONSENT_TEXT } = require("@pharmaceylon/shared");

const app = await NestFactory.createApplicationContext(AppModule, { logger: ["error", "warn"] });
const get = (t) => app.get(t, { strict: false });
const prisma = get(PrismaService);
const members = get(LoyaltyMembersService);
const earning = get(LoyaltyEarningService);
const loyalty = get(LoyaltyService);

const DAY = 86_400_000;
const now = new Date();
const ago = (days) => new Date(now.getTime() - days * DAY);
const ownerRow = await prisma.appUser.findFirstOrThrow({ where: { email: "owner@pharmaceylon.demo" } });
const tenantId = ownerRow.tenantId;
const roles = await prisma.userBranchRole.findMany({ where: { userId: ownerRow.id } });
const owner = {
  userId: ownerRow.id, tenantId, email: ownerRow.email, fullName: ownerRow.fullName,
  branchRoles: roles.map((r) => ({ branchId: r.branchId, role: r.role, roleId: r.roleId })), authMethod: "bearer",
};
const branches = await prisma.branch.findMany({ where: { tenantId }, orderBy: { code: "asc" } });
const main = branches.find((b) => b.code === "MAIN") ?? branches[0];

// The programme on, everything else at the app's own starting values.
const s = await members.getSettings(tenantId);
await members.saveSettings(owner, {
  enabled: true, pointsPerSpendUnit: s.pointsPerSpendUnit, spendUnit: Number(s.spendUnit), pointValue: Number(s.pointValue),
  expiryMonths: s.expiryMonths, minRedeemPoints: s.minRedeemPoints, maxRedeemPercent: s.maxRedeemPercent,
  earnRetail: s.earnRetail, earnOtc: s.earnOtc, earnPrescriptionOnly: s.earnPrescriptionOnly, earnControlled: s.earnControlled,
  creditEarnsWhenPaid: s.creditEarnsWhenPaid, smsCodeLength: s.smsCodeLength, smsCodeTtlSeconds: s.smsCodeTtlSeconds,
  smsCodeMaxAttempts: s.smsCodeMaxAttempts,
  tiers: s.tiers.map((t) => ({
    name: t.name, qualifyingSpend: Number(t.qualifyingSpend), minVisits: t.minVisits, earnMultiplier: Number(t.earnMultiplier),
    memberDiscountPercent: Number(t.memberDiscountPercent), freeDelivery: t.freeDelivery, priority: t.priority,
  })),
});
await prisma.tenantSettings.updateMany({ where: { tenantId }, data: { receiptShowLoyaltyPoints: true } });

// name, spend to reach, joined days ago, last visit no later than (days ago), points used now and then
const PLAN = [
  ["Dilani Gunasekara", 216_000, 330, 0, true],
  ["Ruwan Silva", 92_000, 345, 0, true],
  ["Nadeesha Fernando", 81_000, 230, 0, true],
  ["Kasun Abeywardena", 78_000, 200, 2, false],
  ["Ashan Mendis", 71_000, 210, 1, true],
  ["Malsha Perera", 38_000, 180, 3, false],
  ["Nimali Ratnayake", 31_000, 150, 0, false],
  ["Chaminda Weerasinghe", 28_000, 190, 95, false],
  ["Ishara Fonseka", 23_500, 120, 1, false],
  ["Amaya Dias", 9_000, 90, 4, false],
  ["Nuwan Kariyawasam", 6_500, 60, 6, false],
  ["Imran Mohamed", 4_000, 18, 2, false],
  ["Heshan Bandara", 3_000, 220, 110, false],
];
const pool = await prisma.$queryRaw`
  SELECT s.id, s.sold_at AS "soldAt", s.branch_id AS "branchId" FROM sale s
   WHERE s.tenant_id = ${tenantId}::uuid AND s.customer_id IS NULL AND s.status = 'posted'
     AND s.sold_at > ${ago(235)} AND s.sold_at < ${now}
     AND NOT EXISTS (SELECT 1 FROM sale_payment p WHERE p.sale_id = s.id AND p.method = 'credit')
   ORDER BY s.grand_total DESC LIMIT 2600`;
for (const sale of pool) sale.eligible = (await earning.eligibleCentsForSale(prisma, tenantId, sale.id)) / 100;
const usable = pool.filter((x) => x.eligible > 150);
console.log("sales to share out", usable.length, "eligible total", usable.reduce((a, x) => a + x.eligible, 0));
let seed = 7;
const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
usable.forEach((x) => (x.k = rand()));
usable.sort((a, b) => a.k - b.k);

const customers = new Map((await prisma.customer.findMany({ where: { tenantId } })).map((c) => [c.fullName, c]));
const mine = new Map();
for (const [name, target, , quiet] of PLAN) {
  const c = customers.get(name);
  let sum = 0;
  const list = [];
  for (const sale of usable) {
    if (sum >= target) break;
    if (sale.taken || sale.soldAt > ago(quiet)) continue;
    if (target < 40_000 && sale.eligible > target / 4) continue;
    sale.taken = true;
    sum += sale.eligible;
    list.push(sale);
  }
  await prisma.sale.updateMany({ where: { id: { in: list.map((x) => x.id) } }, data: { customerId: c.id } });
  mine.set(c.id, list);
  console.log(name, "sales", list.length, "eligible", Math.round(sum));
}

// Join, then every sale in the order it happened.
const events = [];
for (const [name, , joined, , uses] of PLAN) {
  const c = customers.get(name);
  events.push({ at: ago(joined), run: () => members.enrol(owner, c.id, { consentText: LOYALTY_CONSENT_TEXT, branchId: branches[Math.floor(rand() * branches.length)].id }, ago(joined)) });
  if (joined > 340)
    events.push({ at: new Date(ago(joined).getTime() + 3_600_000), run: () => members.adjust(owner, c.id, { points: 150, reason: "Welcome points from the old card", requestId: randomUUID() }, new Date(ago(joined).getTime() + 3_600_000)) });
  mine.get(c.id).forEach((sale, i) => {
    if (sale.soldAt < ago(joined)) return;
    events.push({
      at: sale.soldAt,
      run: async () => {
        await prisma.$transaction(async (tx) => {
          const r = await earning.earnForSale(tx, { tenantId, saleId: sale.id, actorUserId: owner.userId, now: sale.soldAt });
          if (uses && r && i % 6 === 5 && r.balance >= 300)
            await loyalty.post(tx, {
              tenantId, memberId: r.memberId, kind: "redeem", points: -200, dedupeKey: `demo-redeem:${sale.id}`,
              occurredAt: sale.soldAt, saleId: sale.id, branchId: sale.branchId, actorUserId: owner.userId,
            });
        });
      },
    });
  });
}
events.sort((a, b) => a.at - b.at);
for (const e of events) await e.run();
await members.adjust(owner, customers.get("Ruwan Silva").id, { points: 50, reason: "Points missed on a phone order", requestId: randomUUID() }, ago(9));

// Credit for the customer whose page is shown.
await prisma.customer.update({ where: { id: customers.get("Ruwan Silva").id }, data: { creditAllowed: true, creditLimit: 25_000 } });

for (const [name] of PLAN) {
  const { member } = await members.forCustomer(tenantId, customers.get(name).id);
  console.log(name, member?.tier?.name, "balance", member?.pointsBalance);
}
writeFileSync(resolve(import.meta.dirname, "ids.json"), JSON.stringify({
  member: customers.get("Ruwan Silva").id, visitor: customers.get("Tharindu Jayasinghe").id, branch: main.id,
}));
await app.close().catch(() => {});
process.exit(0);
