import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, SupplierInvoiceSource } from "@prisma/client";
import {
  DATA_IMPORT_UNDO_DAYS,
  normalizeSriLankaPhone,
  type DataImportCheck,
  type DataImportHistoryItem,
  type DataImportKind,
  type DataImportResult,
  type DuplicateChoice,
} from "@pharmaceylon/shared";
import { AuditService } from "../audit/audit.service";
import { LoyaltyService } from "../loyalty/loyalty.service";
import { PrismaService } from "../prisma/prisma.service";
import { parseSheet } from "../product-import/product-import-parse";
import {
  checkRows,
  type CheckedRow,
  type ExistingRecord,
} from "./import-check";
import { publicFields, resolveMapping } from "./import-fields";

export const MAX_DATA_IMPORT_ROWS = 5_000;
const DAY_MS = 86_400_000;
/** Invoice number of a supplier's opening amount owed; one per supplier. */
export const SUPPLIER_OPENING_NUMBER = "OPENING-BALANCE";

type Tx = Prisma.TransactionClient;
type Upload = { buffer: Buffer; originalname: string };

/**
 * OB1 C: supplier and customer imports. `check` reads the file and says what would be saved and
 * what needs a fix; nothing is written until `save`, which saves the rows that pass, applies the
 * person's choice for each possible duplicate, and keeps a record so the import can be undone.
 */
