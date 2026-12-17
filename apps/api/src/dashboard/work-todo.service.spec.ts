import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { WorkTodoService } from "./work-todo.service";
import { routineScheduleSql, routineWorkSource, todoWorkSource } from "./work-todo-sources";

const TODO = "0b9c6c1e-2f43-4b6a-9d8e-1a2b3c4d5e6f";
const ROUTINE = "1b9c6c1e-2f43-4b6a-9d8e-1a2b3c4d5e6f";
const staff = { userId: "me", tenantId: "t1", fullName: "Kamala Silva", branchRoles: [] } as never;
const manager = {
  userId: "me",
  tenantId: "t1",
  fullName: "Nimal Perera",
  branchRoles: [{ branchId: "b1", role: "manager" }],
} as never;

function setup(opts: { item?: unknown; people?: unknown[] } = {}) {
  const tx = {
    workTodo: {
      create: jest.fn().mockResolvedValue({ id: TODO }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    workRoutine: {
      create: jest.fn().mockResolvedValue({ id: ROUTINE }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const prisma = {
    ...tx,
    workTodo: { ...tx.workTodo, findFirst: jest.fn() },
    workRoutine: { ...tx.workRoutine, findFirst: jest.fn() },
    branch: { findFirst: jest.fn().mockResolvedValue({ timezone: "Asia/Colombo" }) },
    $transaction: jest.fn(async (fn: (client: unknown) => unknown) => fn(tx)),
  };
  const access = {
    resolve: jest.fn().mockResolvedValue({ has: (key: string) => key === "tenant.management" }),
  };
  const work = { findItem: jest.fn().mockResolvedValue(opts.item) };
  const assignment = {
    pickPeopleForKind: jest.fn().mockResolvedValue(opts.people ?? []),
    assign: jest
      .fn()
      .mockResolvedValue({ item: { id: `todo:${TODO}`, assignee: { id: "kamala" } } }),
  };
  const audit = { log: jest.fn().mockResolvedValue(undefined) };
  const service = new WorkTodoService(
    prisma as never,
    access as never,
    work as never,
    assignment as never,
    audit as never,
  );
  return { prisma, tx, work, assignment, audit, service };
}

describe("Phone Work phase 4: to-dos", () => {
  it("adds a to-do for yourself without an assignment", async () => {
    const { service, tx, assignment, audit } = setup();
    const result = await service.createTodo(staff, "b1", { title: "  Call   Hemas ", note: " " });
    expect(result).toEqual({ id: TODO, itemId: `todo:${TODO}`, item: null });
    expect(tx.workTodo.create.mock.calls[0][0].data).toMatchObject({
      tenantId: "t1",
      branchId: "b1",
      title: "Call Hemas",
      note: null,
      dueAt: null,
      createdBy: "me",
    });
    expect(assignment.assign).not.toHaveBeenCalled();
    expect(audit.log.mock.calls[0][0].eventName).toBe("work_todo.created");
  });

  it("refuses an empty title and a due time out of range", async () => {
    const { service } = setup();
    await expect(service.createTodo(staff, "b1", { title: "   " })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    const past = new Date(Date.now() - 60_000).toISOString();
    await expect(
      service.createTodo(staff, "b1", { title: "x", dueAt: past }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("lets only a manager give a to-do to someone else, who must be eligible", async () => {
    const asStaff = setup();
    (asStaff.service as unknown as { access: unknown }).access = {
      resolve: jest.fn().mockResolvedValue({ has: () => false }),
    };
    await expect(
      asStaff.service.createTodo(staff, "b1", { title: "x", assigneeId: "kamala" }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const notEligible = setup({
      people: [{ id: "kamala", eligible: false, reason: "account_disabled" }],
    });
    await expect(
      notEligible.service.createTodo(manager, "b1", { title: "x", assigneeId: "kamala" }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(notEligible.tx.workTodo.create).not.toHaveBeenCalled();
  });

  it("assigns a manager's to-do and cancels it if the assignment fails", async () => {
    const ok = setup({ people: [{ id: "kamala", eligible: true, reason: null }] });
    const result = await ok.service.createTodo(manager, "b1", { title: "x", assigneeId: "kamala" });
    expect(ok.assignment.assign).toHaveBeenCalledWith(manager, "b1", `todo:${TODO}`, {
      assigneeId: "kamala",
      expectedVersion: 0,
    });
    expect(result.item).toMatchObject({ assignee: { id: "kamala" } });

    const failing = setup({ people: [{ id: "kamala", eligible: true, reason: null }] });
    failing.assignment.assign.mockRejectedValue(new ConflictException());
    await expect(
      failing.service.createTodo(manager, "b1", { title: "x", assigneeId: "kamala" }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(failing.prisma.workTodo.updateMany.mock.calls[0][0].where).toMatchObject({
      tenantId: "t1",
      id: TODO,
    });
  });

  it("marks a to-do done only from the person's own list, once", async () => {
    const hidden = setup({ item: undefined });
    await expect(hidden.service.markDone(staff, "b1", `todo:${TODO}`)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    const { service, tx, audit } = setup({
      item: { id: `todo:${TODO}`, kind: "todo.do", title: "x" },
    });
    await expect(service.markDone(staff, "b1", `todo:${TODO}`)).resolves.toEqual({
      itemId: `todo:${TODO}`,
      done: true,
    });
    expect(tx.workTodo.updateMany.mock.calls[0][0].where).toMatchObject({
      tenantId: "t1",
      id: TODO,
      doneAt: null,
      cancelledAt: null,
    });
    expect(audit.log.mock.calls[0][0].eventName).toBe("work_todo.done");
    tx.workTodo.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.markDone(staff, "b1", `todo:${TODO}`)).rejects.toBeInstanceOf(
      ConflictException,
    );
    await expect(service.markDone(staff, "b1", "po:1")).rejects.toBeInstanceOf(BadRequestException);
  });

  it("undo is for whoever marked it, or a manager", async () => {
    const { service, prisma, tx } = setup();
    prisma.workTodo.findFirst.mockResolvedValue({
      id: TODO,
      doneBy: "someone",
      doneAt: new Date(),
      title: "x",
    });
    (service as unknown as { access: unknown }).access = {
      resolve: jest.fn().mockResolvedValue({ has: () => false }),
    };
    await expect(service.undoDone(staff, "b1", `todo:${TODO}`)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    prisma.workTodo.findFirst.mockResolvedValue({
      id: TODO,
      doneBy: "me",
      doneAt: new Date(),
      title: "x",
    });
    await expect(service.undoDone(staff, "b1", `todo:${TODO}`)).resolves.toEqual({
      itemId: `todo:${TODO}`,
      done: false,
    });
    expect(tx.workTodo.updateMany.mock.calls[0][0].data).toEqual({ doneAt: null, doneBy: null });
  });
});

describe("Phone Work phase 4: routines", () => {
  it("are a manager's, with days of the week or a day of the month", async () => {
    const asStaff = setup();
    (asStaff.service as unknown as { access: unknown }).access = {
      resolve: jest.fn().mockResolvedValue({ has: () => false }),
    };
    await expect(
      asStaff.service.createRoutine(staff, "b1", { title: "Fridge log", weekdays: [1] }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const { service, tx } = setup();
    await expect(
      service.createRoutine(manager, "b1", { title: "x", weekdays: [1], monthDay: 3 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    const created = await service.createRoutine(manager, "b1", {
      title: "Fridge log",
      weekdays: [4, 1],
    });
    expect(created.id).toBe(ROUTINE);
    expect(created.firstRun).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(tx.workRoutine.create.mock.calls[0][0].data).toMatchObject({
      weekdays: [1, 4],
      monthDay: null,
      assigneeUserId: null,
    });
  });

  it("stores a finished row when a run is marked done, and refuses it twice", async () => {
    const itemId = `routine:${ROUTINE}:2026-12-14`;
    const { service, prisma, tx, audit } = setup({
      item: { id: itemId, kind: "routine.check", title: "Fridge log" },
    });
    prisma.workRoutine.findFirst.mockResolvedValue({
      id: ROUTINE,
      title: "Fridge log",
      note: null,
    });
    await service.markDone(staff, "b1", itemId);
    expect(tx.workTodo.create.mock.calls[0][0].data).toMatchObject({
      routineId: ROUTINE,
      runDate: new Date("2026-12-14T00:00:00.000Z"),
      doneBy: "me",
    });
    expect(audit.log.mock.calls[0][0].eventName).toBe("work_routine.run_done");
    tx.workTodo.create.mockRejectedValue(Object.assign(new Error("dup"), { code: "P2002" }));
    await expect(service.markDone(staff, "b1", itemId)).rejects.toBeInstanceOf(ConflictException);
  });

  it("reads the latest due run and its schedule in words", () => {
    const sql = (value: { strings: readonly string[] }) => value.strings.join("?");
    const source = sql(
      routineWorkSource(
        "t1",
        "b1",
        "me",
        false,
        new Date("2026-12-17T00:00:00Z"),
        "Asia/Colombo",
        (d) => d,
      ),
    );
    expect(source).toContain("generate_series");
    expect(source).toContain("t.run_date = run.d");
    expect(source).toContain("r.active");
    expect(sql(routineScheduleSql(Prisma.sql`r`))).toContain("of each month");
    expect(sql(todoWorkSource("t1", "b1", "me", false))).toContain("t.routine_id IS NULL");
  });
});
