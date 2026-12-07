import { Controller, Get, Query } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { CurrentUser } from "../security/decorators/current-user.decorator";
import { RequirePermission } from "../security/decorators/require-permission.decorator";
import { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { PrismaService } from "../prisma/prisma.service";
import { CRITICAL_AUDIT_EVENT_NAMES, eventNamePrefixesForModule, isCriticalAuditEvent } from "./audit-taxonomy";
import { resolveAuditEntityLabels } from "./audit-entity-labels";
import { auditProvenance, provenanceFilters, type AuditProvenance } from "./audit-provenance";

@Controller("audit/events")
export class AuditEventsController {
  constructor(private readonly prisma: PrismaService) {}

  @RequirePermission("audit.view")
  @Get()
  async list(
    @CurrentUser() user: RequestUser,
    @Query("take") take?: string,
    @Query("skip") skip?: string,
    @Query("branchId") branchId?: string,
    @Query("entityName") entityName?: string,
    @Query("entityId") entityId?: string,
    @Query("module") moduleKey?: string,
    @Query("action") action?: string,
    @Query("actorUserId") actorUserId?: string,
    @Query("severity") severity?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("q") q?: string,
    // W10 #72: counter, shift, command and person (requester, approver, executor or actor).
    @Query("terminalId") terminalId?: string,
    @Query("shiftId") shiftId?: string,
    @Query("commandId") commandId?: string,
    @Query("personUserId") personUserId?: string,
  ) {
    const takeN = Math.min(Math.max(take ? Number(take) : 25, 1), 100);
    const skipN = Math.max(skip ? Number(skip) : 0, 0);

    const and: Prisma.AuditEventWhereInput[] = [];

    const prefixes = moduleKey ? eventNamePrefixesForModule(moduleKey) : null;
    if (prefixes) {
      and.push({ OR: prefixes.map((p) => ({ eventName: { startsWith: `${p}.` } })) });
    }
    if (action) {
      and.push({ eventName: { contains: action, mode: "insensitive" } });
    }
    if (severity === "critical") {
      and.push({ eventName: { in: Array.from(CRITICAL_AUDIT_EVENT_NAMES) } });
    }
    if (q) {
      and.push({
        OR: [
          { eventName: { contains: q, mode: "insensitive" } },
          { entityName: { contains: q, mode: "insensitive" } },
          { actor: { fullName: { contains: q, mode: "insensitive" } } },
          { actor: { email: { contains: q, mode: "insensitive" } } },
        ],
      });
    }

    and.push(...provenanceFilters({ terminalId, shiftId, commandId, personUserId }));

    const where: Prisma.AuditEventWhereInput = {
      tenantId: user.tenantId,
      ...(branchId ? { branchId } : {}),
      ...(entityName ? { entityName } : {}),
      ...(entityId ? { entityId } : {}),
      ...(actorUserId ? { actorUserId } : {}),
      ...(from || to
        ? {
            createdAt: {
              ...(from ? { gte: new Date(from) } : {}),
              ...(to ? { lte: new Date(to) } : {}),
            },
          }
        : {}),
      ...(and.length ? { AND: and } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.auditEvent.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: skipN,
        take: takeN,
        include: {
          actor: { select: { id: true, fullName: true, email: true } },
          branch: { select: { id: true, name: true } },
        },
      }),
      this.prisma.auditEvent.count({ where }),
    ]);

    const labels = await resolveAuditEntityLabels(this.prisma, user.tenantId, items);
    const provenance = items.map((e) => auditProvenance(e));
    const names = await this.provenanceNames(user.tenantId, provenance);

    return {
      items: items.map((e, i) => ({
        ...e,
        critical: isCriticalAuditEvent(e.eventName),
        entityLabel: labels.get(`${e.entityName}:${e.entityId}`) ?? null,
        provenance: this.describe(provenance[i]!, names),
      })),
      total,
      take: takeN,
      skip: skipN,
    };
  }

  /** Counter labels, shift numbers and people's names for the provenance columns, in 3 reads. */
  private async provenanceNames(tenantId: string, rows: AuditProvenance[]) {
    const ids = (pick: (p: AuditProvenance) => Array<string | null>) =>
      Array.from(new Set(rows.flatMap(pick).filter((id): id is string => !!id && UUID.test(id))));
    const terminalIds = ids((p) => [p.terminalId]);
    const enrollmentIds = ids((p) => (p.terminalId ? [] : [p.enrollmentId]));
    const shiftIds = ids((p) => [p.shiftId]);
    const userIds = ids((p) => [p.requestedByUserId, p.approvedByUserId, p.executedByUserId]);
    const [terminals, enrollments, shifts, users] = await Promise.all([
      terminalIds.length
        ? this.prisma.operationalTerminal.findMany({
            where: { tenantId, id: { in: terminalIds } },
            select: { id: true, label: true },
          })
        : [],
      enrollmentIds.length
        ? this.prisma.terminalEnrollment.findMany({
            where: { tenantId, id: { in: enrollmentIds } },
            select: { id: true, terminal: { select: { id: true, label: true } } },
          })
        : [],
      shiftIds.length
        ? this.prisma.tillShift.findMany({
            where: { tenantId, id: { in: shiftIds } },
            select: { id: true, shiftNumber: true },
          })
        : [],
      userIds.length
        ? this.prisma.appUser.findMany({
            where: { id: { in: userIds }, tenantMemberships: { some: { tenantId } } },
            select: { id: true, fullName: true },
          })
        : [],
    ]);
    return {
      terminal: new Map(terminals.map((t) => [t.id, t.label])),
      enrollment: new Map(enrollments.map((e) => [e.id, e.terminal])),
      shift: new Map(shifts.map((s) => [s.id, s.shiftNumber])),
      user: new Map(users.map((u) => [u.id, u.fullName])),
    };
  }

  private describe(
    p: AuditProvenance,
    names: Awaited<ReturnType<AuditEventsController["provenanceNames"]>>,
  ) {
    const viaEnrollment = p.enrollmentId ? names.enrollment.get(p.enrollmentId) : undefined;
    const terminalId = p.terminalId ?? viaEnrollment?.id ?? null;
    const person = (id: string | null) => (id ? { id, name: names.user.get(id) ?? null } : null);
    return {
      terminal: terminalId
        ? { id: terminalId, label: names.terminal.get(terminalId) ?? viaEnrollment?.label ?? null }
        : null,
      enrollmentId: p.enrollmentId,
      shift: p.shiftId ? { id: p.shiftId, number: names.shift.get(p.shiftId) ?? null } : null,
      commandId: p.commandId,
      requestedBy: person(p.requestedByUserId),
      approvedBy: person(p.approvedByUserId),
      executedBy: person(p.executedByUserId),
    };
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
