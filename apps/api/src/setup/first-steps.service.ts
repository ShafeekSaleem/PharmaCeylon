import { BadRequestException, Injectable } from "@nestjs/common";
import { Prisma, RoleName } from "@prisma/client";
import {
  formatDisplayDate,
  parseFirstStepsRecord,
  type FirstStep,
  type FirstStepsRole,
  type FirstStepsView,
} from "@pharmaceylon/shared";
import { businessToday } from "../common/business-date.util";
import { PrismaService } from "../prisma/prisma.service";
import { counterEvidence } from "../terminals/counter-evidence";

/** How long after joining the list is offered. */
export const FIRST_STEPS_DAYS = 30;

/** Steps done by opening them, per role. Anything else is refused by `markSeen`. */
const SEEN_KEYS = new Set([
  "approvals",
  "prescriptions",
  "purchasing",
  "stocktakes",
  "help",
]);

const ROLE_ORDER: FirstStepsRole[] = [
  "manager",
  "pharmacist",
  "inventory_clerk",
  "cashier",
];
const ROLE_LABELS: Record<FirstStepsRole, string> = {
  manager: "Manager",
  pharmacist: "Pharmacist",
  inventory_clerk: "Inventory clerk",
  cashier: "Cashier",
};

type Draft = Omit<FirstStep, "state"> & { done: boolean };

/**
 * OB1 B5, the approved "First steps by role" board. Owners keep Get started; everyone else gets
 * a short list for their main role at the selected branch, until they finish or hide it.
 */
@Injectable()
export class FirstStepsService {
  constructor(private readonly prisma: PrismaService) {}

  async get(
    tenantId: string,
    branchId: string,
    userId: string,
  ): Promise<FirstStepsView | null> {
    const [roles, membership, branch, user] = await Promise.all([
      this.prisma.userBranchRole.findMany({
        where: { tenantId, branchId, userId },
        select: { role: true },
      }),
      this.prisma.tenantMembership.findUnique({
        where: { tenantId_userId: { tenantId, userId } },
        select: { firstSteps: true, joinedAt: true },
      }),
      this.prisma.branch.findFirst({
        where: { id: branchId, tenantId },
        select: {
          name: true,
          timezone: true,
          plannedCounterCount: true,
          openingStockConfirmedAt: true,
        },
      }),
      this.prisma.appUser.findUnique({
        where: { id: userId },
        select: { fullName: true },
      }),
    ]);
    if (!branch || !user || !membership) return null;
    // New people only: staff who have worked here for a while don't need a first week.
    if (
      Date.now() - membership.joinedAt.getTime() >
      FIRST_STEPS_DAYS * 86_400_000
    )
      return null;
    const held = new Set(roles.map((r) => r.role));
    if (held.has(RoleName.owner)) return null;
    const role = ROLE_ORDER.find((r) => held.has(r as RoleName));
    if (!role) return null;

    const record = parseFirstStepsRecord(membership.firstSteps);
    const seen = new Set(record.seen ?? []);
    const firstName = user.fullName.trim().split(/\s+/)[0] || user.fullName;
    const where = branch.name;
    const ready = await this.counterReady(tenantId, branchId, userId);

    let steps: Draft[];
    let title: string;
    let place: string;
    let footnote: string;
    if (role === "manager") {
      const [enrolled, slots] = await Promise.all([
        this.prisma.terminalEnrollment.count({
          where: {
            tenantId,
            branchId,
            revokedAt: null,
            terminal: { retiredAt: null },
          },
        }),
        this.prisma.terminalCounter.count({
          where: { tenantId, branchId, isActive: true },
        }),
      ]);
      const planned = Math.max(branch.plannedCounterCount ?? 1, slots, 1);
      title = `${firstName}, here is your first week`;
      place = `Web · ${where}`;
      footnote = "Shown on your dashboard until done. Hide it any time.";
      steps = [
        step(
          "password",
          "Set your password",
          "Done when you accepted the invite",
          true,
        ),
        step(
          "counters",
          `Enroll the counters at ${where}`,
          `${Math.min(enrolled, planned)} of ${planned} ready · needs you at each computer`,
          enrolled >= planned,
          { label: "Start", href: "/settings/counters" },
        ),
        step(
          "opening_stock",
          "Check opening stock against the shelves",
          "Spot-check your fast movers",
          branch.openingStockConfirmedAt !== null,
          { label: "Open", href: "/inventory" },
        ),
        seenStep(
          seen,
          "approvals",
          "Learn approvals",
          "Refunds, price changes and orders that wait for you",
          {
            label: "Show me",
            href: "/dashboard?filter=approvals",
          },
        ),
      ];
    } else if (role === "pharmacist") {
      const today = businessToday(branch.timezone);
      const registration = await this.prisma.pharmacistRegistration.findFirst({
        where: { tenantId, userId, revokedAt: null, expiresOn: { gte: today } },
        orderBy: { expiresOn: "desc" },
        select: { slmcNumber: true, expiresOn: true },
      });
      title = `${firstName}, before your first shift`;
      place = `Web and counter · ${where}`;
      footnote =
        "Prescription and controlled sales need a current SLMC registration on record.";
      steps = [
        step(
          "slmc",
          registration ? "SLMC registration checked" : "SLMC registration",
          registration
            ? `${registration.slmcNumber} · valid to ${formatDisplayDate(registration.expiresOn, { timeZone: "UTC" })}`
            : "Ask the owner to record your SLMC number and its expiry",
          registration !== null,
        ),
        step(
          "pin",
          "Set your counter PIN",
          "Sign in once on any enrolled counter while it is online",
          ready,
        ),
        seenStep(
          seen,
          "prescriptions",
          "See the prescriptions queue",
          "Where checks and repeat fills wait",
          {
            label: "Open",
            href: "/prescriptions",
          },
        ),
      ];
    } else if (role === "inventory_clerk") {
      title = `${firstName}, your first week`;
      place = `Web · ${where}`;
      footnote = "Shown on your dashboard until done. Hide it any time.";
      steps = [
        step(
          "password",
          "Set your password",
          "Done when you accepted the invite",
          true,
        ),
        step(
          "opening_stock",
          "Check opening stock against the shelves",
          "Spot-check your fast movers",
          branch.openingStockConfirmedAt !== null,
          { label: "Open", href: "/inventory" },
        ),
        seenStep(
          seen,
          "purchasing",
          "Learn how deliveries come in",
          "Orders, deliveries and what is still owed",
          {
            label: "Show me",
            href: "/purchasing",
          },
        ),
        seenStep(
          seen,
          "stocktakes",
          "See how a stocktake works",
          "Counts, differences and who approves them",
          {
            label: "Open",
            href: "/stocktakes",
          },
        ),
      ];
    } else {
      title = `${firstName}, at the counter`;
      place = `Desktop · ${where}`;
      footnote =
        "Cashiers sell at the counter. This list also shows there after the first sign-in.";
      steps = [
        step(
          "pin",
          "Sign in and choose your PIN",
          "Your manager is there for the first sign-in",
          ready,
        ),
        seenStep(
          seen,
          "help",
          "Know where to ask for help",
          "Press F1 on any counter screen",
          null,
        ),
      ];
    }

    let nowGiven = false;
    const finished: FirstStep[] = steps.map(({ done, ...rest }) => {
      if (done) return { ...rest, state: "done" };
      if (!nowGiven) {
        nowGiven = true;
        return { ...rest, state: "now" };
      }
      return { ...rest, state: "todo" };
    });
    return {
      role,
      roleLabel: ROLE_LABELS[role],
      title,
      where: place,
      steps: finished,
      footnote,
      hidden: Boolean(record.hiddenAt),
      complete: finished.every((s) => s.state === "done"),
    };
  }

