"use client";

import { useEffect, useMemo, useState } from "react";
import { IconPlus, IconSearch } from "@/components/icons";
import { Modal, ModalButton, ModalFooter } from "@/components/ui";
import type { WidgetDef } from "../widgets/types";
import { WIDGET_INFO } from "../widgets/widget-info";
import css from "./widget-gallery.module.css";

type Props = {
  open: boolean;
  onClose: () => void;
  catalog: WidgetDef[];
  activeKeys: Set<string>;
  onAdd: (key: string) => void;
  /** Which view the widget goes to, for the line under the title. */
  viewLabel?: string;
};

/** Groups show in this order; any other group follows them. */
const GROUP_ORDER = [
  "Overview",
  "Operations",
  "Purchasing",
  "Inventory",
  "Sales",
  "Customers",
  "Dispensing",
  "Clinical",
  "Insights",
];
const ALL = "All widgets";

function groupRank(category: string) {
  const index = GROUP_ORDER.indexOf(category);
  return index === -1 ? GROUP_ORDER.length : index;
}

const sizeLabel = (def: WidgetDef) => (def.width === "wide" ? "Wide" : "Narrow");

/**
 * Add a widget (Dec 20): a wide gallery in place of one long list. Groups run down the left, each
 * widget is a card with its size and a line on what it shows, and the panel on the right lists
 * what the selected widget holds before it is added. Each card keeps its own "Add …" button.
 */
export function AddWidgetDrawer({
  open,
  onClose,
  catalog,
  activeKeys,
  onAdd,
  viewLabel = "Current branch view",
}: Props) {
  const [group, setGroup] = useState(ALL);
  const [query, setQuery] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  // Dec 21: the gallery stays open after each add, so several widgets go on in one visit.
  const [added, setAdded] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setGroup(ALL);
    setQuery("");
    setSelectedKey(null);
    setAdded([]);
  }, [open]);

  const add = (key: string) => {
    onAdd(key);
    setAdded((keys) => (keys.includes(key) ? keys : [...keys, key]));
  };

  const groups = useMemo(() => {
    const byCategory = new Map<string, WidgetDef[]>();
    for (const def of catalog) {
      const list = byCategory.get(def.category) ?? [];
      list.push(def);
      byCategory.set(def.category, list);
    }
    return [...byCategory.entries()].sort(([a], [b]) => groupRank(a) - groupRank(b));
  }, [catalog]);

  const needle = query.trim().toLowerCase();
  const shownGroups = groups
    .filter(([category]) => group === ALL || category === group)
    .map(([category, defs]) => {
      const matches = defs.filter((def) => {
        if (!needle) return true;
        const info = WIDGET_INFO[def.key];
        return [def.title, info?.summary ?? "", ...(info?.shows ?? [])]
          .join(" ")
          .toLowerCase()
          .includes(needle);
      });
      return [category, matches] as const;
    })
    .filter(([, defs]) => defs.length > 0);

  const shown = shownGroups.flatMap(([, defs]) => defs);
  const selected =
    shown.find((def) => def.key === selectedKey) ??
    shown.find((def) => !activeKeys.has(def.key)) ??
    shown[0];
  const selectedInfo = selected ? WIDGET_INFO[selected.key] : undefined;
  const allOnPage = catalog.every((def) => activeKeys.has(def.key));
  const groupButtons: Array<[string, number]> = [
    [ALL, catalog.length],
    ...groups.map(([category, defs]): [string, number] => [category, defs.length]),
  ];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add a widget"
      description={`${viewLabel} · pick a widget to see what it shows`}
      size="xl"
      footer={
        <ModalFooter className={css.footer}>
          <span className={css.addedCount} role="status">
            {added.length === 0
              ? "Add as many widgets as you like, then press Done."
              : `${added.length} ${added.length === 1 ? "widget" : "widgets"} added`}
          </span>
          <ModalButton variant="primary" onClick={onClose}>
            Done
          </ModalButton>
        </ModalFooter>
      }
    >
      {allOnPage ? (
        <p className={css.allOn}>Every available widget is already on your dashboard.</p>
      ) : null}
      <div className={css.gallery}>
        <nav className={css.groups} aria-label="Widget groups">
          {groupButtons.map(([name, count]) => (
            <button
              key={name}
              type="button"
              className={css.group}
              aria-pressed={group === name}
              onClick={() => setGroup(name)}
            >
              <span>{name}</span>
              <span className={css.groupCount}>{count}</span>
            </button>
          ))}
        </nav>

        <div className={css.main}>
          <label className={css.search}>
            <IconSearch size={15} strokeWidth={2} aria-hidden />
            <input
              type="search"
              placeholder="Search widgets"
              aria-label="Search widgets"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          {shownGroups.length === 0 ? (
            <p className={css.empty}>No widgets match “{query.trim()}”.</p>
          ) : (
            shownGroups.map(([category, defs]) => (
              <section key={category} className={css.section} aria-label={category}>
                <h3 className={css.sectionTitle}>
                  {category} · {defs.length}
                </h3>
                <ul className={css.cards}>
                  {defs.map((def) => {
                    const onPage = activeKeys.has(def.key);
                    const isSelected = selected?.key === def.key;
                    const info = WIDGET_INFO[def.key];
                    return (
                      <li
                        key={def.key}
                        className={css.card}
                        data-selected={isSelected ? "true" : undefined}
                      >
                        <button
                          type="button"
                          className={css.cardBody}
                          aria-pressed={isSelected}
                          onClick={() => setSelectedKey(def.key)}
                        >
                          <span className={css.cardHead}>
                            <strong>{def.title}</strong>
                            <span className={css.size}>{sizeLabel(def)}</span>
                          </span>
                          {info ? <span className={css.summary}>{info.summary}</span> : null}
                        </button>
                        {onPage ? (
                          <span className={css.onPage}>On your dashboard</span>
                        ) : (
                          <button
                            type="button"
                            className={css.add}
                            aria-label={`Add ${def.title}`}
                            onClick={() => add(def.key)}
                          >
                            <IconPlus size={13} strokeWidth={2} aria-hidden />
                            Add
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          )}
        </div>

        {selected ? (
          <aside className={css.detail} aria-label="Widget details">
            <span className={css.detailMeta}>
              {selected.category} · {sizeLabel(selected)}
            </span>
            <h3 className={css.detailTitle}>{selected.title}</h3>
            {selectedInfo ? (
              <>
                <p className={css.detailSummary}>{selectedInfo.summary}</p>
                <h4 className={css.detailLabel}>What you’ll see</h4>
                <ul className={css.points}>
                  {selectedInfo.shows.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
              </>
            ) : null}
            <p className={css.detailNote}>
              {selected.width === "wide"
                ? "Takes 2 of the 3 parts of the page."
                : "Takes 1 of the 3 parts of the page."}{" "}
              It goes to the shortest column, and you can move it after.
            </p>
            {activeKeys.has(selected.key) ? (
              <p className={css.detailOn}>Already on your dashboard</p>
            ) : (
              <button type="button" className={css.detailAdd} onClick={() => add(selected.key)}>
                Add to dashboard
              </button>
            )}
          </aside>
        ) : null}
      </div>
    </Modal>
  );
}
