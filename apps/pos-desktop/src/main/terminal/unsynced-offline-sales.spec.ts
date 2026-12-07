import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SecretProtector } from "../db/key-store";
import { migrations } from "../db/migrations";
import { openLocalStore, type LocalStore } from "../local-store";
import { unsyncedOfflineSales } from "./offline-journal";

const protector: SecretProtector = {
  isAvailable: () => true,
  protect: (p) => Buffer.from(p),
  unprotect: (b) => b.toString(),
};
const enrollmentId = randomUUID();
let dir: string;
let local: LocalStore;
let sequence = 0;

/** One offline sale as the sale service records it: its journal entry and its receipt. */
function sale(totalMinor: number, sync: "pending" | "synced" | "failed", enrollment = enrollmentId) {
  const commandId = randomUUID();
  sequence += 1;
  local.db
    .prepare(
      `INSERT INTO offline_journal_command (command_id, enrollment_id, sequence, previous_hash, payload_hash, envelope_json, sync_status, created_at)
       VALUES (?, ?, ?, NULL, ?, '{}', ?, ?)`,
    )
    .run(commandId, enrollment, sequence, randomBytes(32).toString("hex"), sync, new Date().toISOString());
  local.db
    .prepare(
      `INSERT INTO offline_sale_receipt (checkout_draft_id, enrollment_id, command_id, receipt_number, receipt_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(randomUUID(), enrollment, commandId, `R-${sequence}`, JSON.stringify({ totalMinor }), new Date().toISOString());
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pos-unsynced-sales-"));
  local = openLocalStore(dir, protector, migrations);
});
afterEach(() => {
  local.db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("unsyncedOfflineSales (W9 #71)", () => {
  it("is zero with nothing recorded", () => {
    expect(unsyncedOfflineSales(local.db, enrollmentId)).toEqual({ count: 0, totalMinor: 0 });
  });

  it("counts offline sales the server hasn't accepted, with their receipt total", () => {
    sale(12_500, "synced");
    sale(4_050, "pending");
    sale(10_000, "failed");
    sale(99_999, "pending", randomUUID());
    expect(unsyncedOfflineSales(local.db, enrollmentId)).toEqual({ count: 2, totalMinor: 14_050 });
  });
});
