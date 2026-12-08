"use client";

import { useState } from "react";
import { PageHeader } from "@/components/ui";
import css from "../settings.module.css";
import sf from "../settings-form.module.css";
import { OfflineManagersCard } from "./offline-managers-card";
import { OfflinePolicyCard } from "./offline-policy-card";
import { AssignmentDelegationsCard } from "./assignment-delegations-card";
import { JournalRecoveryCard } from "./journal-recovery-card";
import { CounterRestoreCard } from "./counter-restore-card";

/** Settings › Offline selling (UI1 Phase 5, #205). The switch, backup counter, fixed rules and
 *  offline managers come first; the after-an-outage tools (delegations, journals, restores) follow. */
export default function OfflineSellingSettingsPage() {
  // Bumped after the policy saves, so the managers card re-reads the branch's offline state.
  const [saves, setSaves] = useState(0);
  return (
    <div className={css.page}>
      <PageHeader
        title="Offline selling"
        description="Per branch. One backup counter keeps selling if the internet goes down."
      />
      <div className={css.panel}>
        <OfflinePolicyCard onSaved={() => setSaves((n) => n + 1)} />
        <OfflineManagersCard refreshKey={saves} />
        <h2 className={sf.groupHeading}>After an outage</h2>
        <AssignmentDelegationsCard />
        <JournalRecoveryCard />
        <CounterRestoreCard />
      </div>
    </div>
  );
}
