import { auditProvenance, hasProvenance, provenanceFilters } from "./audit-provenance";

const T = "11111111-1111-4111-8111-111111111111";
const S = "22222222-2222-4222-8222-222222222222";
const U = "33333333-3333-4333-8333-333333333333";

describe("auditProvenance (W10 #72)", () => {
  it("reads counter, command and people from the payload keys services write", () => {
    const p = auditProvenance({
      entityName: "sale",
      entityId: "x",
      payload: {
        terminalId: T,
        saleCommandId: "cmd",
        requestedByUserId: "req",
        approverUserId: "appr",
        executedByUserId: "exec",
      },
    });
    expect(p).toEqual({
      terminalId: T,
      enrollmentId: null,
      shiftId: null,
      commandId: "cmd",
      requestedByUserId: "req",
      approvedByUserId: "appr",
      executedByUserId: "exec",
    });
    expect(hasProvenance(p)).toBe(true);
  });

  it("takes the shift from a till_shift event's own id, and the closer as executor", () => {
    const p = auditProvenance({
      entityName: "till_shift",
      entityId: S,
      payload: { closedByUserId: U, closeKind: "assisted" },
    });
    expect(p.shiftId).toBe(S);
    expect(p.executedByUserId).toBe(U);
  });

  it("is empty for an event with no counter context, or a non-object payload", () => {
    expect(hasProvenance(auditProvenance({ entityName: "product", entityId: "p", payload: { name: "x" } }))).toBe(false);
    expect(hasProvenance(auditProvenance({ entityName: "product", entityId: "p", payload: null }))).toBe(false);
  });
});

describe("provenanceFilters", () => {
  it("matches a shift by payload key or by the shift entity itself", () => {
    expect(provenanceFilters({ shiftId: S })).toEqual([
      {
        OR: [
          { payload: { path: ["shiftId"], equals: S } },
          { entityName: "till_shift", entityId: S },
        ],
      },
    ]);
  });

  it("matches a person as actor, requester, approver or executor", () => {
    const [filter] = provenanceFilters({ personUserId: U });
    expect(filter!.OR).toEqual(
      expect.arrayContaining([
        { actorUserId: U },
        { payload: { path: ["requestedByUserId"], equals: U } },
        { payload: { path: ["approvedByUserId"], equals: U } },
        { payload: { path: ["executedByUserId"], equals: U } },
      ]),
    );
  });

  it("matches nothing for a value that is not an id", () => {
    expect(provenanceFilters({ terminalId: "nope" })).toEqual([{ id: { in: [] } }]);
  });

  it("adds nothing without filters", () => {
    expect(provenanceFilters({})).toEqual([]);
  });
});
