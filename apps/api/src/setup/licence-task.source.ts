import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import type {
  ReadinessTaskContext,
  ReadinessTaskSource,
  SourcedReadinessTask,
} from "./readiness-task-source";

/** Days before expiry when the licence fact turns to a warning. */
export const LICENCE_WARNING_DAYS = 60;

/**
 * OB1 A3, the first task added through a source: the branch's NMRA licence and responsible
 * pharmacist. Optional for selling (the wizard lets an owner leave it blank), checked at go-live,
 * and needed before prescription and controlled sales once MC1 lands.
 */
@Injectable()
export class LicenceTaskSource implements ReadinessTaskSource {
  constructor(private readonly prisma: PrismaService) {}

  async tasks({
    tenantId,
    branchId,
  }: ReadinessTaskContext): Promise<SourcedReadinessTask[]> {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, tenantId },
      select: {
        pharmacyLicenceNo: true,
        pharmacyLicenceExpiry: true,
        responsiblePharmacist: true,
        pharmacistSlmcNo: true,
      },
    });
    if (!branch) return [];
    return [licenceTask(branch, new Date())];
  }
}

export function licenceTask(
  branch: {
    pharmacyLicenceNo: string | null;
    pharmacyLicenceExpiry: Date | null;
    responsiblePharmacist: string | null;
    pharmacistSlmcNo: string | null;
  },
  now: Date,
): SourcedReadinessTask {
  const licence = branch.pharmacyLicenceNo?.trim();
  const pharmacist = branch.responsiblePharmacist?.trim();
  const slmc = branch.pharmacistSlmcNo?.trim();
  const expiry = branch.pharmacyLicenceExpiry;
  const daysLeft = expiry
    ? Math.floor((expiry.getTime() - now.getTime()) / 86_400_000)
    : null;
  const expired = daysLeft !== null && daysLeft < 0;
  return {
    key: "licence_pharmacist",
    title: "Add the pharmacy licence and pharmacist",
    description:
      "Shown on receipts and the inspector pack, and needed before prescription and controlled medicines can be sold.",
    complete: Boolean(licence && expiry && !expired && pharmacist && slmc),
    available: true,
    href: "/settings/branches",
    optional: true,
    facts: [
      {
        label: "NMRA licence",
        value: licence
          ? expiry
            ? `${licence}, ${expired ? "expired" : "expires"} ${expiry.toISOString().slice(0, 10)}`
            : `${licence}, no expiry date`
          : "Not added",
        ok:
          Boolean(licence && expiry) &&
          daysLeft !== null &&
          daysLeft > LICENCE_WARNING_DAYS,
      },
      {
        label: "Responsible pharmacist",
        value: pharmacist
          ? slmc
            ? `${pharmacist}, SLMC ${slmc}`
            : `${pharmacist}, no SLMC number`
          : "Not added",
        ok: Boolean(pharmacist && slmc),
      },
    ],
  };
}
