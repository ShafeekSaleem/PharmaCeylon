import { describe, expect, it } from "@jest/globals";
import type { CounterWorkItem } from "../../shared/ipc-contract";
import { trailLine, waitingAge } from "./counter-work-display";

const time = (at: Date) => `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;

describe("waitingAge", () => {
  const now = new Date(2026, 10, 30, 15, 0);
  it("shows today's work by its time", () => {
    expect(waitingAge(new Date(2026, 10, 30, 9, 5).toISOString(), time, now)).toEqual({ text: "09:05", late: false });
  });
  it("counts whole days, and is late only past two", () => {
    expect(waitingAge(new Date(2026, 10, 29, 23, 0).toISOString(), time, now)).toEqual({ text: "1 day waiting", late: false });
    expect(waitingAge(new Date(2026, 10, 28, 9, 0).toISOString(), time, now)).toEqual({ text: "2 days waiting", late: false });
    expect(waitingAge(new Date(2026, 10, 27, 9, 0).toISOString(), time, now)).toEqual({ text: "3 days waiting", late: true });
  });
});

describe("trailLine", () => {
  const base = {
    kind: "prepared_receipt",
    requested: { name: "Kasun Jayasinghe", at: new Date(2026, 9, 29, 10).toISOString() },
    approved: { name: "Dilini Fernando", at: new Date(2026, 9, 29, 12).toISOString() },
    dispatched: null,
    approval: { evidenceId: "x", approvedVersion: 3, currentVersion: 3, state: "matches", changes: [] },
  } as unknown as CounterWorkItem;

  it("says who asked, who approved which version, and that nothing changed", () => {
    expect(trailLine(base)).toBe(
      "Requested by Kasun J., 29 Oct · approved v3 by Dilini F. on the web, 29 Oct · unchanged since approval",
    );
  });
  it("leaves out 'unchanged' once the document moved on", () => {
    const changed = { ...base, approval: { ...base.approval, state: "changed", currentVersion: 4 } } as CounterWorkItem;
    expect(trailLine(changed)).not.toContain("unchanged");
  });
  it("names the dispatcher for a transfer in", () => {
    const tr = { ...base, kind: "transfer_receive", approved: null, dispatched: { name: "Ashan Kumara", at: null } } as unknown as CounterWorkItem;
    expect(trailLine(tr)).toBe("Requested by Kasun J., 29 Oct · dispatched by Ashan K. · unchanged since approval");
  });
  it("says when no approval was needed", () => {
    const imp = { ...base, kind: "import_stock", approved: null,
      approval: { ...base.approval, state: "not_needed", approvedVersion: null } } as unknown as CounterWorkItem;
    expect(trailLine(imp)).toBe("Staged by Kasun J., 29 Oct · no approval needed");
  });
});
