import { BadRequestException } from "@nestjs/common";
import { DailyWorkAssignmentService } from "./daily-work-assignment.service";

const user = { userId: "me", tenantId: "t1" } as never;

describe("Daily work phase 3: people for new work", () => {
  const service = () =>
    new DailyWorkAssignmentService({} as never, {} as never, {} as never, {} as never);

  it("refuses a kind of task that doesn't exist", async () => {
    await expect(service().pickPeopleForKind(user, "b1", "nope")).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it("lists who may do the step, best first, with no requester", async () => {
    const s = service() as any;
    jest.spyOn(s, "assertCanAssign").mockResolvedValue(undefined);
    const list = jest.spyOn(s, "listAssignees").mockResolvedValue([
      { id: "a", name: "Amal", role: "Pharmacist", eligible: true, reason: null },
      { id: "k", name: "Kumari", role: "Pharmacist", eligible: true, reason: null },
      { id: "z", name: "Zed", role: "Cashier", eligible: false, reason: "missing_permission" },
    ]);
    jest.spyOn(s, "assigneeFacts").mockResolvedValue({
      onShift: new Set(["k"]),
      inToday: new Set(),
      openTasks: new Map(),
      lastDidAt: new Map(),
    });
    const rows = await s.pickPeopleForKind(user, "b1", "stocktake.count");
    expect(list.mock.calls[0]![3]).toMatchObject({
      kind: "stocktake.count",
      approval: false,
      requester: null,
    });
    expect(rows.map((row: { id: string }) => row.id)).toEqual(["k", "a", "z"]);
  });
});
