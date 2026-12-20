import { useSyncExternalStore } from "react";
import { inLanguage, t } from "../i18n/words";
import { decideWords as words } from "./decide.words";
import { type DecisionKind, KIND_WORDS } from "./decisions";

/**
 * What this phone decided in the last few minutes, for the "Decided just now" part of the
 * Approvals tab. Kept in memory only: it is a receipt for the person holding the phone, and the
 * server's own records are the history.
 */
export type DecidedEntry = {
  entityId: string;
  kind: DecisionKind;
  subject: string;
  /** "sent back" (phone Phase 2): returned to its raiser with a question. */
  outcome: "approved" | "rejected" | "sent back";
  at: number;
};

/** A row's title in "Decided just now": "Refund approved", in the phone's language. */
export function decidedTitle(entry: Pick<DecidedEntry, "kind" | "outcome">): string {
  const label = KIND_WORDS[entry.kind].label;
  const phrase =
    entry.outcome === "approved"
      ? words.decidedApproved
      : entry.outcome === "rejected"
        ? words.decidedRejected
        : words.decidedSentBack;
  return t(phrase, { label });
}

/**
 * The same title in English, lowercased: how "Done today" on Work spots a decision made here
 * once the API's own record of it (always English) arrives.
 */
export function decidedMatchTitle(entry: Pick<DecidedEntry, "kind" | "outcome">): string {
  return inLanguage("en", () => `${KIND_WORDS[entry.kind].label} ${entry.outcome}`).toLowerCase();
}

/** How long a decision stays in "Decided just now". */
export const DECIDED_KEEP_MS = 10 * 60 * 1000;

export function createDecidedStore(now: () => number = Date.now) {
  let entries: DecidedEntry[] = [];
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((listener) => listener());

  return {
    add(entry: Omit<DecidedEntry, "at">) {
      entries = [
        { ...entry, at: now() },
        ...entries.filter((e) => e.entityId !== entry.entityId),
      ].slice(0, 20);
      emit();
    },
    /** The recent ones, newest first; older ones drop off as they are read. */
    recent(): DecidedEntry[] {
      const fresh = entries.filter((e) => now() - e.at < DECIDED_KEEP_MS);
      if (fresh.length !== entries.length) entries = fresh;
      return entries;
    },
    has(entityId: string): boolean {
      return this.recent().some((e) => e.entityId === entityId);
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    clear() {
      entries = [];
      emit();
    },
  };
}

export const decidedStore = createDecidedStore();

export function useDecidedRecently(): DecidedEntry[] {
  return useSyncExternalStore(decidedStore.subscribe, () => decidedStore.recent());
}
