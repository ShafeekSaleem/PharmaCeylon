import { MODULE_OPTIONS } from "./constants";
import { auditEntityLabel, formatAuditEventLabel } from "./utils";

describe("Daily work in the audit log (W10 #72 / W11 #145)", () => {
  it("offers Daily work as a module filter", () => {
    expect(MODULE_OPTIONS).toContainEqual({ value: "daily_work", label: "Daily work" });
  });

  it("names assignment and priority events as coordination, not approval", () => {
    expect(formatAuditEventLabel("daily_work.assigned")).toBe("Task assigned");
    expect(formatAuditEventLabel("daily_work.unassigned")).toBe("Task unassigned");
    expect(formatAuditEventLabel("daily_work.priority_set")).toBe("Task priority changed");
    expect(formatAuditEventLabel("daily_work.priority_reset")).toBe("Task priority reset to automatic");
    expect(auditEntityLabel("daily_work_item")).toBe("Daily work task");
  });
});
