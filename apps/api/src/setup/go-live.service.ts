import { ConflictException, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ModuleRef } from "@nestjs/core";
import { RoleName } from "@prisma/client";
import { businessToday, safeTimeZone } from "../common/business-date.util";
import { PrismaService } from "../prisma/prisma.service";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { PosRolloutService } from "../tenant/pos-rollout.service";
import { SetupReadinessService } from "./setup-readiness.service";

/** A counter that checked in this recently counts as online. */
export const ONLINE_WITHIN_MINUTES = 10;

export type GoLiveCheckRow = {
  key: string;
  label: string;
  /** passed, or what is wrong: missing blocks going live, warn never does. */
  status: "passed" | "missing" | "warn";
  detail: string;
  href?: string;
};

export type GoLiveReport = {
  branch: { id: string; name: string };
  state: "not_live" | "live" | "fallback";
  liveSince: string | null;
  mustPass: GoLiveCheckRow[];
  goodToHave: GoLiveCheckRow[];
  canGoLive: boolean;
  checkedAt: string;
};

const DISPENSING_ROLES: RoleName[] = [
  RoleName.pharmacist,
  RoleName.manager,
  RoleName.owner,
];

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/**
 * OB1 D3, the approved go-live board: everything is read from the system when asked, never
 * ticked by hand. "Must pass" rows block the switch; "Good to have" rows never do. The switch
 * itself is the existing owner-only desktop POS switch, which keeps its own counter checks.
 */
