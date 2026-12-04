import {
  addDays,
  branchesWithoutPharmacist,
  daysLeft,
  expiresSoon,
  isSlmcNumber,
  normaliseSlmcNumber,
  sortRegistrations,
  type PharmacistRegistration,
} from "./registration-model";

const reg = (over: Partial<PharmacistRegistration> = {}): PharmacistRegistration => ({
  id: "r1",
  userId: "u1",
  fullName: "Dilini F.",
  email: "d@x.lk",
  accountActive: true,
  slmcNumber: "PH/1",
  expiresOn: "2027-06-30",
  status: "current",
  recordedByUserId: "owner",
  recordedAt: "2026-01-01T00:00:00.000Z",
  revokedAt: null,
  revokedByUserId: null,
  revocationReason: null,
  ...over,
});

describe("SLMC registration model (#301)", () => {
  it("counts days across month ends", () => {
    expect(addDays("2026-12-20", 30)).toBe("2027-01-19");
    expect(daysLeft(reg({ expiresOn: "2026-12-04" }), "2026-12-04")).toBe(0);
    expect(daysLeft(reg({ expiresOn: "2027-01-03" }), "2026-12-04")).toBe(30);
  });

  it("flags only current registrations lapsing within 30 days", () => {
    const today = "2026-12-04";
    expect(expiresSoon(reg({ expiresOn: "2027-01-03" }), today)).toBe(true);
    expect(expiresSoon(reg({ expiresOn: "2027-01-04" }), today)).toBe(false);
    expect(expiresSoon(reg({ expiresOn: "2026-12-10", status: "revoked" }), today)).toBe(false);
  });

  it("lists current first, then expired, then revoked, newest first within each", () => {
    const rows = sortRegistrations([
      reg({ id: "revoked", status: "revoked" }),
      reg({ id: "old", recordedAt: "2025-01-01T00:00:00.000Z" }),
      reg({ id: "expired", status: "expired" }),
      reg({ id: "new", recordedAt: "2026-06-01T00:00:00.000Z" }),
    ]);
    expect(rows.map((r) => r.id)).toEqual(["new", "old", "expired", "revoked"]);
  });

  it("finds branches where no active, assigned staff member holds a current registration", () => {
    const branches = [
      { id: "b1", name: "Colombo" },
      { id: "b2", name: "Galle" },
      { id: "b3", name: "Kandy" },
    ];
    const staff = [
      { id: "u1", isActive: true, userBranchRoles: [{ branchId: "b1" }] },
      // Registered, but the account is off.
      { id: "u2", isActive: false, userBranchRoles: [{ branchId: "b2" }] },
      // Expired registration.
      { id: "u3", isActive: true, userBranchRoles: [{ branchId: "b3" }] },
    ];
    const rows = [
      reg({ userId: "u1" }),
      reg({ id: "r2", userId: "u2" }),
      reg({ id: "r3", userId: "u3", status: "expired" }),
    ];
    expect(branchesWithoutPharmacist(branches, staff, rows).map((b) => b.name)).toEqual(["Galle", "Kandy"]);
    // An inactive membership the API reports counts as no registration.
    expect(
      branchesWithoutPharmacist(branches, staff, [reg({ userId: "u1", accountActive: false })]).map((b) => b.id),
    ).toEqual(["b1", "b2", "b3"]);
  });

  it("normalises and checks numbers the way the API does", () => {
    expect(normaliseSlmcNumber("  ph/1234 ")).toBe("PH/1234");
    expect(isSlmcNumber("PH/1234")).toBe(true);
    expect(isSlmcNumber("-PH")).toBe(false);
    expect(isSlmcNumber("PH 12")).toBe(false);
    expect(isSlmcNumber("A".repeat(33))).toBe(false);
  });
});
