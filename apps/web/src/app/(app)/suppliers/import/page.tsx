"use client";

import { RolePageGuard } from "@/components/role-access/role-page-guard";
import { DataImportPage } from "@/components/data-import/data-import-page";

/** OB1 C: import suppliers from another system, with row checks before anything is saved. */
export default function ImportSuppliersPage() {
  return (
    <RolePageGuard permissions={["suppliers.manage"]}>
      <DataImportPage kind="suppliers" />
    </RolePageGuard>
  );
}
