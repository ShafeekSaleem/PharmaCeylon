import type { Migration } from "../migrator";
import { foundation } from "./0001-foundation";
import { deviceIdentity } from "./0002-device-identity";
import { staffCredentials } from "./0003-staff-credentials";
import { checkoutDrafts } from "./0004-checkout-drafts";
import { signedCommands } from "./0005-signed-commands";
import { checkoutCoSigner } from "./0006-checkout-co-signer";
import { checkoutDraftCounter } from "./0007-checkout-draft-counter";
import { pinLockUptime } from "./0008-pin-lock-uptime";
import { staffCredentialRole } from "./0009-staff-credential-role";
import { offlineAuthority } from "./0010-offline-authority";
import { checkoutDiscountCoSigner } from "./0011-checkout-discount-co-signer";
import { tillShifts } from "./0012-till-shifts";
import { deviceEnrollmentDisplay } from "./0013-device-enrollment-display";
import { offlineJournal } from "./0014-offline-journal";
import { enrollmentStatusCache } from "./0015-enrollment-status-cache";
import { offlineJournalSync } from "./0016-offline-journal-sync";
import { offlineJournalRecovery } from "./0017-offline-journal-recovery";
import { storeRestore } from "./0018-store-restore";
import { offlineSupportRecords } from "./0019-offline-support-records";
import { tillShiftPayoutKind } from "./0020-till-shift-payout-kind";
import { storeRestoreTimeVerified } from "./0021-store-restore-time-verified";
import { trustedClock } from "./0022-trusted-clock";
import { offlineTillShifts } from "./0023-offline-till-shifts";
import { offlineSaleReceipts } from "./0024-offline-sale-receipts";
import { cardNotUsed } from "./0025-card-not-used";
import { offlineReceiptNumbers } from "./0026-offline-receipt-numbers";
import { hoursAcknowledgements } from "./0027-hours-acknowledgements";
import { offlineCardCarts } from "./0028-offline-card-carts";
import { offlineReceiptPrinted } from "./0029-offline-receipt-printed";
import { enrollmentTestReceiptCache } from "./0030-enrollment-test-receipt-cache";
import { notificationCache } from "./0031-notification-cache";
import { tillShiftCustomerPaymentKind } from "./0032-till-shift-customer-payment-kind";
import { heldTestReceipt } from "./0033-held-test-receipt";

/** Append only. A released migration is never edited or reordered. */
export const migrations: readonly Migration[] = [
  foundation,
  deviceIdentity,
  staffCredentials,
  checkoutDrafts,
  signedCommands,
  checkoutCoSigner,
  checkoutDraftCounter,
  pinLockUptime,
  staffCredentialRole,
  offlineAuthority,
  checkoutDiscountCoSigner,
  tillShifts,
  deviceEnrollmentDisplay,
  offlineJournal,
  enrollmentStatusCache,
  offlineJournalSync,
  offlineJournalRecovery,
  storeRestore,
  offlineSupportRecords,
  tillShiftPayoutKind,
  storeRestoreTimeVerified,
  trustedClock,
  offlineTillShifts,
  offlineSaleReceipts,
  cardNotUsed,
  offlineReceiptNumbers,
  hoursAcknowledgements,
  offlineCardCarts,
  offlineReceiptPrinted,
  enrollmentTestReceiptCache,
  notificationCache,
  tillShiftCustomerPaymentKind,
  heldTestReceipt,
];
