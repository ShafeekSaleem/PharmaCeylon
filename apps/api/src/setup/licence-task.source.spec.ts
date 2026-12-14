import { licenceTask, LicenceTaskSource } from "./licence-task.source";

describe("licenceTask (OB1 A3)", () => {
  const now = new Date("2026-12-13T00:00:00Z");
  const full = {
    pharmacyLicenceNo: "PH/WP/2024/0871",
    pharmacyLicenceExpiry: new Date("2027-03-31T00:00:00Z"),
    responsiblePharmacist: "Dr. Anjali Fernando",
    pharmacistSlmcNo: "30214",
  };

  it("is complete with a current licence and a pharmacist with an SLMC number", () => {
    const task = licenceTask(full, now);
    expect(task).toMatchObject({
      key: "licence_pharmacist",
      complete: true,
      optional: true,
    });
    expect(task.facts).toEqual([
      {
        label: "NMRA licence",
        value: "PH/WP/2024/0871, expires 2027-03-31",
        ok: true,
      },
      {
        label: "Responsible pharmacist",
        value: "Dr. Anjali Fernando, SLMC 30214",
        ok: true,
      },
    ]);
  });

  it("stays open while anything is missing and warns 60 days before expiry", () => {
    expect(
      licenceTask({ ...full, pharmacistSlmcNo: null }, now).complete,
    ).toBe(false);
    expect(licenceTask({ ...full, pharmacyLicenceNo: " " }, now).facts?.[0])
      .toMatchObject({ value: "Not added", ok: false });
    const soon = licenceTask(
      { ...full, pharmacyLicenceExpiry: new Date("2027-01-20T00:00:00Z") },
      now,
    );
    expect(soon.complete).toBe(true);
    expect(soon.facts?.[0].ok).toBe(false);
    const expired = licenceTask(
      { ...full, pharmacyLicenceExpiry: new Date("2026-12-01T00:00:00Z") },
      now,
    );
    expect(expired.complete).toBe(false);
    expect(expired.facts?.[0].value).toBe("PH/WP/2024/0871, expired 2026-12-01");
  });

  it("reads the branch of this tenant only", async () => {
    const findFirst = jest.fn().mockResolvedValue(null);
    const source = new LicenceTaskSource({ branch: { findFirst } } as never);
    await expect(
      source.tasks({ tenantId: "t1", branchId: "b1" }),
    ).resolves.toEqual([]);
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "b1", tenantId: "t1" } }),
    );
  });
});
