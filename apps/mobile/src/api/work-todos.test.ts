import type { ApiClient } from "./client";
import {
  createRoutine,
  createTodo,
  deleteTodo,
  markWorkDone,
  stopRoutine,
  undoWorkDone,
} from "./work-todos";

const ROUTINE = "routine:3f0c3c3a-8a8b-4c4f-9d2e-0b1f2a3c4d5e:2026-12-21";

describe("To-dos and routines (phone Work phase 4)", () => {
  it("adds a to-do with the title and note trimmed, leaving out what wasn't given", async () => {
    const post = jest.fn(async () => ({ id: "t1", itemId: "todo:t1" }));
    const client = { post } as unknown as ApiClient;
    await createTodo(client, "b1", { title: "  Call Hemas ", note: "   " });
    expect(post).toHaveBeenCalledWith(
      "/dashboard/work/todos",
      { title: "Call Hemas" },
      { branchId: "b1" },
    );
    await createTodo(client, "b1", {
      title: "Call Hemas",
      note: " short delivery ",
      dueAt: "2026-12-18T11:30:00.000Z",
      assigneeId: "u2",
    });
    expect(post).toHaveBeenLastCalledWith(
      "/dashboard/work/todos",
      {
        title: "Call Hemas",
        note: "short delivery",
        dueAt: "2026-12-18T11:30:00.000Z",
        assigneeId: "u2",
      },
      { branchId: "b1" },
    );
  });

  it("sets up a routine on days of the week or a day of the month", async () => {
    const post = jest.fn(async () => ({ id: "r1", firstRun: "2026-12-21" }));
    const client = { post } as unknown as ApiClient;
    await createRoutine(client, "b1", { title: "Check the fridge log", weekdays: [1, 4] });
    expect(post).toHaveBeenCalledWith(
      "/dashboard/work/routines",
      { title: "Check the fridge log", weekdays: [1, 4] },
      { branchId: "b1" },
    );
    await createRoutine(client, "b1", { title: "Pay the rent", monthDay: 1 });
    expect(post).toHaveBeenLastCalledWith(
      "/dashboard/work/routines",
      { title: "Pay the rent", monthDay: 1 },
      { branchId: "b1" },
    );
  });

  it("marks a routine's run done and undoes it, with the item id kept whole", async () => {
    const post = jest.fn(async () => ({ itemId: ROUTINE, done: true }));
    const del = jest.fn(async () => ({ itemId: ROUTINE, done: false }));
    const client = { post, delete: del } as unknown as ApiClient;
    await markWorkDone(client, "b1", ROUTINE);
    expect(post).toHaveBeenCalledWith(
      `/dashboard/work/${encodeURIComponent(ROUTINE)}/done`,
      {},
      { branchId: "b1" },
    );
    await undoWorkDone(client, "b1", ROUTINE);
    expect(del).toHaveBeenCalledWith(`/dashboard/work/${encodeURIComponent(ROUTINE)}/done`, {
      branchId: "b1",
    });
  });

  it("deletes a to-do and stops a routine", async () => {
    const del = jest.fn(async () => ({ id: "x" }));
    const client = { delete: del } as unknown as ApiClient;
    await deleteTodo(client, "b1", "t1");
    expect(del).toHaveBeenCalledWith("/dashboard/work/todos/t1", { branchId: "b1" });
    await stopRoutine(client, "b1", "r1");
    expect(del).toHaveBeenLastCalledWith("/dashboard/work/routines/r1", { branchId: "b1" });
  });
});
