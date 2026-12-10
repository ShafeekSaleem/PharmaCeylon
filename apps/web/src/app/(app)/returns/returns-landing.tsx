"use client";

import Link from "next/link";
import { usePermissions } from "@/lib/permissions";
import css from "./returns-landing.module.css";

/**
 * W2 #64 Phase B: `/returns` points customer refunds at the desktop refund flow and the W4 refund
 * approvals. The web till is gone (P7 #53), so this is the same at every branch. Supplier
 * returns are one link away.
 */
export function ReturnsLanding() {
  const { permissionKeys } = usePermissions();
  const mayApprove = permissionKeys.includes("returns.approve");
  const mayViewSales = permissionKeys.includes("sales.view");

  return (
    <div className={css.page}>
      <h1 className={css.title}>Returns</h1>
      <div className={css.cards}>
        <section className={css.card} aria-labelledby="returns-customer">
          <h2 id="returns-customer" className={css.cardTitle}>
            Customer refunds
          </h2>
          <p className={css.text}>
            Refunds are done at the counter in PharmaCeylon POS: the cashier finds the sale,
            checks the goods and pays the refund back. Refunds that need a manager wait for
            approval here on the web, then go back to the counter to be paid.
          </p>
          <div className={css.links}>
            {mayApprove ? (
              <Link className={css.primary} href="/sales?view=pending-approvals">
                Refunds waiting for approval
              </Link>
            ) : null}
            {mayViewSales ? (
              <Link className={css.secondary} href="/sales">
                Find the sale
              </Link>
            ) : null}
          </div>
        </section>

        <section className={css.card} aria-labelledby="returns-supplier">
          <h2 id="returns-supplier" className={css.cardTitle}>
            Supplier returns
          </h2>
          <p className={css.text}>
            Stock sent back to a supplier lives with Purchasing, next to the orders and invoices it
            belongs to.
          </p>
          <div className={css.links}>
            <Link className={css.secondary} href="/purchasing/supplier-returns">
              Open supplier returns
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
