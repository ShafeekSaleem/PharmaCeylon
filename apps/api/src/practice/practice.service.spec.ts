import { ForbiddenException } from "@nestjs/common";
import type { RequestUser } from "../security/interfaces/authenticated-request.interface";
import { assertWebSession } from "./practice.controller";
import { PRACTICE_SEED_STALE_MS, seedStatus } from "./practice.service";

describe("practice seed status", () => {
  const now = Date.UTC(2026, 11, 14, 8, 0, 0);
  const at = (ageMs: number) => new Date(now - ageMs);

  it("keeps ready and failed as they are", () => {
    expect(
      seedStatus({ practiceSeedStatus: "ready", createdAt: at(0) }, now),
    ).toBe("ready");
    expect(
      seedStatus({ practiceSeedStatus: null, createdAt: at(0) }, now),
    ).toBe("ready");
    expect(
      seedStatus({ practiceSeedStatus: "failed", createdAt: at(0) }, now),
    ).toBe("failed");
  });

  it("treats seeding left behind by a crash as failed", () => {
    expect(
      seedStatus({ practiceSeedStatus: "seeding", createdAt: at(60_000) }, now),
    ).toBe("seeding");
    expect(
      seedStatus(
        {
          practiceSeedStatus: "seeding",
          createdAt: at(PRACTICE_SEED_STALE_MS + 1),
        },
        now,
      ),
    ).toBe("failed");
  });
});

describe("practice session swaps", () => {
  const user = (authMethod: RequestUser["authMethod"]) =>
    ({ userId: "u", tenantId: "t", authMethod }) as RequestUser;

  it("are web only: a Bearer client is refused", () => {
    expect(() => assertWebSession(user("cookie"))).not.toThrow();
    expect(() => assertWebSession(user("bearer"))).toThrow(ForbiddenException);
  });
});
