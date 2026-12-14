import { Prisma, RoleName } from "@prisma/client";
import type { ReadinessTaskKey, SetupReadiness } from "@pharmaceylon/shared";
import {
  isWorkspaceOwner,
  setupWorkRows,
  setupWorkSource,
  wantsSetupKinds,
} from "./setup-work-source";

const branchId = "00000000-0000-4000-8000-000000000002";

type TaskOverrides = Partial<{
  complete: boolean;
  available: boolean;
  optional: boolean;
  href: string;
}>;
const task = (key: ReadinessTaskKey, o: TaskOverrides = {}) => ({
  key,
  title: `Title ${key}`,
  description: `About ${key}`,
  complete: false,
  available: true,
  href: `/somewhere/${key}`,
  ...o,
});
const readiness = (
  tasks: ReturnType<typeof task>[],
  journeyEnabled = true,
) => ({ journeyEnabled, tasks }) as unknown as SetupReadiness;

describe("setupWorkRows", () => {
  it("returns a row for each required step that is incomplete and available", () => {
    const rows = setupWorkRows(
      readiness([
        task("business_branch", { complete: true }),
        task("products"),
        task("opening_inventory", { available: false }),
        task("enroll_counter"),
      ]),
      branchId,
    );
    expect(rows.map((r) => r.kind)).toEqual(["setup.products", "setup.enroll_counter"]);
    expect(rows[0]).toMatchObject({
      id: `setup:${branchId}:products`,
      title: "Title products",
      detail: "About products",
      href: "/somewhere/products",
      action: "Continue setup",
    });
  });

  it("never turns optional steps into work", () => {
    expect(
      setupWorkRows(
        readiness([
          task("prepare_staff", { optional: true }),
          task("choose_offline_counter", { optional: true }),
        ]),
        branchId,
      ),
    ).toEqual([]);
  });

  it("sends steps that are agreed on the get-started page there, not to the settings behind them", () => {
    const rows = setupWorkRows(readiness([task("opening_inventory"), task("checkout")]), branchId);
    expect(rows.map((r) => [r.href, r.action])).toEqual([
      ["/get-started", "Open setup"],
      ["/get-started", "Open setup"],
    ]);
  });

  it("sends sales settings to its own review page (OB1 B2)", () => {
    const rows = setupWorkRows(
      readiness([task("sales_settings", { href: "/get-started/how-you-sell" })]),
      branchId,
    );
    expect(rows.map((r) => [r.href, r.action])).toEqual([["/get-started/how-you-sell", "Continue setup"]]);
  });

  it("is empty once the journey is finished, however the steps read", () => {
    expect(setupWorkRows(readiness([task("products")], false), branchId)).toEqual([]);
  });

  it("is empty when everything required is done", () => {
    expect(
      setupWorkRows(
        readiness([task("business_branch", { complete: true }), task("products", { complete: true })]),
        branchId,
      ),
    ).toEqual([]);
  });
});

describe("setupWorkSource", () => {
  const rows = setupWorkRows(readiness([task("products"), task("enroll_counter")]), branchId);

  it("is null with no rows", () => {
    expect(setupWorkSource([], new Date())).toBeNull();
  });

  it("builds one select per row with the same 16 columns every other source returns", () => {
    const createdAt = new Date("2026-11-30T00:00:00Z");
    const source = setupWorkSource(rows, createdAt) as Prisma.Sql;
    expect(source.sql.match(/SELECT/g)).toHaveLength(2);
    expect(source.sql).toContain("UNION ALL");
    expect(source.values).toEqual(
      expect.arrayContaining([`setup:${branchId}:products`, "setup.enroll_counter", createdAt]),
    );
    // Columns per select: 9 text + created_at + due_at + owner + approval flags + priority.
    const first = source.sql.split("UNION ALL")[0]!;
    expect(first).toContain("'setup'::text");
    expect(first).toContain("NULL::timestamp");
    expect(first).toContain("false, false, false, 2");
  });
});

describe("wantsSetupKinds", () => {
  it("reads setup when nothing narrows the scan", () => {
    expect(wantsSetupKinds(undefined, undefined)).toBe(true);
  });
  it("skips the readiness read for scans of other kinds", () => {
    expect(wantsSetupKinds(["stocktake.post"], undefined)).toBe(false);
    expect(wantsSetupKinds(undefined, "sale_refund.approve")).toBe(false);
    expect(wantsSetupKinds([], undefined)).toBe(false);
  });
  it("reads setup when a setup kind is asked for", () => {
    expect(wantsSetupKinds(["setup.products"], undefined)).toBe(true);
    expect(wantsSetupKinds(undefined, "setup.enroll_counter")).toBe(true);
  });
});

describe("isWorkspaceOwner", () => {
  const as = (...roles: RoleName[]) => ({
    branchRoles: roles.map((role) => ({ role })),
  }) as never;
  it("is true for an owner at any branch", () => {
    expect(isWorkspaceOwner(as(RoleName.manager, RoleName.owner))).toBe(true);
  });
  it("is false for managers and everyone else", () => {
    expect(isWorkspaceOwner(as(RoleName.manager, RoleName.pharmacist))).toBe(false);
  });
});
