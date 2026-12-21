"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { IconPlus, IconSearch } from "@/components/icons";
import { Modal, ModalButton, ModalFooter } from "@/components/ui";
import { VIEW_LABELS, widgetViews, type DashboardView, type WidgetDef } from "../widgets/types";
import { WIDGET_INFO } from "../widgets/widget-info";
import css from "./widget-gallery.module.css";

type Props = {
  open: boolean;
  onClose: () => void;
  /** Every widget the person can use, in either view; each says which views can show it. */
  catalog: WidgetDef[];
  activeKeys: Set<string>;
  onAdd: (key: string) => void;
  /** The view being customised: its widgets can be added, the other view's show greyed out. */
  view?: DashboardView;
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

const widthIn = (def: WidgetDef, view: DashboardView) => def.widths?.[view] ?? def.width;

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
  view = "branch",
}: Props) {
  const viewLabel = `${VIEW_LABELS[view]} view`;
  const usable = (def: WidgetDef) => widgetViews(def).includes(view);
  const sizeLabel = (def: WidgetDef) => (widthIn(def, view) === "wide" ? "Wide" : "Narrow");
  // Dec 21: one gallery for both views. Each widget carries the views it works in; this view
  // counts and adds only its own, and lists the other view's greyed out.
  const tagged = catalog.some((def) => widgetViews(def).includes("branches"));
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
    shown.find((def) => usable(def) && !activeKeys.has(def.key)) ??
    shown[0];
  const selectedInfo = selected ? WIDGET_INFO[selected.key] : undefined;
  const allOnPage = catalog.filter(usable).every((def) => activeKeys.has(def.key));
  const groupButtons: Array<[string, number]> = [
    [ALL, catalog.filter(usable).length],
    ...groups.map(([category, defs]): [string, number] => [category, defs.filter(usable).length]),
  ];
  const tags = (def: WidgetDef) =>
    tagged ? (
      <span className={css.tags}>
        {widgetViews(def).map((tag) => (
          <span key={tag} className={css.tag} data-view={tag}>
            {VIEW_LABELS[tag]}
          </span>
        ))}
      </span>
    ) : null;
  const otherViewOnly = (def: WidgetDef) =>
    `${widgetViews(def).map((tag) => VIEW_LABELS[tag]).join(" and ")} only`;

  // Dec 21: drawn at the end of the page's body. Inside the All branches view a parent that
  // measures its own width became the frame for the dialog, so the dialog was sized to the page
  // instead of the window and its Done bar fell below the screen.
  const dialog = (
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
                  {category} · {defs.filter(usable).length}
                </h3>
                <ul className={css.cards}>
                  {defs.map((def) => {
                    const onPage = activeKeys.has(def.key);
                    const isSelected = selected?.key === def.key;
                    const info = WIDGET_INFO[def.key];
                    const fits = usable(def);
                    return (
                      <li
                        key={def.key}
                        className={css.card}
                        data-selected={isSelected ? "true" : undefined}
                        data-other-view={fits ? undefined : "true"}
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
                          {tags(def)}
                        </button>
                        {!fits ? (
                          <span className={css.onPage}>{otherViewOnly(def)}</span>
                        ) : onPage ? (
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
            {tags(selected)}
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
              {widthIn(selected, view) === "wide"
                ? "Takes 2 of the 3 parts of the page."
                : "Takes 1 of the 3 parts of the page."}{" "}
              It goes to the shortest column, and you can move it after.
            </p>
            {!usable(selected) ? (
              <p className={css.detailOn}>
                {otherViewOnly(selected)}. Add it from the{" "}
                {VIEW_LABELS[widgetViews(selected)[0]!]} view.
              </p>
            ) : activeKeys.has(selected.key) ? (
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
  return typeof document === "undefined" ? dialog : createPortal(dialog, document.body);
}
