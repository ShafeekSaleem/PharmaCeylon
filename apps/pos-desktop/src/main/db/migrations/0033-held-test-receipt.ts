import type { Migration } from "../migrator";

/**
 * The test receipt confirmed while the counter was being set up, before anyone signed in. Kept with
 * the enrollment it printed for, so a restart does not lose it and a new enrollment drops it.
 */
export const heldTestReceipt: Migration = {
  version: 33,
  name: "held-test-receipt",
  up(db) {
    db.exec(
      `ALTER TABLE device_identity ADD COLUMN enrollment_held_test_receipt_json TEXT;`,
    );
  },
};
