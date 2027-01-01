import type { TerminalIdentity } from "@pharmaceylon/shared";
import {
  enrollmentOfflineBackupSchema,
  heldTestReceiptSchema,
  testReceiptFactSchema,
  type EnrollmentOfflineBackup,
  type HeldTestReceipt,
  type TestReceiptFact,
} from "../../shared/ipc-contract";
import type { PosDatabase } from "../db/database";
import { DeviceKey } from "./device-key";

export type EnrollmentStatusCache = {
  fetchedAt: string;
  counterLabel: string | null;
  offlineBackup: EnrollmentOfflineBackup;
};

export type EnrollmentStatus = "pending" | "active" | "revoked" | "retired";

export type DeviceIdentity = {
  status: EnrollmentStatus;
  apiBaseUrl: string;
  identity: TerminalIdentity;
  branchName: string;
  /** Branch short code from tenant context when enrolled (for display on This counter). */
  branchCode: string;
  registerId: string;
  tillId: string;
  counterLabel: string;
  label: string;
  publicKeyHex: string;
  enrolledByUserId: string;
  /** Enroller display name when known (same as `enrolledByUserId` at finish). */
  enrolledByName: string | null;
  createdAt: string;
  enrolledAt: string | null;
  statusCheckedAt: string | null;
};

type Row = {
  status: EnrollmentStatus;
  api_base_url: string;
  tenant_id: string;
  branch_id: string;
  branch_name: string;
  branch_code: string;
  terminal_id: string;
  enrollment_id: string;
  key_id: string;
  register_id: string;
  till_id: string;
  counter_label: string;
  label: string;
  public_key_hex: string;
  private_key_pkcs8: Buffer;
  enrolled_by_user_id: string;
  enrolled_by_name: string | null;
  created_at: string;
  enrolled_at: string | null;
  status_checked_at: string | null;
  enrollment_status_fetched_at: string | null;
  enrollment_status_counter_label: string | null;
  enrollment_offline_backup_json: string | null;
  enrollment_status_enrollment_id: string | null;
  enrollment_last_test_receipt_json: string | null;
  enrollment_held_test_receipt_json: string | null;
};

const parseTestReceipt = (json: string | null): TestReceiptFact | null => {
  if (!json) return null;
  try {
    return testReceiptFactSchema.parse(JSON.parse(json));
  } catch {
    return null;
  }
};

const parseHeldTestReceipt = (json: string | null): HeldTestReceipt | null => {
  if (!json) return null;
  try {
    return heldTestReceiptSchema.parse(JSON.parse(json));
  } catch {
    return null;
  }
};

const toIdentity = (row: Row): DeviceIdentity => ({
  status: row.status,
  apiBaseUrl: row.api_base_url,
  identity: {
    tenantId: row.tenant_id,
    branchId: row.branch_id,
    terminalId: row.terminal_id,
    enrollmentId: row.enrollment_id,
    keyId: row.key_id,
  },
  branchName: row.branch_name,
  branchCode: row.branch_code,
  registerId: row.register_id,
  tillId: row.till_id,
  counterLabel: row.counter_label,
  label: row.label,
  publicKeyHex: row.public_key_hex,
  enrolledByUserId: row.enrolled_by_user_id,
  enrolledByName: row.enrolled_by_name,
  createdAt: row.created_at,
  enrolledAt: row.enrolled_at,
  statusCheckedAt: row.status_checked_at,
});

/** Reads and writes the single `device_identity` row in the encrypted database. */
export class DeviceStore {
  constructor(private readonly db: PosDatabase) {}

  private row(): Row | undefined {
    return this.db
      .prepare("SELECT * FROM device_identity WHERE id = 1")
      .get() as Row | undefined;
  }

  read(): DeviceIdentity | null {
    const row = this.row();
    return row ? toIdentity(row) : null;
  }

  /** The signing key for the stored enrollment; checked against its pinned public key. */
  key(): DeviceKey | null {
    const row = this.row();
    return row
      ? DeviceKey.fromStored(
          row.key_id,
          row.private_key_pkcs8,
          row.public_key_hex,
        )
      : null;
  }

