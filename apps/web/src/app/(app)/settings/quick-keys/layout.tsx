"use client";

import type { ReactNode } from "react";
import { RolePageGuard } from "@/components/role-access";
import { ADMIN_ROLES } from "@/lib/role-access";

/** Managers choose their branch's quick keys, owners any branch's (the API's rule). */
export default function QuickKeysSettingsLayout({ children }: { children: ReactNode }) {
  return (
    <RolePageGuard roles={ADMIN_ROLES} permissions={["tenant.branches_manage"]}>
      {children}
    </RolePageGuard>
  );
}
