import type { ReactNode } from "react";
import styles from "./list-toolbar.module.css";

/**
 * The one card above a list: `ListToolbarFilters` (Filter, search, quick chips, in that order)
 * on the left, then `ListToolbarActions` (Import, Export, Columns) at the right edge.
 *
 * Products had the layout first; Sales history shares it from here, so the two can't drift.
 */
export function ListToolbar({ children }: { children: ReactNode }) {
  return <div className={styles.toolbar}>{children}</div>;
}

export function ListToolbarFilters({ children }: { children: ReactNode }) {
  return <div className={styles.filters}>{children}</div>;
}

export function ListToolbarActions({ children }: { children: ReactNode }) {
  return <div className={styles.actions}>{children}</div>;
}