  savePending(input: {
    apiBaseUrl: string;
    identity: TerminalIdentity;
    branchName: string;
    branchCode: string;
    registerId: string;
    tillId: string;
    counterLabel: string;
    label: string;
    key: DeviceKey;
    enrolledByUserId: string;
    enrolledByName: string;
    now: Date;
  }): void {
    if (input.key.keyId !== input.identity.keyId)
      throw new Error("Key does not match the enrollment identity.");
    const existing = this.row();
    if (
      existing &&
      existing.status !== "revoked" &&
      existing.status !== "retired"
    )
      throw new Error("This device already has an enrollment.");
    this.db
      .transaction(() => {
        this.db.prepare("DELETE FROM device_identity WHERE id = 1").run();
        this.db
          .prepare(
            `INSERT INTO device_identity (id, status, api_base_url, tenant_id, branch_id, branch_name, branch_code, terminal_id,
             enrollment_id, key_id, register_id, till_id, counter_label, label, public_key_hex, private_key_pkcs8,
             enrolled_by_user_id, enrolled_by_name, created_at)
           VALUES (1, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            input.apiBaseUrl,
            input.identity.tenantId,
            input.identity.branchId,
            input.branchName,
            input.branchCode,
            input.identity.terminalId,
            input.identity.enrollmentId,
            input.identity.keyId,
            input.registerId,
            input.tillId,
            input.counterLabel,
            input.label,
            input.key.publicKeyHex,
            input.key.exportPkcs8(),
            input.enrolledByUserId,
            input.enrolledByName,
            input.now.toISOString(),
          );
      })
      .immediate();
  }

  /** Records what the server says about this enrollment. */
  setStatus(status: Exclude<EnrollmentStatus, "pending">, now: Date): void {
    this.db
      .prepare(
        `UPDATE device_identity SET status = ?, status_checked_at = ?,
           enrolled_at = CASE WHEN ? = 'active' AND enrolled_at IS NULL THEN ? ELSE enrolled_at END
         WHERE id = 1`,
      )
      .run(status, now.toISOString(), status, now.toISOString());
  }

  /** Only a pending attempt the server never accepted may be discarded. */
  discardPending(): void {
    this.db
      .prepare(
        "DELETE FROM device_identity WHERE id = 1 AND status = 'pending'",
      )
      .run();
  }

  recordSessionOpened(input: {
    workSessionId: string;
    staffUserId: string;
    staffName: string;
    enrollmentId: string;
    now: Date;
  }): void {
    this.db
      .prepare(
        `INSERT INTO staff_session_log (work_session_id, staff_user_id, staff_name, enrollment_id, opened_at)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        input.workSessionId,
        input.staffUserId,
        input.staffName,
        input.enrollmentId,
        input.now.toISOString(),
      );
  }

  /** Last server enrollment status for offline restarts (scoped to the current enrollment row). */
  readEnrollmentStatusCache(): EnrollmentStatusCache | null {
    const row = this.row();
    if (
      !row?.enrollment_offline_backup_json ||
      !row.enrollment_status_fetched_at ||
      !row.enrollment_status_enrollment_id ||
      row.enrollment_status_enrollment_id !== row.enrollment_id
    )
      return null;
    let offlineBackup: EnrollmentOfflineBackup;
    try {
      offlineBackup = enrollmentOfflineBackupSchema.parse(
        JSON.parse(row.enrollment_offline_backup_json),
      );
    } catch {
      return null;
    }
    return {
      fetchedAt: row.enrollment_status_fetched_at,
      counterLabel: row.enrollment_status_counter_label,
      offlineBackup,
    };
  }

  saveEnrollmentStatusCache(
    enrollmentId: string,
    input: EnrollmentStatusCache,
  ): void {
    this.db
      .prepare(
        `UPDATE device_identity SET
           enrollment_status_fetched_at = ?,
           enrollment_status_counter_label = ?,
           enrollment_offline_backup_json = ?,
           enrollment_status_enrollment_id = ?
         WHERE id = 1 AND enrollment_id = ?`,
      )
      .run(
        input.fetchedAt,
        input.counterLabel,
        JSON.stringify(input.offlineBackup),
        enrollmentId,
        enrollmentId,
      );
  }

  /**
   * The last test receipt confirmed at this enrollment, confirmed here or reported by the server.
   * The row is this enrollment's (a new enrollment replaces it), so no status fetch is needed.
   */
  readLastTestReceipt(): TestReceiptFact | null {
    return parseTestReceipt(this.row()?.enrollment_last_test_receipt_json ?? null);
  }

  /** Records the last test receipt confirmed at this enrollment. */
  saveLastTestReceipt(enrollmentId: string, fact: TestReceiptFact): void {
    this.db
      .prepare(
        `UPDATE device_identity SET enrollment_last_test_receipt_json = ?
         WHERE id = 1 AND enrollment_id = ?`,
      )
      .run(JSON.stringify(fact), enrollmentId);
  }

  /** A test receipt that came out before anyone was signed in to this enrollment. */
  readHeldTestReceipt(): HeldTestReceipt | null {
    return parseHeldTestReceipt(
      this.row()?.enrollment_held_test_receipt_json ?? null,
    );
  }

  saveHeldTestReceipt(enrollmentId: string, held: HeldTestReceipt): void {
    this.db
      .prepare(
        `UPDATE device_identity SET enrollment_held_test_receipt_json = ?
         WHERE id = 1 AND enrollment_id = ?`,
      )
      .run(JSON.stringify(held), enrollmentId);
  }

  clearEnrollmentStatusCache(): void {
    this.db
      .prepare(
        `UPDATE device_identity SET
           enrollment_status_fetched_at = NULL,
           enrollment_status_counter_label = NULL,
           enrollment_offline_backup_json = NULL,
           enrollment_status_enrollment_id = NULL,
           enrollment_last_test_receipt_json = NULL
         WHERE id = 1`,
      )
      .run();
  }

  /** Fills branch code and enroller name on older rows when the app learns them (online refresh). */
  patchEnrollmentDisplay(input: {
    branchCode?: string;
    enrolledByName?: string | null;
    counterLabel?: string;
  }): void {
    const sets: string[] = [];
    const values: unknown[] = [];
    if (input.branchCode !== undefined && input.branchCode !== "") {
      sets.push("branch_code = ?");
      values.push(input.branchCode);
    }
    if (input.enrolledByName !== undefined) {
      sets.push("enrolled_by_name = ?");
      values.push(input.enrolledByName);
    }
    if (input.counterLabel !== undefined && input.counterLabel !== "") {
      sets.push("counter_label = ?");
      values.push(input.counterLabel);
    }
    if (!sets.length) return;
    this.db.prepare(`UPDATE device_identity SET ${sets.join(", ")} WHERE id = 1`).run(...values);
  }

  recordSessionClosed(workSessionId: string, reason: string, now: Date): void {
    this.db
      .prepare(
        "UPDATE staff_session_log SET closed_at = ?, close_reason = ? WHERE work_session_id = ? AND closed_at IS NULL",
      )
      .run(now.toISOString(), reason, workSessionId);
  }

  /** A session left open by a crash or power cut; the server still holds the binding. */
  openSession(): {
    workSessionId: string;
    staffUserId: string;
    staffName: string;
  } | null {
    const row = this.db
      .prepare(
        `SELECT work_session_id, staff_user_id, staff_name FROM staff_session_log
         WHERE closed_at IS NULL ORDER BY opened_at DESC LIMIT 1`,
      )
      .get() as
      | { work_session_id: string; staff_user_id: string; staff_name: string }
      | undefined;
    return row
      ? {
          workSessionId: row.work_session_id,
          staffUserId: row.staff_user_id,
          staffName: row.staff_name,
        }
      : null;
  }
}
