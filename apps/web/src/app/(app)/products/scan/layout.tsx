import type { ReactNode } from "react";
import { RolePageGuard } from "@/components/role-access";
import { CATALOG_ROLES } from "@/lib/role-access";

/** Every scan here changes a product, so the page is for those who may. */
export default function ScanBarcodesLayout({ children }: { children: ReactNode }) {
  return (
    <RolePageGuard roles={CATALOG_ROLES} permissions={["products.manage"]}>
      {children}
    </RolePageGuard>
  );
}
