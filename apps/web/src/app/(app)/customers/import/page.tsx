"use client";

import { RolePageGuard } from "@/components/role-access/role-page-guard";
import { DataImportPage } from "@/components/data-import/data-import-page";

/** OB1 C: import customers from another system, with row checks before anything is saved. */
export default function ImportCustomersPage() {
  return (
    <RolePageGuard permissions={["customers.manage"]}>
      <DataImportPage kind="customers" />
    </RolePageGuard>
  );
}
