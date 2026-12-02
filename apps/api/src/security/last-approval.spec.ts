import { approvalMaterialDigest } from "./approval-material-digest";
import { lastApprovals, type ApprovalSubject } from "./last-approval";

const T = "held_adjustment" as const;
const approvedMaterial = { productId: "p", batchId: "b", kind: "lost", qty: 2, value: "20.00", payload: { qty: 2 } };
const evidence = (fields: Partial<{ id: string; documentId: string; documentVersion: number; material: object;
  approvedAt: Date; revokedAt: Date | null }> = {}) => {
  const material = fields.material ?? approvedMaterial;
  return {
    id: fields.id ?? "approval-1",
    documentId: fields.documentId ?? "doc-1",
    documentVersion: fields.documentVersion ?? 1,
    documentDigest: approvalMaterialDigest(T, material as never),
    material,
    approvedAt: fields.approvedAt ?? new Date("2026-12-01T10:00:00Z"),
    revokedAt: fields.revokedAt ?? null,
  };
};
const doc = (fields: Partial<ApprovalSubject> & { now?: object } = {}): ApprovalSubject => ({
  id: fields.id ?? "doc-1",
  approvalVersion: fields.approvalVersion ?? 1,
  executionApprovalId: fields.executionApprovalId === undefined ? "approval-1" : fields.executionApprovalId,
  material: () => (fields.now ?? approvedMaterial) as never,
});
const db = (rows: ReturnType<typeof evidence>[]) => ({
  managementApproval: { findMany: jest.fn().mockResolvedValue(rows) },
});

describe("lastApprovals", () => {
  it("reads nothing for an empty page", async () => {
    const client = db([]);
    expect((await lastApprovals(client as never, "t", T, [])).size).toBe(0);
    expect(client.managementApproval.findMany).not.toHaveBeenCalled();
  });

  it("scopes the read to the tenant, type and documents", async () => {
    const client = db([]);
    await lastApprovals(client as never, "tenant-1", T, [doc(), doc({ id: "doc-2" })]);
    expect(client.managementApproval.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: "tenant-1", documentType: T, documentId: { in: ["doc-1", "doc-2"] } },
    }));
  });

  it("says none, current, revoked", async () => {
    const result = await lastApprovals(db([
      evidence(), evidence({ id: "approval-3", documentId: "doc-3", revokedAt: new Date() }),
    ]) as never, "t", T, [doc(), doc({ id: "doc-2", executionApprovalId: null }), doc({ id: "doc-3", executionApprovalId: "approval-3" })]);
    expect(result.get("doc-1")).toEqual({ state: "current", approvedVersion: 1, approvedAt: "2026-12-01T10:00:00.000Z", changes: [] });
    expect(result.get("doc-2")).toEqual({ state: "none", approvedVersion: null, approvedAt: null, changes: [] });
    expect(result.get("doc-3")).toMatchObject({ state: "revoked", approvedVersion: 1 });
  });

  it("finds the cleared approval of a changed document and says what changed, not the values", async () => {
    const result = await lastApprovals(db([evidence()]) as never, "t", T, [doc({
      executionApprovalId: null, approvalVersion: 2,
      now: { ...approvedMaterial, qty: 1, value: "10.00", payload: { qty: 1 } },
    })]);
    expect(result.get("doc-1")).toEqual({ state: "changed", approvedVersion: 1,
      approvedAt: "2026-12-01T10:00:00.000Z", changes: ["the details", "quantity", "value"] });
  });

  it("prefers the pinned approval over a later one", async () => {
    const later = evidence({ id: "approval-2", documentVersion: 2, approvedAt: new Date("2026-12-02T10:00:00Z") });
    const result = await lastApprovals(db([later, evidence()]) as never, "t", T, [doc()]);
    expect(result.get("doc-1")).toMatchObject({ state: "current", approvedVersion: 1 });
  });
});
