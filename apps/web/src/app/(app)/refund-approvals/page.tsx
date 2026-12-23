import { redirect } from "next/navigation";

/** Compatibility for draft-MR bookmarks/notifications; review now belongs to Sales. */
export default async function RefundApprovalsRedirect({ searchParams }: {
  searchParams: Promise<{ request?: string | string[] }>;
}) {
  const { request } = await searchParams;
  const params = new URLSearchParams({ tab: "needs-look" });
  if (typeof request === "string") params.set("item", `refund:${request}`);
  redirect(`/sales?${params}`);
}
