"use client";

import { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

/** Opening hours now sit under each branch on Settings › Branches & hours (UI1 Phase 5, #205).
 *  Old links (`/settings/branches/hours?branch=<id>`) land on that branch there. */
export default function BranchHoursRedirect() {
  return (
    <Suspense fallback={null}>
      <Redirect />
    </Suspense>
  );
}

function Redirect() {
  const router = useRouter();
  const branchId = useSearchParams().get("branch");
  useEffect(() => {
    router.replace(branchId ? `/settings/branches?branch=${encodeURIComponent(branchId)}` : "/settings/branches");
  }, [router, branchId]);
  return null;
}
