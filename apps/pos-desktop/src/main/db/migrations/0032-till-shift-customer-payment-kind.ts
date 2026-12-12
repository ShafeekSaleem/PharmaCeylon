import type { Migration } from "../migrator";

/**
 * Customer payments: cash a customer pays back against credit comes into the drawer, and a
 * reversed one goes back out, each with its own posting kind beside sales, refunds and payouts.
 */
export const tillShiftCustomerPaymentKind: Migration = {
  version: 32,
  name: "till-shift-customer-payment-kind",
  up(db) {
    db.exec(`
      CREATE TABLE till_shift_posting_new (
        id               TEXT PRIMARY KEY,
        work_session_id  TEXT NOT NULL REFERENCES till_shift (work_session_id),
        kind             TEXT NOT NULL CHECK (kind IN ('sale', 'refund', 'payout', 'customer_payment')),
        cash_in_minor    INTEGER NOT NULL CHECK (cash_in_minor >= 0),
        change_minor     INTEGER NOT NULL CHECK (change_minor >= 0),
        cash_out_minor   INTEGER NOT NULL CHECK (cash_out_minor >= 0),
        at               TEXT NOT NULL
      ) STRICT, WITHOUT ROWID;
      INSERT INTO till_shift_posting_new SELECT * FROM till_shift_posting;
      DROP TABLE till_shift_posting;
      ALTER TABLE till_shift_posting_new RENAME TO till_shift_posting;
    `);
  },
};
