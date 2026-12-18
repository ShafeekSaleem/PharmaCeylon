"use client";

import { WIDGET_WIDTH_COLS } from "../widgets/types";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiJson } from "@/lib/auth-client";
import type { DashboardRole } from "../lib/dashboard-role";
import { isFixedWidget } from "../lib/fixed-layout";
import { DEFAULT_LAYOUTS } from "../widgets/default-layouts";
import type { WidgetDef, WidgetInstance } from "../widgets/types";
import {
  EMPTY_PREFERENCES,
  isPreferenceEntry,
  otherViewEntries,
  readPreferences,
  samePreferences,
  writePreferences,
  type DashboardView,
  type ViewPreferences,
} from "../lib/dashboard-preferences";

type SavedLayoutResponse = {
  widgets: WidgetInstance[];
  updatedAt: string;
} | null;

function sameLayout(a: WidgetInstance[], b: WidgetInstance[]): boolean {
  if (a.length !== b.length) return false;
  const sortKey = (w: WidgetInstance) => w.key;
  const as = [...a].sort((x, y) => sortKey(x).localeCompare(sortKey(y)));
  const bs = [...b].sort((x, y) => sortKey(x).localeCompare(sortKey(y)));
  return as.every((item, i) => {
    const other = bs[i]!;
    return item.key === other.key && item.x === other.x && item.y === other.y;
  });
}

/** Loads/persists this user's canvas layout for `role`, falling back to the
 * role's default arrangement when nothing is saved yet. `catalog` is that
 * role's full widget registry slice — needed to size a widget when it's
 * added and to drop instances whose widget no longer exists.
 *
 * `view` says which dashboard view is being customised. Each view keeps its own key figures,
 * hidden signals and card order (see dashboard-preferences.ts); saving one view keeps the other
 * view's settings as they are. The canvas belongs to the Current branch view. */
