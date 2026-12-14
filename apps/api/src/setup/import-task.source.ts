import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import type {
  ReadinessTaskContext,
  ReadinessTaskSource,
  SourcedReadinessTask,
} from "./readiness-task-source";

/**
 * OB1 C: Get started's stock stage offers bringing suppliers and customers over from another
 * system. Optional; done once the pharmacy has any, however they were added.
 */
@Injectable()
export class ImportTaskSource implements ReadinessTaskSource {
  constructor(private readonly prisma: PrismaService) {}

  async tasks({
    tenantId,
  }: ReadinessTaskContext): Promise<SourcedReadinessTask[]> {
    const [suppliers, customers] = await Promise.all([
      this.prisma.supplier.count({ where: { tenantId } }),
      this.prisma.customer.count({ where: { tenantId } }),
    ]);
    const count = (n: number) => n.toLocaleString("en-US");
    return [
      {
        key: "import_suppliers",
        title: "Add your suppliers",
        description: "Import them from a spreadsheet, or add them one by one.",
        complete: suppliers > 0,
        available: true,
        href: "/suppliers/import",
        optional: true,
        facts: suppliers
          ? [{ label: "Suppliers", value: count(suppliers), ok: true }]
          : undefined,
      },
      {
        key: "import_customers",
        title: "Add your customers",
        description:
          "Import regular customers with their phone numbers, so the counter finds them.",
        complete: customers > 0,
        available: true,
        href: "/customers/import",
        optional: true,
        facts: customers
          ? [{ label: "Customers", value: count(customers), ok: true }]
          : undefined,
      },
    ];
  }
}