@Injectable()
export class DataImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly loyalty: LoyaltyService,
  ) {}

  async check(
    kind: DataImportKind,
    tenantId: string,
    file: Upload | undefined,
    mappingJson?: string,
    money: SupplierMoneyAccess = {},
  ): Promise<DataImportCheck> {
    const { headers, rows, mapping, checked } = await this.read(
      kind,
      tenantId,
      file,
      mappingJson,
    );
    assertMayRecordOwed(kind, checked, money);
    const issues = checked.flatMap((r) => [
      ...r.problems,
      ...(r.duplicate ? [r.duplicate] : []),
      ...(r.limit ? [r.limit] : []),
    ]);
    // Opening balances the rows that can be saved carry (a skipped duplicate is still counted:
    // the person decides that later, on this same screen).
    const saveable = checked.filter((r) => !r.problems.length);
    const owing = saveable.filter((r) => typeof r.values.owes === "number");
    const needFix = checked.filter((r) => r.problems.length).length;
    const duplicates = checked.filter(
      (r) => !r.problems.length && r.duplicate,
    ).length;
    return {
      kind,
      fileName: file!.originalname,
      headers,
      fields: publicFields(kind),
      mapping,
      totalRows: rows.length,
      ready: checked.length - needFix - duplicates,
      needFix,
      duplicates,
      ...(kind === "suppliers" && owing.length
        ? {
            openingOwed: owing
              .reduce(
                (sum, r) =>
                  sum.add(new Prisma.Decimal(r.values.owes as number)),
                new Prisma.Decimal(0),
              )
              .toFixed(2),
            openingOwedSuppliers: owing.length,
          }
        : {}),
      ...(kind === "customers"
        ? {
            openingOwed: owing
              .reduce(
                (sum, r) =>
                  sum.add(new Prisma.Decimal(r.values.owes as number)),
                new Prisma.Decimal(0),
              )
              .toFixed(2),
            openingOwedCustomers: owing.length,
            openingPoints: saveable.reduce(
              (sum, r) =>
                sum +
                (typeof r.values.points === "number" ? r.values.points : 0),
              0,
            ),
          }
        : {}),
      issues,
    };
  }

  async save(
    kind: DataImportKind,
    tenantId: string,
    userId: string,
    file: Upload | undefined,
    mappingJson?: string,
    decisionsJson?: string,
    keepLimitsJson?: string,
    branchId?: string | null,
    money: SupplierMoneyAccess = {},
  ): Promise<DataImportResult> {
    const { checked } = await this.read(kind, tenantId, file, mappingJson);
    assertMayRecordOwed(kind, checked, money);
    const decisions = parseDecisions(decisionsJson);
    const keepLimits = parseRows(keepLimitsJson);
    const opening = {
      owed: new Prisma.Decimal(0),
      customers: 0,
      pointsPosted: 0,
      pointsWaiting: 0,
      alreadySet: 0,
      suppliers: 0,
    };
    const openings: Array<{ row: CheckedRow; customerId: string }> = [];
    let created = 0;
    let merged = 0;
    let skipped = 0;
    const createdIds: string[] = [];
    const recordForRow = new Map<number, string>();

    const importId = await this.prisma.$transaction(
      async (tx) => {
        const codes =
          kind === "suppliers"
            ? await this.supplierCodes(tx, tenantId)
            : new Set<string>();
        for (const row of checked) {
          if (row.problems.length) {
            skipped += 1;
            continue;
          }
          const choice: DuplicateChoice = row.duplicate
            ? (decisions[row.row] ?? "merge")
            : "keep";
          if (choice === "skip") {
            skipped += 1;
            continue;
          }
          const of = row.duplicate?.duplicateOf;
          const target =
            choice === "merge"
              ? (of?.existingId ??
                (of?.row ? recordForRow.get(of.row) : undefined))
              : undefined;
          const raiseLimit = Boolean(row.limit) && !keepLimits.has(row.row);
          if (target) {
            await this.fillBlanks(kind, tx, tenantId, target, row, raiseLimit);
            recordForRow.set(row.row, target);
            merged += 1;
            openings.push({ row, customerId: target });
            continue;
          }
          const id = await this.create(
            kind,
            tx,
            tenantId,
            row,
            codes,
            Boolean(row.duplicate),
            raiseLimit,
          );
          createdIds.push(id);
          recordForRow.set(row.row, id);
          created += 1;
          openings.push({ row, customerId: id });
        }
        const record = await tx.dataImport.create({
          data: {
            tenantId,
            kind,
            fileName: file!.originalname.slice(0, 255),
            created,
            merged,
            skipped,
            createdIds,
            createdBy: userId,
          },
        });
        if (kind === "suppliers")
          await this.recordSupplierOpenings(tx, {
            tenantId,
            userId,
            branchId: branchId ?? null,
            importId: record.id,
            openings,
            totals: opening,
          });
        if (kind === "customers")
          await this.recordOpenings(tx, {
            tenantId,
            userId,
            branchId: branchId ?? null,
            importId: record.id,
            openings,
            totals: opening,
          });
        await this.audit.log(
          {
            tenantId,
            actorUserId: userId,
            eventName: `data_import.${kind}_saved`,
            entityName: "data_import",
            entityId: record.id,
            payload: {
              created,
              merged,
              skipped,
              fileName: record.fileName,
              ...(kind === "suppliers" && opening.suppliers
                ? {
                    openingOwed: opening.owed.toFixed(2),
                    openingSuppliers: opening.suppliers,
                  }
                : {}),
              ...(kind === "customers"
                ? {
                    openingOwed: opening.owed.toFixed(2),
                    openingCustomers: opening.customers,
                    openingPointsPosted: opening.pointsPosted,
                    openingPointsWaiting: opening.pointsWaiting,
                  }
                : {}),
            },
          },
          tx,
        );
        return record.id;
      },
      { timeout: 60_000 },
    );
    return {
      importId,
      created,
      merged,
      skipped,
      ...(kind === "suppliers"
        ? {
            openingOwed: opening.owed.toFixed(2),
            openingSuppliers: opening.suppliers,
            openingAlreadySet: opening.alreadySet,
          }
        : {}),
      ...(kind === "customers"
        ? {
            openingOwed: opening.owed.toFixed(2),
            openingCustomers: opening.customers,
            openingPointsPosted: opening.pointsPosted,
            openingPointsWaiting: opening.pointsWaiting,
            openingAlreadySet: opening.alreadySet,
          }
        : {}),
    };
  }

  /**
   * One opening entry per customer (D5: audited, never a made-up sale). A customer who already
   * has one keeps it: the file's figure is left out and counted, so nothing is entered twice.
   * Points post now for members and otherwise wait until the customer joins.
   */
  private async recordOpenings(
    tx: Tx,
    input: {
      tenantId: string;
      userId: string;
      branchId: string | null;
      importId: string;
      openings: Array<{ row: CheckedRow; customerId: string }>;
      totals: {
        owed: Prisma.Decimal;
        customers: number;
        pointsPosted: number;
        pointsWaiting: number;
        alreadySet: number;
      };
    },
  ) {
    const { tenantId, userId, importId, totals } = input;
    const now = new Date();
    const seen = new Set<string>();
    for (const { row, customerId } of input.openings) {
      const owes = typeof row.values.owes === "number" ? row.values.owes : 0;
      const points =
        typeof row.values.points === "number" ? row.values.points : 0;
      if (owes <= 0 && points <= 0) continue;
      const existing = seen.has(customerId)
        ? true
        : Boolean(
            await tx.customerOpeningBalance.findFirst({
              where: { tenantId, customerId },
              select: { id: true },
            }),
          );
      if (existing) {
        totals.alreadySet += 1;
        continue;
      }
      seen.add(customerId);
      const since =
        typeof row.values.owedSince === "string"
          ? new Date(row.values.owedSince)
          : now;
      const entry = await tx.customerOpeningBalance.create({
        data: {
          tenantId,
          customerId,
          branchId: input.branchId,
          amount: new Prisma.Decimal(owes),
          points,
          owedSince: since,
          importId,
          createdBy: userId,
        },
        select: { id: true },
      });
      if (owes > 0) {
        totals.owed = totals.owed.add(new Prisma.Decimal(owes));
        totals.customers += 1;
      }
      let posted = 0;
      if (points > 0) {
        posted = await this.loyalty.postOpeningPoints(tx, {
          tenantId,
          customerId,
          actorUserId: userId,
          branchId: input.branchId,
          now,
        });
        if (posted > 0) totals.pointsPosted += posted;
        else totals.pointsWaiting += points;
      }
      await this.audit.log(
        {
          tenantId,
          branchId: input.branchId,
          actorUserId: userId,
          eventName: "customer.opening_balance_recorded",
          entityName: "customer_opening_balance",
          entityId: entry.id,
          payload: {
            customerId,
            customerName: row.name,
            owes: owes.toFixed(2),
            owedSince: since.toISOString(),
            points,
            pointsPosted: posted,
            importId,
            row: row.row,
          },
        },
        tx,
      );
    }
  }

  /**
   * What the pharmacy owed each supplier when it moved across: one `opening` invoice per
   * supplier (D5: audited, never a made-up delivery), paid like any other invoice. A supplier
   * who already has one keeps it, and the file's figure is counted as left out.
   */
  private async recordSupplierOpenings(
    tx: Tx,
    input: {
      tenantId: string;
      userId: string;
      branchId: string | null;
      importId: string;
      openings: Array<{ row: CheckedRow; customerId: string }>;
      totals: { owed: Prisma.Decimal; suppliers: number; alreadySet: number };
    },
  ) {
    const { tenantId, userId, importId, totals } = input;
    const now = new Date();
    const seen = new Set<string>();
    for (const { row, customerId: supplierId } of input.openings) {
      const owes = typeof row.values.owes === "number" ? row.values.owes : 0;
      if (owes <= 0) continue;
      const existing =
        seen.has(supplierId) ||
        Boolean(
          await tx.supplierInvoice.findFirst({
            where: {
              tenantId,
              supplierId,
              source: SupplierInvoiceSource.opening,
            },
            select: { id: true },
          }),
        );
      if (existing) {
        totals.alreadySet += 1;
        continue;
      }
      seen.add(supplierId);
      const since =
        typeof row.values.owedSince === "string"
          ? new Date(row.values.owedSince)
          : now;
      const amount = new Prisma.Decimal(owes);
      const invoice = await tx.supplierInvoice.create({
        data: {
          tenantId,
          supplierId,
          branchId: input.branchId,
          invoiceNumber: SUPPLIER_OPENING_NUMBER,
          source: SupplierInvoiceSource.opening,
          invoiceDate: since,
          dueDate: since,
          subtotalAmount: amount,
          totalAmount: amount,
          notes:
            "Owed when the pharmacy moved to PharmaCeylon (supplier import)",
          createdBy: userId,
          importId,
        },
        select: { id: true },
      });
      totals.owed = totals.owed.add(amount);
      totals.suppliers += 1;
      await this.audit.log(
        {
          tenantId,
          branchId: input.branchId,
          actorUserId: userId,
          eventName: "supplier.opening_balance_recorded",
          entityName: "supplier_invoice",
          entityId: invoice.id,
          payload: {
            supplierId,
            supplierName: row.name,
            owes: owes.toFixed(2),
            owedSince: since.toISOString(),
            importId,
            row: row.row,
          },
        },
        tx,
      );
    }
  }

  async history(
    kind: DataImportKind,
    tenantId: string,
  ): Promise<DataImportHistoryItem[]> {
    const rows = await this.prisma.dataImport.findMany({
      where: { tenantId, kind },
      orderBy: { createdAt: "desc" },
      take: 20,
      include: { creator: { select: { fullName: true } } },
    });
    const now = Date.now();
    return rows.map((row) => {
      const until = row.createdAt.getTime() + DATA_IMPORT_UNDO_DAYS * DAY_MS;
      return {
        id: row.id,
        kind: row.kind as DataImportKind,
        fileName: row.fileName,
        created: row.created,
        merged: row.merged,
        skipped: row.skipped,
        createdAt: row.createdAt.toISOString(),
        createdByName: row.creator.fullName,
        undoneAt: row.undoneAt?.toISOString() ?? null,
        undoUntil:
          !row.undoneAt && row.created > 0 && until > now
            ? new Date(until).toISOString()
            : null,
      };
    });
  }

  /** Removes what an import created, within the undo window, if nothing has used it since. */
  async undo(
    kind: DataImportKind,
    tenantId: string,
    userId: string,
    importId: string,
    money: SupplierMoneyAccess = {},
  ) {
    return this.prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<
        {
          id: string;
          created_ids: unknown;
          created_at: Date;
          undone_at: Date | null;
        }[]
      >`SELECT id, created_ids, created_at, undone_at FROM data_import
          WHERE id = ${importId}::uuid AND tenant_id = ${tenantId}::uuid AND kind = ${kind} FOR UPDATE`;
      if (!row) throw new NotFoundException("Import not found");
      if (row.undone_at)
        throw new ConflictException("This import was already undone");
      if (
        Date.now() - row.created_at.getTime() >
        DATA_IMPORT_UNDO_DAYS * DAY_MS
      )
        throw new ConflictException(
          `Imports can be undone for ${DATA_IMPORT_UNDO_DAYS} days only`,
        );
      const ids = Array.isArray(row.created_ids)
        ? (row.created_ids as string[])
        : [];
      const used =
        kind === "suppliers"
          ? await this.usedSuppliers(tx, tenantId, ids)
          : await this.usedCustomers(tx, tenantId, ids);
      // Merged customers keep their records, but what this import brought them must be unused too.
      const openings =
        kind === "customers"
          ? await tx.customerOpeningBalance.findMany({
              where: { tenantId, importId },
              select: {
                id: true,
                pointsPostedAt: true,
                customer: { select: { fullName: true } },
                _count: { select: { allocations: true } },
              },
            })
          : [];
      for (const o of openings)
        if (o._count.allocations > 0 || o.pointsPostedAt)
          used.push(`${o.customer.fullName}'s opening balance`);
      const supplierOpenings =
        kind === "suppliers"
          ? await tx.supplierInvoice.findMany({
              where: { tenantId, importId },
              select: {
                id: true,
                supplier: { select: { name: true } },
                _count: { select: { paymentParts: true, debitParts: true } },
              },
            })
          : [];
      // Undoing takes amounts out of the payables ledger, so it needs the same money permission.
      if (supplierOpenings.length && !money.mayRecordSupplierMoney)
        throw new ForbiddenException(SUPPLIER_MONEY_REFUSAL);
      for (const o of supplierOpenings)
        if (o._count.paymentParts > 0 || o._count.debitParts > 0)
          used.push(`${o.supplier.name}'s opening balance`);
      if (used.length)
        throw new ConflictException(
          `Can't undo: ${used.slice(0, 3).join(", ")}${used.length > 3 ? ` and ${used.length - 3} more` : ""} already used since the import`,
        );
      if (kind === "suppliers") {
        await tx.supplierInvoice.deleteMany({ where: { tenantId, importId } });
        await tx.supplier.deleteMany({ where: { tenantId, id: { in: ids } } });
      } else {
        await tx.customerOpeningBalance.deleteMany({
          where: { tenantId, importId },
        });
        await tx.customer.deleteMany({ where: { tenantId, id: { in: ids } } });
      }
      await tx.dataImport.update({
        where: { id: importId, tenantId },
        data: { undoneAt: new Date(), undoneBy: userId },
      });
      await this.audit.log(
        {
          tenantId,
          actorUserId: userId,
          eventName: `data_import.${kind}_undone`,
          entityName: "data_import",
          entityId: importId,
          payload: {
            removed: ids.length,
            openingBalancesRemoved: openings.length + supplierOpenings.length,
          },
        },
        tx,
      );
      return { removed: ids.length };
    });
  }

  private async read(
    kind: DataImportKind,
    tenantId: string,
    file: Upload | undefined,
    mappingJson?: string,
  ) {
    if (!file?.buffer?.length)
      throw new BadRequestException("Choose a file to import");
    let sheet: ReturnType<typeof parseSheet>;
    try {
      sheet = parseSheet(file.buffer, file.originalname, { csvAsText: true });
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : "Couldn't read that file",
      );
    }
    if (sheet.rows.length === 0)
      throw new BadRequestException("The file has no rows to import");
    if (sheet.rows.length > MAX_DATA_IMPORT_ROWS)
      throw new BadRequestException(
        `Import at most ${MAX_DATA_IMPORT_ROWS.toLocaleString("en-US")} rows at a time`,
      );
    const mapping = resolveMapping(
      kind,
      sheet.headers,
      parseMapping(mappingJson),
    );
    if (!mapping.name)
      throw new BadRequestException("Choose which column holds the name");
    const existing = await this.existing(kind, tenantId);
    const checked = checkRows(kind, sheet.rows, mapping, existing);
    return { headers: sheet.headers, rows: sheet.rows, mapping, checked };
  }

  private async existing(
    kind: DataImportKind,
    tenantId: string,
  ): Promise<ExistingRecord[]> {
    const phone = (value: string | null) => {
      if (!value) return null;
      const checked = normalizeSriLankaPhone(value);
      return checked.ok ? checked.value : value;
    };
    if (kind === "suppliers") {
      const rows = await this.prisma.supplier.findMany({
        where: { tenantId },
        select: { id: true, name: true, phone: true, code: true },
      });
      return rows.map((r) => ({ ...r, phone: phone(r.phone) }));
    }
    const rows = await this.prisma.customer.findMany({
      where: { tenantId },
      select: { id: true, fullName: true, phone: true },
    });
    return rows.map((r) => ({
      id: r.id,
      name: r.fullName,
      phone: phone(r.phone),
    }));
  }

  private async create(
    kind: DataImportKind,
    tx: Tx,
    tenantId: string,
    row: CheckedRow,
    codes: Set<string>,
    keptDuplicate: boolean,
    raiseLimit = false,
  ): Promise<string> {
    const v = row.values;
    const str = (key: string) =>
      typeof v[key] === "string" ? (v[key] as string) : null;
    if (kind === "suppliers") {
      let code = str("code");
      if (!code || codes.has(code.toLowerCase()))
        code = nextSupplierCode(codes);
      codes.add(code.toLowerCase());
      const supplier = await tx.supplier.create({
        data: {
          tenantId,
          code,
          name: str("name")!,
          phone: str("phone"),
          email: str("email"),
          contactName: str("contactName"),
          addressLine: str("address"),
          city: str("city"),
          taxRegistrationNo: str("taxRegistrationNo"),
          ...(typeof v.paymentTermsDays === "number"
            ? { paymentTermsDays: v.paymentTermsDays }
            : {}),
        },
        select: { id: true },
      });
      return supplier.id;
    }
    // A kept duplicate with the same phone as a saved customer can't share it (phones are unique
    // per pharmacy), so it is saved without one and the number goes in the notes.
    const phoneTaken =
      keptDuplicate &&
      row.duplicate?.column === "Phone" &&
      Boolean(row.duplicate.duplicateOf?.existingId);
    const notes = [
      str("notes"),
      phoneTaken ? `Phone ${str("phone")} (also on another customer)` : null,
    ]
      .filter(Boolean)
      .join(" · ");
    const limit = limitFor(v, raiseLimit);
    const customer = await tx.customer.create({
      data: {
        tenantId,
        fullName: str("name")!,
        phone: phoneTaken ? null : str("phone"),
        email: str("email"),
        address: str("address")?.slice(0, 512) ?? null,
        notes: notes ? notes.slice(0, 512) : null,
        ...(limit !== null
          ? { creditAllowed: true, creditLimit: new Prisma.Decimal(limit) }
          : {}),
      },
      select: { id: true },
    });
    return customer.id;
  }

  /** Merging never overwrites: it only fills what the saved record leaves blank. */
  private async fillBlanks(
    kind: DataImportKind,
    tx: Tx,
    tenantId: string,
    id: string,
    row: CheckedRow,
    raiseLimit = false,
  ) {
    const v = row.values;
    const str = (key: string) =>
      typeof v[key] === "string" ? (v[key] as string) : null;
    if (kind === "suppliers") {
      const current = await tx.supplier.findFirst({ where: { id, tenantId } });
      if (!current) return;
      await tx.supplier.update({
        where: { id, tenantId },
        data: {
          phone: current.phone ?? str("phone"),
          email: current.email ?? str("email"),
          contactName: current.contactName ?? str("contactName"),
          addressLine: current.addressLine ?? str("address"),
          city: current.city ?? str("city"),
          taxRegistrationNo:
            current.taxRegistrationNo ?? str("taxRegistrationNo"),
        },
      });
      return;
    }
    const current = await tx.customer.findFirst({ where: { id, tenantId } });
    if (!current) return;
    const phone = current.phone ?? str("phone");
    const phoneFree =
      !current.phone && phone
        ? !(await tx.customer.findFirst({
            where: { tenantId, phone, NOT: { id } },
            select: { id: true },
          }))
        : true;
    const limit = limitFor(v, raiseLimit);
    await tx.customer.update({
      where: { id, tenantId },
      data: {
        phone: phoneFree ? phone : current.phone,
        email: current.email ?? str("email"),
        address: current.address ?? str("address")?.slice(0, 512) ?? null,
        notes: current.notes ?? str("notes")?.slice(0, 512) ?? null,
        ...(current.creditLimit === null && limit !== null
          ? { creditAllowed: true, creditLimit: new Prisma.Decimal(limit) }
          : {}),
      },
    });
  }

  private async supplierCodes(tx: Tx, tenantId: string) {
    const rows = await tx.supplier.findMany({
      where: { tenantId },
      select: { code: true },
    });
    return new Set(rows.map((r) => r.code.toLowerCase()));
  }

  private async usedSuppliers(tx: Tx, tenantId: string, ids: string[]) {
    if (!ids.length) return [];
    const rows = await tx.supplier.findMany({
      where: {
        tenantId,
        id: { in: ids },
        OR: [
          { purchaseOrders: { some: {} } },
          { goodsReturns: { some: {} } },
          // Its own opening invoice came with the import; anything else is use.
          {
            invoices: {
              some: { source: { not: SupplierInvoiceSource.opening } },
            },
          },
          { batches: { some: {} } },
          { productPrices: { some: {} } },
          { payments: { some: {} } },
          { debitNotes: { some: {} } },
        ],
      },
      select: { name: true },
    });
    return rows.map((r) => r.name);
  }

  private async usedCustomers(tx: Tx, tenantId: string, ids: string[]) {
    if (!ids.length) return [];
    const rows = await tx.customer.findMany({
      where: {
        tenantId,
        id: { in: ids },
        OR: [
          { sales: { some: {} } },
          { prescriptions: { some: {} } },
          { payments: { some: {} } },
          { loyalty: { isNot: null } },
        ],
      },
      select: { fullName: true },
    });
    return rows.map((r) => r.fullName);
  }
}