  async markSeen(
    tenantId: string,
    branchId: string,
    userId: string,
    key: string,
  ) {
    if (!SEEN_KEYS.has(key)) throw new BadRequestException("Unknown step");
    await this.update(tenantId, userId, (record) => ({
      ...record,
      seen: [...new Set([...(record.seen ?? []), key])],
    }));
    return this.get(tenantId, branchId, userId);
  }

  async setHidden(
    tenantId: string,
    branchId: string,
    userId: string,
    hidden: boolean,
  ) {
    await this.update(tenantId, userId, (record) => {
      const next = { ...record };
      if (hidden) next.hiddenAt = new Date().toISOString();
      else delete next.hiddenAt;
      return next;
    });
    return this.get(tenantId, branchId, userId);
  }

  private async update(
    tenantId: string,
    userId: string,
    change: (
      record: ReturnType<typeof parseFirstStepsRecord>,
    ) => ReturnType<typeof parseFirstStepsRecord>,
  ) {
    await this.prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ first_steps: unknown }[]>`
        SELECT first_steps FROM tenant_membership
         WHERE tenant_id = ${tenantId}::uuid AND user_id = ${userId}::uuid FOR UPDATE`;
      if (!row)
        throw new BadRequestException("You are not a member of this pharmacy");
      await tx.tenantMembership.update({
        where: { tenantId_userId: { tenantId, userId } },
        data: {
          firstSteps: change(
            parseFirstStepsRecord(row.first_steps),
          ) as Prisma.InputJsonValue,
        },
      });
    });
  }

  private async counterReady(
    tenantId: string,
    branchId: string,
    userId: string,
  ) {
    const evidence = await counterEvidence(this.prisma, tenantId, branchId);
    return evidence.preparedStaffIds.includes(userId);
  }
}

function step(
  key: string,
  title: string,
  detail: string,
  done: boolean,
  action: FirstStep["action"] = null,
): Draft {
  return { key, title, detail, done, action, seenCounts: false };
}

function seenStep(
  seen: Set<string>,
  key: string,
  title: string,
  detail: string,
  action: FirstStep["action"],
): Draft {
  return { key, title, detail, done: seen.has(key), action, seenCounts: true };
}
