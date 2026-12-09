import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { authority, expected, identity, NOW, seedDevice, seedPin, sellOffline, windowsUser } from "../backup/backup.kit";
import { migrations } from "../db/migrations";
import { openLocalStore, type LocalStore } from "../local-store";
import { installOfflineAuthority } from "../terminal/offline-authority";
import { describeHold, updateHolds } from "./update-holds";

let dir: string;
let local: LocalStore;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pos-update-holds-"));
  local = openLocalStore(join(dir, "data"), windowsUser("cashier-pc\\pos"), migrations);
});
afterEach(() => {
  local.db.close();
  rmSync(dir, { recursive: true, force: true });
});

const at = new Date(NOW).toISOString();

describe("what holds an app update", () => {
  it("nothing, on a counter with nothing waiting for the server", () => {
    seedDevice(local.db);
    expect(updateHolds(local.db, identity.enrollmentId)).toEqual([]);
    expect(updateHolds(local.db, null)).toEqual([]);
  });

  it("offline sales the server has not accepted, while the outage is still open", () => {
    seedDevice(local.db);
    seedPin(local.db);
    const installed = authority(1, NOW - 60_000);
    expect(installOfflineAuthority(local.db, installed, expected(NOW))).toBe("installed");
    sellOffline(local.db, installed, 2);

    const holds = updateHolds(local.db, identity.enrollmentId);
    expect(holds.map((h) => h.kind)).toEqual(["draining"]);
    expect(describeHold(holds[0]!)).toMatch(/still sending/);
  });

  it("online sales and signed actions with no confirmed outcome", () => {
    const sale = local.db.prepare(
      `INSERT INTO checkout_draft (id, work_session_id, staff_user_id, request_json, total_minor, status, created_at, updated_at)
       VALUES (?, 'ws', 'staff', '{"items":[]}', 100, ?, ?, ?)`,
    );
    sale.run("a", "submitted", at, at);
    sale.run("b", "uncertain", at, at);
    sale.run("c", "completed", at, at);
    sale.run("d", "refused", at, at);
    const action = local.db.prepare(
      `INSERT INTO signed_command (command_id, operation, staff_user_id, envelope_json, attendance_proof_id, status, created_at, updated_at)
       VALUES (?, 'refund', 'staff', '{}', 'proof', ?, ?, ?)`,
    );
    action.run("x", "uncertain", at, at);
    action.run("y", "receipted", at, at);

    const holds = updateHolds(local.db, null);
    expect(holds).toEqual([
      { kind: "unconfirmed_sales", count: 2 },
      { kind: "unconfirmed_actions", count: 1 },
    ]);
    expect(holds.map(describeHold)).toEqual([
      "2 sales have no confirmed outcome. Confirm them on Sell first.",
      "1 action has no confirmed outcome. Retry it first.",
    ]);
  });

  it("a journal that disagrees with the server's", () => {
    seedDevice(local.db);
    local.db
      .prepare(
        `INSERT INTO offline_journal_sync (enrollment_id, issue_code, updated_at) VALUES (?, 'JOURNAL_MISMATCH', ?)
         ON CONFLICT (enrollment_id) DO UPDATE SET issue_code = 'JOURNAL_MISMATCH'`,
      )
      .run(identity.enrollmentId, at);
    expect(updateHolds(local.db, identity.enrollmentId).map((h) => h.kind)).toContain("journal_recovery");
  });
});