export function useDashboardLayout(
  role: DashboardRole,
  catalog: WidgetDef[],
  view: DashboardView = "branch",
) {
  const defaultLayout = useMemo(() => DEFAULT_LAYOUTS[role] ?? [], [role]);
  const catalogKeys = useMemo(
    () => new Set(catalog.map((w) => w.key)),
    [catalog],
  );

  const [savedLayout, setSavedLayout] =
    useState<WidgetInstance[]>(defaultLayout);
  const [draftLayout, setDraftLayout] =
    useState<WidgetInstance[]>(defaultLayout);
  /** Everything saved for this user, so a save from one view keeps the rest. */
  const [savedEntries, setSavedEntries] = useState<WidgetInstance[]>([]);
  const [savedPrefs, setSavedPrefs] = useState<ViewPreferences>(EMPTY_PREFERENCES);
  const [draftPrefs, setDraftPrefs] = useState<ViewPreferences>(EMPTY_PREFERENCES);
  const [isEditing, setIsEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void apiJson<SavedLayoutResponse>("/dashboard/layout")
      .then((res) => {
        if (cancelled) return;
        const entries = res?.widgets ?? [];
        const prefs = readPreferences(entries, view);
        setSavedEntries(entries);
        setSavedPrefs(prefs);
        setDraftPrefs(prefs);
        const canvas = entries.filter((entry) => !isPreferenceEntry(entry.key));
        const seen = new Set<string>();
        const widgets = (canvas.length || readPreferences(entries, "branch").saved
          ? canvas
          : null)
          ?.map((widget) =>
            widget.key === "branch.counter-status"
              ? { ...widget, key: "counter.status" }
              : widget,
          )
          .filter((widget) => {
            if (
              seen.has(widget.key) ||
              !catalogKeys.has(widget.key) ||
              isFixedWidget(role, widget.key)
            )
              return false;
            seen.add(widget.key);
            return true;
          });
        const resolved = widgets ?? defaultLayout;
        setSavedLayout(resolved);
        setDraftLayout(resolved);
      })
      .catch(() => {
        if (cancelled) return;
        setSavedLayout(defaultLayout);
        setDraftLayout(defaultLayout);
        setSavedEntries([]);
        setSavedPrefs(EMPTY_PREFERENCES);
        setDraftPrefs(EMPTY_PREFERENCES);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // Re-run only when the role (and therefore its default/catalog) changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, view]);

  const isDirty = useMemo(
    () =>
      (view === "branch" && !sameLayout(draftLayout, savedLayout)) ||
      !samePreferences(draftPrefs, savedPrefs),
    [draftLayout, savedLayout, draftPrefs, savedPrefs, view],
  );

  /** What a save sends: this view's canvas and settings, and everything else as it was. */
  const entriesFor = useCallback(
    (canvas: WidgetInstance[] | null, prefs: ViewPreferences | null) => [
      ...(view === "branch"
        ? (canvas ?? [])
        : savedEntries.filter((entry) => !isPreferenceEntry(entry.key))),
      ...(prefs ? writePreferences(prefs, view) : []),
      ...otherViewEntries(savedEntries, view),
    ],
    [savedEntries, view],
  );

  const applySaved = useCallback(
    (entries: WidgetInstance[], canvas: WidgetInstance[]) => {
      const prefs = readPreferences(entries, view);
      setSavedEntries(entries);
      setSavedPrefs(prefs);
      setDraftPrefs(prefs);
      setSavedLayout(canvas);
      setDraftLayout(canvas);
    },
    [view],
  );

  const addWidget = useCallback(
    (key: string) => {
      const def = catalog.find((w) => w.key === key);
      if (!def) return;
      setDraftLayout((prev) => {
        if (prev.some((w) => w.key === key)) return prev;
        if (isFixedWidget(role, key)) return prev;
        // Append below the tallest existing widget — height comes from each
        // widget's fixed registry size, never from stored state.
        const y = prev.reduce((max, w) => {
          const existingDef = catalog.find((d) => d.key === w.key);
          const h = existingDef ? existingDef.rows : 0;
          return Math.max(max, w.y + h);
        }, 0);
        // Reuse a short column before starting a fresh row in the branch overview.
        if (role === "owner" || role === "manager") {
          const heights = Array<number>(12).fill(0);
          for (const item of prev) {
            const widget = catalog.find((entry) => entry.key === item.key);
            if (!widget) continue;
            for (
              let col = item.x;
              col < Math.min(12, item.x + WIDGET_WIDTH_COLS[widget.width]);
              col++
            )
              heights[col] = Math.max(heights[col], item.y + widget.rows);
          }
          const width = WIDGET_WIDTH_COLS[def.width];
          const positions = [0, 4, 8]
            .filter((x) => x + width <= 12)
            .map((x) => ({ x, y: Math.max(...heights.slice(x, x + width)) }));
          const first = positions.reduce((best, next) =>
            next.y < best.y ? next : best,
          );
          return [...prev, { key, ...first }];
        }
        return [...prev, { key, x: 0, y }];
      });
    },
    [catalog, role],
  );

  const removeWidget = useCallback((key: string) => {
    setDraftLayout((prev) => prev.filter((w) => w.key !== key));
  }, []);

  const updateLayout = useCallback((next: WidgetInstance[]) => {
    setDraftLayout(next);
  }, []);

  const save = useCallback(async () => {
    setSaving(true);
    try {
      const res = await apiJson<{ widgets: WidgetInstance[] }>(
        "/dashboard/layout",
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            widgets: entriesFor(draftLayout, { ...draftPrefs, saved: true }),
          }),
        },
      );
      applySaved(
        res.widgets,
        view === "branch" ? draftLayout : savedLayout,
      );
      setIsEditing(false);
    } finally {
      setSaving(false);
    }
  }, [applySaved, draftLayout, draftPrefs, entriesFor, savedLayout, view]);

  const discard = useCallback(() => {
    setDraftLayout(savedLayout);
    setDraftPrefs(savedPrefs);
    setIsEditing(false);
  }, [savedLayout, savedPrefs]);

  /** Puts this view back to its defaults and saves that at once; the other view keeps its own. */
  const resetToDefault = useCallback(async () => {
    setSaving(true);
    try {
      const rest = entriesFor(null, null);
      if (rest.length) {
        const res = await apiJson<{ widgets: WidgetInstance[] }>(
          "/dashboard/layout",
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ widgets: rest }),
          },
        );
        applySaved(res.widgets, view === "branch" ? defaultLayout : savedLayout);
      } else {
        await apiJson("/dashboard/layout", { method: "DELETE" });
        applySaved([], view === "branch" ? defaultLayout : savedLayout);
      }
    } finally {
      setSaving(false);
    }
  }, [applySaved, defaultLayout, entriesFor, savedLayout, view]);

  return {
    layout: draftLayout,
    /** This view's key figures, hidden signals and card order, as being edited. */
    preferences: draftPrefs,
    updatePreferences: setDraftPrefs,
    isEditing,
    setIsEditing,
    loading,
    saving,
    isDirty,
    addWidget,
    removeWidget,
    updateLayout,
    save,
    discard,
    resetToDefault,
  };
}

export type UseDashboardLayoutResult = ReturnType<typeof useDashboardLayout>;