/** The row's credit limit, raised to what it owes when the person kept "Raise limit" ticked. */
function limitFor(values: CheckedRow["values"], raise: boolean): number | null {
  const limit =
    typeof values.creditLimit === "number" ? values.creditLimit : null;
  if (limit === null) return null;
  const owes = typeof values.owes === "number" ? values.owes : 0;
  return raise && owes > limit ? owes : limit;
}

/** Row numbers sent as a JSON array, e.g. the rows whose limit stays as it is. */
function parseRows(json?: string): Set<number> {
  if (!json) return new Set();
  try {
    const value = JSON.parse(json) as unknown;
    if (!Array.isArray(value)) throw new Error();
    return new Set(value.filter((n): n is number => Number.isInteger(n)));
  } catch {
    throw new BadRequestException("The credit limit choices couldn't be read");
  }
}

/** SUP-0001, SUP-0002, … the first one not taken. */
export function nextSupplierCode(taken: Set<string>): string {
  for (let n = 1; ; n += 1) {
    const code = `SUP-${String(n).padStart(4, "0")}`;
    if (!taken.has(code.toLowerCase())) return code;
  }
}

function parseMapping(
  json?: string,
): Record<string, string | null> | undefined {
  if (!json) return undefined;
  try {
    const value = JSON.parse(json) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new Error();
    return value as Record<string, string | null>;
  } catch {
    throw new BadRequestException("The column choices couldn't be read");
  }
}

