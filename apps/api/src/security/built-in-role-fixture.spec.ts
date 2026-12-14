import { RoleName } from "@prisma/client";
import { readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { BUILT_IN_ROLES, defaultPermissionsForRole, PERMISSION_KEYS } from "./permission-catalog";

/**
 * M2 #398 Phase 5: the permission keys each built-in role starts with, written to a fixture the
 * phone app's tests read, so the app is tested against the same roles the API hands out. This
 * spec fails when the catalog and the fixture drift apart; run it with UPDATE_ROLE_FIXTURE=1 to
 * write the fixture again.
 *
 * An owner gets every key (`GET /tenant/my-permissions` bypass), whatever the catalog defaults.
 */
const FIXTURE = join(__dirname, "../../../../packages/shared/fixtures/built-in-role-permissions.json");

function current(): Record<string, string[]> {
  return Object.fromEntries(
    BUILT_IN_ROLES.map((role) => [
      role,
      [...(role === RoleName.owner ? PERMISSION_KEYS : defaultPermissionsForRole(role))].sort(),
    ]),
  );
}

describe("built-in role fixture (M2 Phase 5)", () => {
  it("matches the permission catalog", () => {
    const expected = current();
    if (process.env.UPDATE_ROLE_FIXTURE === "1") {
      writeFileSync(FIXTURE, `${JSON.stringify(expected, null, 2)}\n`);
    }
    expect(JSON.parse(readFileSync(FIXTURE, "utf8"))).toEqual(expected);
  });
});
