import { Injectable } from "@nestjs/common";
import {
  Prisma,
  SupplierDebitNoteStatus,
  SupplierInvoiceSource,
  SupplierInvoiceStatus,
} from "@prisma/client";
import type { OwnerPayables, OwnerPayableSupplier } from "@pharmaceylon/shared";
import {
  addDays,
  businessDateKey,
  dateKeyToUtc,
  safeTimeZone,
} from "../../common/business-date.util";
import { PrismaService } from "../../prisma/prisma.service";
import type { RequestUser } from "../../security/interfaces/authenticated-request.interface";
import { assertOwner, ownerBranches } from "../owner-scope";

const DAY_MS = 86_400_000;

function round(value: Prisma.Decimal): number {
  return Number(value.toDecimalPlaces(2));
}

/**
 * Phone plan Phase 3 item 2: what is owed to each supplier, owners only, read from the supplier
 * ledger (`purchasing/ledger`) by the same rules as the web's payables: open and part-paid
 * invoices, balance = total − paid (paid is derived from payments and applied debit notes).
 *
 * Invoices for the owner's branches and those for the whole pharmacy (no branch), or only the
 * picked branch's and the whole pharmacy's. Overdue is due before today; this week is today and
 * the six days after, pharmacy time. Paying stays on the web.
 */
@Injectable()
export class OwnerPaymentsService {
  constructor(private readonly prisma: PrismaService) {}

  async read(
    user: RequestUser,
    pickedBranchId: string | null,
    now: Date = new Date(),
  ): Promise<OwnerPayables> {
    assertOwner(user);
    const [tenant, branches] = await Promise.all([
      this.prisma.tenant.findUnique({ where: { id: user.tenantId }, select: { timezone: true } }),
      ownerBranches(this.prisma, user, pickedBranchId),
    ]);
    const todayKey = businessDateKey(safeTimeZone(tenant?.timezone), now);
    const today = dateKeyToUtc(todayKey);
    const weekEnd = addDays(today, 6);
    const branchIds = branches.map((branch) => branch.id);
    const branchNames = new Map(branches.map((branch) => [branch.id, branch.name]));

    const [invoices, credits] = await Promise.all([
      this.prisma.supplierInvoice.findMany({
        where: {
          tenantId: user.tenantId,
          status: { in: [SupplierInvoiceStatus.open, SupplierInvoiceStatus.partial] },
          OR: [{ branchId: { in: branchIds } }, { branchId: null }],
        },
        select: {
          id: true,
          invoiceNumber: true,
          source: true,
          branchId: true,
          dueDate: true,
          totalAmount: true,
          paidAmount: true,
          supplier: { select: { id: true, name: true } },
        },
        orderBy: [{ dueDate: "asc" }, { invoiceNumber: "asc" }],
      }),
      branchIds.length
        ? this.prisma.supplierDebitNote.aggregate({
            where: {
              tenantId: user.tenantId,
              branchId: { in: branchIds },
              status: SupplierDebitNoteStatus.open,
            },
            _sum: { amount: true, appliedAmount: true },
          })
        : null,
    ]);

    const totals = {
      overdue: new Prisma.Decimal(0),
      dueThisWeek: new Prisma.Decimal(0),
      later: new Prisma.Decimal(0),
    };
    const bySupplier = new Map<
      string,
      { name: string; overdue: Prisma.Decimal; week: Prisma.Decimal; later: Prisma.Decimal; invoices: OwnerPayableSupplier["invoices"] }
    >();
    for (const invoice of invoices) {
      const balance = invoice.totalAmount.minus(invoice.paidAmount);
      if (balance.lte(0)) continue;
      const due = invoice.dueDate;
      const overdueDays = Math.max(0, Math.round((today.getTime() - due.getTime()) / DAY_MS));
      let entry = bySupplier.get(invoice.supplier.id);
      if (!entry) {
        entry = {
          name: invoice.supplier.name,
          overdue: new Prisma.Decimal(0),
          week: new Prisma.Decimal(0),
          later: new Prisma.Decimal(0),
          invoices: [],
        };
        bySupplier.set(invoice.supplier.id, entry);
      }
      if (due < today) {
        entry.overdue = entry.overdue.plus(balance);
        totals.overdue = totals.overdue.plus(balance);
      } else if (due <= weekEnd) {
        entry.week = entry.week.plus(balance);
        totals.dueThisWeek = totals.dueThisWeek.plus(balance);
      } else {
        entry.later = entry.later.plus(balance);
        totals.later = totals.later.plus(balance);
      }
      entry.invoices.push({
        id: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        awaitingInvoice: invoice.source === SupplierInvoiceSource.system,
        branchName: invoice.branchId ? (branchNames.get(invoice.branchId) ?? null) : null,
        dueDate: due.toISOString().slice(0, 10),
        balance: round(balance),
        overdueDays,
      });
    }

    const suppliers: OwnerPayableSupplier[] = [...bySupplier.entries()]
      .map(([supplierId, entry]) => ({
        supplierId,
        name: entry.name,
        overdue: round(entry.overdue),
        dueThisWeek: round(entry.week),
        later: round(entry.later),
        invoices: entry.invoices,
      }))
      .sort(
        (a, b) =>
          b.overdue - a.overdue || b.dueThisWeek - a.dueThisWeek || a.name.localeCompare(b.name),
      );

    const creditsLeft = credits
      ? new Prisma.Decimal(credits._sum.amount ?? 0).minus(credits._sum.appliedAmount ?? 0)
      : new Prisma.Decimal(0);
    return {
      asOf: now.toISOString(),
      todayKey,
      weekEndKey: weekEnd.toISOString().slice(0, 10),
      totals: {
        overdue: round(totals.overdue),
        dueThisWeek: round(totals.dueThisWeek),
        later: round(totals.later),
        openCredits: round(creditsLeft),
      },
      suppliers,
    };
  }
}
