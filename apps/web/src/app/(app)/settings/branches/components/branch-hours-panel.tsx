"use client";

import { useCallback, useEffect, useState } from "react";
import type { BranchHoursView, HolidaySuggestionsView } from "@pharmaceylon/shared";
import { Alert } from "@/components/alert";
import settingsCss from "../../settings.module.css";
import { fetchBranchHours, fetchHolidaySuggestions } from "../hours-api";
import { BranchHoursEditor } from "./branch-hours-editor";
import css from "./branch-hours.module.css";
import { HoursExtensionsCard } from "./hours-extensions-card";

type Props = {
  branchId: string;
  /** The owner edits any branch, a manager only their own (the API checks again). */
  canEdit: boolean;
  /** Only the owner changes mandatory selling limits. */
  isOwner: boolean;
};

/** One branch's opening hours, dates with different hours, mandatory limits and extended hours,
 *  shown under the branch's details on Settings › Branches & hours. */
export function BranchHoursPanel({ branchId, canEdit, isOwner }: Props) {
  const [view, setView] = useState<BranchHoursView | null>(null);
  const [holidays, setHolidays] = useState<HolidaySuggestionsView | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setView(null);
    try {
      setView(await fetchBranchHours(branchId));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the hours.");
    }
    // Suggestions are optional: the editor works without them.
    fetchHolidaySuggestions(branchId).then(setHolidays, () => setHolidays(null));
  }, [branchId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <Alert variant="error">{error}</Alert>;
  if (!view) return <p className={settingsCss.rowHint}>Loading hours…</p>;
  return (
    <div className={css.stack}>
      <BranchHoursEditor
        key={view.branchId}
        view={view}
        canEdit={canEdit}
        canEditMandatory={isOwner}
        holidays={holidays}
        onSaved={setView}
      />
      <HoursExtensionsCard view={view} canEdit={canEdit} onChanged={setView} />
    </div>
  );
}
