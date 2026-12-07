import { DAILY_WORK_KINDS, DAILY_WORK_STEP_PERMISSIONS } from "@pharmaceylon/shared";
import { PERMISSION_KEYS } from "../security/permission-catalog";
import { dailyWorkStepPermission } from "./daily-work-kind-permissions";

describe("Daily work step permissions (W11 #145)", () => {
  it("names a step permission for every kind, and it is a real catalog key", () => {
    for (const kind of DAILY_WORK_KINDS) {
      const key = DAILY_WORK_STEP_PERMISSIONS[kind];
      expect({ kind, key, known: PERMISSION_KEYS.includes(key) }).toEqual({ kind, key, known: true });
      expect(dailyWorkStepPermission(kind)).toBe(key);
    }
  });

  it("gates stocktake review on stocktakes.review and refund approval on returns.approve", () => {
    expect(DAILY_WORK_STEP_PERMISSIONS["stocktake.approve"]).toBe("stocktakes.review");
    expect(DAILY_WORK_STEP_PERMISSIONS["sale_refund.approve"]).toBe("returns.approve");
    expect(DAILY_WORK_STEP_PERMISSIONS["held_adjustment.approve"]).toBe("inventory.write_off");
  });
});
