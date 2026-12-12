import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { api, branchesQuery, meQuery, type TenantBranch } from "../api";
import type { WorkSource } from "../api/dashboard";
import type { AuthUser } from "../auth";
import { readBranchScope, saveBranchScope } from "../auth/secure-store";
import { setBranchId } from "../auth/session";
import {
  ALL_BRANCHES,
  type BranchScope,
  overviewBranches,
  resolveScope,
  type ScopeOption,
  scopeBranchId,
  scopeLabel,
  scopeOptions,
  workSourceFor,
} from "./branch-scope";

type ScopeContextValue = {
  me: AuthUser | undefined;
  branches: TenantBranch[];
  scope: BranchScope | null;
  /** `null` for "All branches", or while the scope is still loading. */
  branchId: string | null;
  label: string;
  options: ScopeOption[];
  /** "All branches" is picked. */
  overview: boolean;
  /** The branches the tabs show: every overview branch, or the one picked. */
  shownBranches: TenantBranch[];
  /** Where Daily work comes from, or `null` while the scope loads. */
  workSource: WorkSource | null;
  /** A key that changes with the scope, for query keys that follow it. */
  scopeKey: string;
  ready: boolean;
  error: unknown;
  setScope(scope: BranchScope): void;
};

const ScopeContext = createContext<ScopeContextValue | null>(null);

/**
 * Holds the branch picked at the top of each tab (M2 #398 Phase 1). The pick is kept on the phone
 * between launches and sent as `x-branch-id` on every call.
 */
export function ScopeProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const meResult = useQuery(meQuery(api));
  const branchesResult = useQuery(branchesQuery(api));
  const [saved, setSaved] = useState<string | null | undefined>(undefined);
  const [picked, setPicked] = useState<BranchScope | null>(null);

  useEffect(() => {
    let cancelled = false;
    void readBranchScope().then((value) => {
      if (!cancelled) setSaved(value);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const me = meResult.data;
  const branches = useMemo(() => branchesResult.data ?? [], [branchesResult.data]);
  const branchRoles = useMemo(() => me?.branchRoles ?? [], [me]);
  const ready = me !== undefined && branchesResult.data !== undefined && saved !== undefined;

  const scope = useMemo<BranchScope | null>(() => {
    if (!ready) return null;
    return resolveScope(picked ?? saved ?? null, branches, branchRoles);
  }, [ready, picked, saved, branches, branchRoles]);

  const branchId = scope ? scopeBranchId(scope) : null;

  // The API client reads the branch from the in-memory session; keep it in step before children
  // render queries for the new scope.
  if (scope) setBranchId(branchId);

  const setScope = useCallback(
    (next: BranchScope) => {
      setPicked(next);
      setBranchId(scopeBranchId(next));
      void saveBranchScope(next);
      void queryClient.invalidateQueries({
        predicate: (query) => query.queryKey[0] !== "me" && query.queryKey[0] !== "branches",
      });
    },
    [queryClient],
  );

  const overview = scope === ALL_BRANCHES;
  const shownBranches = useMemo(() => {
    if (!scope) return [];
    if (scope === ALL_BRANCHES) return overviewBranches(branches, branchRoles);
    return branches.filter((branch) => branch.id === scope);
  }, [scope, branches, branchRoles]);
  const workSource = useMemo(
    () => workSourceFor(scope, branches, branchRoles),
    [scope, branches, branchRoles],
  );

  const value = useMemo<ScopeContextValue>(
    () => ({
      me,
      branches,
      scope,
      branchId,
      label: scope ? scopeLabel(scope, branches) : "",
      options: scopeOptions(branches, branchRoles),
      overview,
      shownBranches,
      workSource,
      scopeKey: scope ?? "loading",
      ready,
      error: meResult.error ?? branchesResult.error,
      setScope,
    }),
    [
      me,
      branches,
      scope,
      branchId,
      branchRoles,
      overview,
      shownBranches,
      workSource,
      ready,
      meResult.error,
      branchesResult.error,
      setScope,
    ],
  );

  return <ScopeContext.Provider value={value}>{children}</ScopeContext.Provider>;
}

export function useScope(): ScopeContextValue {
  const value = useContext(ScopeContext);
  if (!value) throw new Error("useScope must be used inside ScopeProvider");
  return value;
}

export { ALL_BRANCHES, type BranchScope } from "./branch-scope";
