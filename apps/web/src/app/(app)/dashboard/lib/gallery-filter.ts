import type { DashboardRole } from "./dashboard-role";
import type { WidgetDef } from "../widgets/types";

const V6_ROLES: readonly DashboardRole[] = ["owner", "manager"];

/** The widgets a person may pick in the gallery, in either view. */
export function galleryFilter(
  role: DashboardRole,
  permissionKeys: readonly string[],
): (def: WidgetDef) => boolean {
  const reports = permissionKeys.includes("reports.view");
  return ({ key, category }) => {
    // Dec 20: insights sit inside each owner and manager widget, so the gallery doesn't offer a
    // separate AI Insights card to them.
    if (category === "Insights" && V6_ROLES.includes(role)) return false;
    if (key === "owner.loyalty") return reports || permissionKeys.includes("loyalty.configure");
    if (key === "owner.supplier-payments-due" || key === "branch.financial") return reports;
    if (key === "branch.deliveries") return permissionKeys.includes("purchasing.view");
    if (key === "counter.status")
      return permissionKeys.includes("tenant.management");
    return ![
      "owner.pending-approvals",
      "manager.pending-approvals",
      "owner.business-overview",
      "manager.business-overview",
    ].includes(key);
  };
}
