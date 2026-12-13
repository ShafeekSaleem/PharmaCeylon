import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import type {
  ReadinessTaskContext,
  ReadinessTaskSource,
  SourcedReadinessTask,
} from "./readiness-task-source";

const MAX_KEYS = 6;

/**
 * OB1 C4: Get started's counters stage offers choosing the branch's quick keys, with starter
 * suggestions on the settings page. Optional; done once the branch has at least one key.
 */
@Injectable()
export class QuickKeysTaskSource implements ReadinessTaskSource {
  constructor(private readonly prisma: PrismaService) {}

  async tasks({
    tenantId,
    branchId,
  }: ReadinessTaskContext): Promise<SourcedReadinessTask[]> {
    const row = await this.prisma.branchQuickKeys.findUnique({
      where: { tenantId_branchId: { tenantId, branchId } },
      select: { productIds: true },
    });
    const count = row?.productIds.length ?? 0;
    return [
      {
        key: "quick_keys",
        title: "Choose quick keys",
        description:
          "Up to six products the counters add with Ctrl + 1–6. Start from suggestions based on what this branch sells and holds.",
        complete: count > 0,
        available: true,
        href: "/settings/quick-keys",
        optional: true,
        facts: count
          ? [{ label: "Keys set", value: `${count} of ${MAX_KEYS}`, ok: true }]
          : undefined,
      },
    ];
  }
}
