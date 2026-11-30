import { PERMISSION_KEY } from "../security/decorators/require-permission.decorator";
import { SalesQueuesController } from "./sales-queues.controller";

const permissionsFor = (
  method:
    | "incidentNotes"
    | "incidentNoteByRecordId"
    | "paymentRecovery"
    | "paymentRecoveryByAttemptId"
    | "collectedMoney"
    | "collectedMoneyByPaymentId",
) => Reflect.getMetadata(PERMISSION_KEY, SalesQueuesController.prototype[method]);

describe("SalesQueuesController permissions", () => {
  it.each([
    "incidentNotes",
    "incidentNoteByRecordId",
    "paymentRecovery",
    "paymentRecoveryByAttemptId",
    "collectedMoney",
    "collectedMoneyByPaymentId",
  ] as const)("%s requires tenant.management", (method) => {
    expect(permissionsFor(method)).toEqual(["tenant.management"]);
  });
});