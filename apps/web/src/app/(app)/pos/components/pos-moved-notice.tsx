"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { DesktopReleaseView } from "@pharmaceylon/shared";
import { apiJson } from "@/lib/auth-client";
import { ADMIN_ROLES, rolesForHref } from "@/lib/role-access";
import { useRoleAccess } from "@/lib/use-role-access";
import css from "./pos-moved-notice.module.css";

/**
 * W2 #64 Phase A: where each thing the web till used to do lives once a branch sells from
 * PharmaCeylon POS. Only the pages this person may open are listed.
 */
export const MOVED_DESTINATIONS: ReadonlyArray<{ href: string; label: string; detail: string }> = [
  {
    href: "/sales",
    label: "Find a sale or reprint a receipt",
    detail: "Every sale from the counters, with its receipt.",
  },
  {
    href: "/sales?view=pending-approvals",
    label: "Approve refunds",
    detail: "Refunds are rung up at the counter and approved here.",
  },
  {
    href: "/customers",
    label: "Add or look up a customer",
    detail: "Customers added here show up at the counter.",
  },
  {
    href: "/prescriptions",
    label: "Prescriptions",
    detail: "Captured and co-signed at the counter; reviewed here.",
  },
];

/** The download link once P7 publishes the installer, or `null` until then (or if unreachable). */
function useDesktopRelease(): DesktopReleaseView["release"] | null {
  const [release, setRelease] = useState<DesktopReleaseView["release"] | null>(null);
  useEffect(() => {
    let cancelled = false;
    apiJson<DesktopReleaseView>("/terminals/desktop-release")
      .then((view) => {
        if (!cancelled) setRelease(view.release ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  return release;
}

/** Shown at `/pos` (and its deep links) for a live branch with no fallback running. */
export function PosMovedNotice() {
  const { canAccess, userRoles } = useRoleAccess();
  const isOwner = userRoles.includes("owner");
  const release = useDesktopRelease();
  const destinations = MOVED_DESTINATIONS.filter((d) =>
    canAccess(rolesForHref(d.href.split("?")[0])),
  );
  // Settings › Counters guards itself with ADMIN_ROLES in its layout, not through rolesForHref.
  const mayEnrol = canAccess(ADMIN_ROLES);

  return (
    <section className={css.notice} aria-labelledby="pos-moved-title">
      <h1 id="pos-moved-title" className={css.title}>
        Checkout has moved to PharmaCeylon POS
      </h1>
      <p className={css.lead}>
        This branch sells from PharmaCeylon POS on its counters, so the web till is off here.
        Sales, refunds and till PINs are handled at the counter.
      </p>

      <div className={css.actions}>
        {release ? (
          <a className={css.primary} href={release.downloadUrl} rel="noopener noreferrer">
            Download PharmaCeylon POS {release.version}
          </a>
        ) : null}
        {mayEnrol ? (
          <Link className={release ? css.secondary : css.primary} href="/settings/counters">
            Set up a counter
          </Link>
        ) : null}
      </div>

      {isOwner ? (
        <p className={css.lead}>
          Counters can&apos;t sell?{" "}
          <Link href="/settings/desktop-pos">Turn on the web POS fallback</Link> for this branch
          until a time you set.
        </p>
      ) : null}

      {destinations.length ? (
        <>
          <h2 className={css.subtitle}>Where things are now</h2>
          <ul className={css.list}>
            {destinations.map((d) => (
              <li key={d.href}>
                <Link href={d.href}>{d.label}</Link>
                <span className={css.detail}>{d.detail}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}