@Injectable()
export class GoLiveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly readiness: SetupReadinessService,
    private readonly moduleRef: ModuleRef,
    private readonly config: ConfigService,
  ) {}

  /**
   * The desktop POS switch lives in the tenant module, which already reaches this one through
   * notifications, so it is looked up when needed rather than imported (no module cycle).
   */
  private get rollout(): PosRolloutService {
    return this.moduleRef.get(PosRolloutService, { strict: false });
  }

  async report(
    user: RequestUser,
    branchId: string,
    now = new Date(),
  ): Promise<GoLiveReport> {
    const tenantId = user.tenantId;
    const [ready, rollout, branch] = await Promise.all([
      this.readiness.get(tenantId, branchId),
      this.rollout.get(user, branchId),
      this.prisma.branch.findFirstOrThrow({
        where: { id: branchId, tenantId },
        select: { id: true, name: true, timezone: true },
      }),
    ]);
    const desk = ready.desktopSetup;
    const counters = desk?.enrolledCounters ?? 0;
    const pharmacist = await this.pharmacist(
      tenantId,
      branchId,
      branch.timezone,
    );
    const opening = ready.tasks.find((t) => t.key === "opening_inventory");
    const remaining = ready.totalCount - ready.completedCount;

    const mustPass: GoLiveCheckRow[] = [
      {
        key: "setup_steps",
        label: "Every setup step is done",
        status: ready.readyForSales ? "passed" : "missing",
        detail: ready.readyForSales
          ? `${ready.completedCount} of ${ready.totalCount} required steps, checked just now`
          : `${plural(remaining, "required step")} still to do`,
        href: ready.readyForSales ? undefined : "/get-started",
      },
      ...(opening
        ? [
            {
              key: "opening_stock",
              label: "Opening stock confirmed",
              status: opening.complete
                ? ("passed" as const)
                : ("missing" as const),
              detail: opening.complete
                ? "Confirmed on Get started"
                : "Confirm what is on your shelves before the first sale",
              href: opening.complete ? undefined : opening.href,
            },
          ]
        : []),
      {
        key: "counter_enrolled",
        label: "A counter is enrolled",
        status: counters > 0 ? "passed" : "missing",
        detail:
          counters > 0
            ? `${plural(counters, "counter")} enrolled`
            : "Enroll a computer with a counter code",
        href: counters > 0 ? undefined : "/settings/counters",
      },
      {
        key: "test_receipt",
        label: "Test receipt printed",
        status: desk?.testReceipt ? "passed" : "missing",
        detail: desk?.testReceipt
          ? "A counter printed a test receipt and someone confirmed it"
          : "Print one from the counter's first-run test",
      },
      {
        key: "staff_prepared",
        label: "Staff ready",
        status: desk?.staffPrepared ? "passed" : "missing",
        detail: desk?.staffPrepared
          ? "Someone with a PIN is prepared on a counter"
          : "Sign someone in at a counter so they can use their PIN there",
        href: desk?.staffPrepared ? undefined : "/users",
      },
      {
        key: "pharmacist",
        label: "Registered pharmacist",
        status: pharmacist ? "passed" : "missing",
        detail: pharmacist
          ? `${pharmacist.name} · SLMC ${pharmacist.slmc} valid to ${pharmacist.validTo}`
          : "Record the SLMC registration of someone who dispenses at this branch",
        href: pharmacist ? undefined : "/users/registrations",
      },
    ];

    const since = new Date(now.getTime() - ONLINE_WITHIN_MINUTES * 60_000);
    const online = await this.prisma.terminalCheckIn.count({
      where: { tenantId, branchId, lastSeenAt: { gte: since } },
    });
    const emailOn =
      (
        this.config.get<string>("EMAIL_DELIVERY_MODE") ?? "console"
      ).toLowerCase() === "resend";
    const goodToHave: GoLiveCheckRow[] = [
      {
        key: "counters_online",
        label: "Counters online",
        status: counters > 0 && online >= counters ? "passed" : "warn",
        detail:
          counters === 0
            ? "No counter is enrolled yet"
            : `${online} of ${plural(counters, "counter")} heard from in the last ${ONLINE_WITHIN_MINUTES} minutes. Counters check in while someone is signed in.`,
        href: "/settings/counters",
      },
      {
        key: "offline_counter",
        label: "Offline counter chosen",
        status: desk?.offlineCounterChosen ? "passed" : "warn",
        detail: desk?.offlineCounterChosen
          ? "A counter can keep selling if the internet drops"
          : "Without one, no counter can sell while the internet is down",
        href: "/settings/offline-selling",
      },
      {
        key: "email",
        label: emailOn ? "Email is set up" : "Email is not set up",
        status: emailOn ? "passed" : "warn",
        detail: emailOn
          ? "Alerts and invites can go out by email"
          : "Alerts and invites stay in the app until your PharmaCeylon contact turns email on",
      },
    ];

    const blocked = mustPass.some((row) => row.status !== "passed");
    return {
      branch: { id: branch.id, name: branch.name },
      state: rollout.state,
      liveSince: rollout.liveSince,
      mustPass,
      goodToHave,
      canGoLive: rollout.state === "not_live" && !blocked && rollout.canGoLive,
      checkedAt: now.toISOString(),
    };
  }

  /** Re-checks everything, then throws the switch. Owners only, through the rollout service. */
  async goLive(user: RequestUser, branchId: string): Promise<GoLiveReport> {
    const before = await this.report(user, branchId);
    if (before.state !== "not_live")
      throw new ConflictException(`${before.branch.name} is already live.`);
    if (!before.canGoLive)
      throw new ConflictException({
        message: `${before.branch.name} can't go live until every "Must pass" check passes.`,
        report: before,
      });
    await this.rollout.goLive(user, branchId);
    return this.report(user, branchId);
  }

  /** Someone who may dispense here with a current, unrevoked SLMC registration. */
  private async pharmacist(
    tenantId: string,
    branchId: string,
    timeZone: string,
  ) {
    const today = businessToday(safeTimeZone(timeZone));
    const row = await this.prisma.pharmacistRegistration.findFirst({
      where: {
        tenantId,
        revokedAt: null,
        expiresOn: { gte: today },
        membership: {
          isActive: true,
          user: {
            isActive: true,
            userBranchRoles: {
              some: { tenantId, branchId, role: { in: DISPENSING_ROLES } },
            },
          },
        },
      },
      orderBy: { expiresOn: "desc" },
      select: {
        slmcNumber: true,
        expiresOn: true,
        membership: { select: { user: { select: { fullName: true } } } },
      },
    });
    if (!row) return null;
    return {
      name: row.membership.user.fullName,
      // Stored numbers sometimes already start with "SLMC"; the row says it once.
      slmc: row.slmcNumber.replace(/^SLMC[\s-]*/i, ""),
      validTo: String(row.expiresOn.getUTCFullYear()),
    };
  }
}
