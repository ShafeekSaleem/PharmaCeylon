import { redirect } from "next/navigation";
import { ReturnsLanding } from "./returns-landing";
import { queryString, type SearchParams } from "./query-string";

/**
 * Two kinds of return, two homes. Supplier returns live under Purchasing, and every existing link
 * to one (`?return=`, `?status=`, `?productId=`…) is passed on with its query intact. Customer
 * refunds are rung up at the till — PharmaCeylon POS at a live branch (W2 #64), the web till
 * before that — and approved under Sales; a bare `/returns` says which is where.
 */
export default async function ReturnsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const query = queryString(await searchParams);
  if (query) redirect(`/purchasing/supplier-returns?${query}`);
  return <ReturnsLanding />;
}
