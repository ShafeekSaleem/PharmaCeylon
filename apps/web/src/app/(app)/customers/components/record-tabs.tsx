"use client";

import { DISPLAY_LOCALE } from "@pharmaceylon/shared";
import css from "../customers.module.css";

export type RecordTab<Id extends string> = {
  id: Id;
  label: string;
  /** Shown as a pill; left out while it isn't known. */
  count?: number;
};

/** The underlined tabs at the top of a card, as on Sales history. */
export function RecordTabs<Id extends string>({
  label,
  tabs,
  active,
  panelId,
  onChange,
}: {
  label: string;
  tabs: readonly RecordTab<Id>[];
  active: Id;
  /** The id of the panel the tabs switch; each tab gets `<panelId>-<tab>`. */
  panelId: string;
  onChange: (id: Id) => void;
}) {
  return (
    <div className={css.tabs} role="tablist" aria-label={label}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          id={`${panelId}-${tab.id}`}
          aria-selected={active === tab.id}
          aria-controls={panelId}
          className={css.tab}
          onClick={() => onChange(tab.id)}
        >
          {tab.label}
          {tab.count === undefined ? null : (
            <span className={css.tabCount}>{tab.count.toLocaleString(DISPLAY_LOCALE)}</span>
          )}
        </button>
      ))}
    </div>
  );
}
