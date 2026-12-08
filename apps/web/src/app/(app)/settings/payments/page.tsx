"use client";

import { PageHeader } from "@/components/ui";
import css from "../settings.module.css";
import { PaymentsCard } from "./payments-card";

/** Settings › Payments (UI1 Phase 5, #205). */
export default function PaymentsSettingsPage() {
  return (
    <div className={css.page}>
      <PageHeader title="Payments" description="How customers can pay at the counters." />
      <div className={css.panel}>
        <PaymentsCard />
      </div>
    </div>
  );
}