function parseDecisions(json?: string): Record<number, DuplicateChoice> {
  if (!json) return {};
  try {
    const value = JSON.parse(json) as Record<string, unknown>;
    const out: Record<number, DuplicateChoice> = {};
    for (const [row, choice] of Object.entries(value)) {
      if (choice === "merge" || choice === "keep" || choice === "skip")
        out[Number(row)] = choice;
    }
    return out;
  } catch {
    throw new BadRequestException("The duplicate choices couldn't be read");
  }
}

/**
 * What the pharmacy owes a supplier becomes an invoice in the payables ledger, which is money
 * (`purchasing.invoice`), not supplier details (`suppliers.manage`). The controller works out
 * whether the caller holds it; without it the import refuses rather than quietly dropping the
 * amounts, so the person knows why.
 */
export type SupplierMoneyAccess = { mayRecordSupplierMoney?: boolean };

export const SUPPLIER_MONEY_REFUSAL =
  'Bringing across what you owe suppliers needs the "Record supplier invoices" permission. Leave the "We owe them" column unmatched, or ask an owner or manager to import this file.';

function assertMayRecordOwed(
  kind: DataImportKind,
  checked: { values: Record<string, unknown> }[],
  money: SupplierMoneyAccess,
): void {
  if (kind !== "suppliers" || money.mayRecordSupplierMoney) return;
  if (
    checked.some((r) => typeof r.values.owes === "number" && r.values.owes > 0)
  )
    throw new ForbiddenException(SUPPLIER_MONEY_REFUSAL);
}
