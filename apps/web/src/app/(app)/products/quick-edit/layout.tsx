import type { ReactNode } from "react";
import { RolePageGuard } from "@/components/role-access";
import { CATALOG_ROLES } from "@/lib/role-access";

/** The API checks prices, reorder levels and barcodes separately; either permission opens the grid. */
export default function QuickEditLayout({ children }: { children: ReactNode }) {
  return (
    <RolePageGuard roles={CATALOG_ROLES} permissions={["products.manage", "products.price"]}>
      {children}
    </RolePageGuard>
  );
}
