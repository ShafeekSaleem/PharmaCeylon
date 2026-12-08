"use client";

import { PageHeader } from "@/components/ui";
import { usePermissions } from "@/lib/permissions";
import css from "../settings.module.css";
import { SettingsNotice } from "../settings-form";
import { ReceiptCard } from "./receipt-card";
import { RegisterNumberingCard } from "./register-numbering-card";

/** Settings › Receipts (UI1 Phase 5, #205): what the receipt says, how it prints, and the number
 *  series each counter issues. */
export default function ReceiptsSettingsPage() {
  const { permissionKeys } = usePermissions();
  return (
    <div className={css.page}>
      <PageHeader
        title="Receipts"
        description="Changes print from the next receipt; receipts already printed keep what they said."
      />
      <div className={css.panel}>
        {!permissionKeys.includes("tenant.management") ? (
          <SettingsNotice>Only owners and managers can change receipts.</SettingsNotice>
        ) : null}
        <ReceiptCard />
        <RegisterNumberingCard />
      </div>
    </div>
  );
}
