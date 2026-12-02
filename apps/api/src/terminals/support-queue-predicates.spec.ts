import {
  incidentNoteByRecordIdWhere,
  incidentNoteQueueVisibilityOr,
  incidentNotesWhere,
  incidentNoteTabVisibility,
} from "./support-queue-predicates";

describe("support-queue-predicates (incident notes)", () => {
  const tenantId = "00000000-0000-4000-8000-000000000001";
  const branchId = "00000000-0000-4000-8000-000000000002";
  const recordId = "00000000-0000-4000-8000-000000000003";

  it("builds list where clauses from incidentNoteTabVisibility", () => {
    for (const status of ["accepted", "held"] as const) {
      const tab = incidentNoteTabVisibility(status);
      const listWhere = incidentNotesWhere(tenantId, branchId, status);
      expect(listWhere).toMatchObject({
        tenantId,
        branchId,
        kind: "sale_incident",
        ...tab,
      });
    }
  });

  it("builds by-id OR branches from the same tab visibility helper as the list route", () => {
    expect(incidentNoteQueueVisibilityOr()).toEqual([
      incidentNoteTabVisibility("accepted"),
      incidentNoteTabVisibility("held"),
    ]);
    expect(incidentNoteByRecordIdWhere(tenantId, branchId, recordId)).toMatchObject({
      tenantId,
      branchId,
      kind: "sale_incident",
      recordId,
      OR: incidentNoteQueueVisibilityOr(),
    });
  });
});
