const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

/** @typedef {import("../dist/sales-recovery-queues").SaleIncidentNoteRow} SaleIncidentNoteRow */
/** @typedef {import("../dist/sales-recovery-queues").PaymentRecoveryRow} PaymentRecoveryRow */
/** @typedef {import("../dist/sales-recovery-queues").CollectedMoneyRow} CollectedMoneyRow */

const sample = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, "..", "fixtures", "sales-recovery-queue-row-samples.json"),
    "utf8",
  ),
);

test("sales recovery fixture samples match row status fields", () => {
  assert.equal(sample.incidentNote.status, "accepted");
  assert.equal(sample.paymentRecovery.clearsOnUpload, false);
  assert.equal(sample.collectedMoney.status, "unresolved");
  assert.equal(typeof sample.collectedMoney.shiftNumber, "string");
  assert.ok(sample.collectedMoney.shiftId);
});