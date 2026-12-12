import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ApiError } from "../api/api-client";
import type { SecretProtector } from "../db/key-store";
import { migrations } from "../db/migrations";
import { openLocalStore, type LocalStore } from "../local-store";
import { CounterNotificationsService, type CounterPerson } from "./counter-notifications";

const protector: SecretProtector = {
  isAvailable: () => true,
  protect: (p) => Buffer.from(p),
  unprotect: (b) => b.toString(),
};

const notice = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  category: "system",
  severity: "warning" as const,
  title: `Notice ${id}`,
  message: null,
  requiresAction: true,
  readAt: null,
  createdAt: "2026-12-11T10:00:00.000Z",
  target: "work" as const,
  ...extra,
});

let dir: string;
let local: LocalStore;
let person: CounterPerson | null;
let request: jest.Mock;

function service() {
  return new CounterNotificationsService({
    db: local.db,
    api: { request } as never,
    person: () => person,
    now: () => new Date("2026-12-11T11:00:00.000Z"),
  });
}

const serverList = (items = [notice("n1"), notice("n2", { severity: "critical", target: "counter" })]) => ({
  items,
  unread: items.length,
  bannerEnabled: true,
  asOf: "2026-12-11T11:00:00.000Z",
});

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pos-notifications-"));
  local = openLocalStore(dir, protector, migrations);
  person = { staffUserId: "staff-1", branchId: "branch-1", online: true };
  request = jest.fn(async (method: string) => (method === "GET" ? serverList() : { done: [], failed: [] }));
});
afterEach(() => {
  local.db.close();
  rmSync(dir, { recursive: true, force: true });
});

it("reads the counter's list online for this person and branch", async () => {
  const view = await service().list();
  expect(request).toHaveBeenCalledWith("GET", "/notifications/counter", { branchId: "branch-1" });
  expect(view).toMatchObject({ unread: 2, bannerEnabled: true, offline: false, pending: 0 });
  expect(view!.items.map((item) => item.id)).toEqual(["n1", "n2"]);
});

it("shows nothing when nobody is signed in", async () => {
  person = null;
  await expect(service().list()).resolves.toBeNull();
  expect(request).not.toHaveBeenCalled();
});

it("keeps the last list through an outage, per person, and applies what was done meanwhile", async () => {
  await service().list();
  person = { staffUserId: "staff-1", branchId: "branch-1", online: false };
  const view = await service().act({ ids: ["n1"], action: "archive" });
  expect(view).toMatchObject({ offline: true, pending: 1, asOf: "2026-12-11T11:00:00.000Z" });
  expect(view!.items.map((item) => item.id)).toEqual(["n2"]);
  const read = await service().act({ ids: ["n2"], action: "read" });
  expect(read!.unread).toBe(0);
  expect(request).toHaveBeenCalledTimes(1);

  // Somebody else at the same counter never sees this person's list.
  person = { staffUserId: "staff-2", branchId: "branch-1", online: false };
  await expect(service().list()).resolves.toBeNull();
});

it("sends kept actions in order on reconnect, then reads the server's list", async () => {
  await service().list();
  person = { ...person!, online: false };
  await service().act({ ids: ["n1"], action: "snooze", preset: "tomorrow" });
  await service().act({ ids: ["n2"], action: "read" });
  person = { ...person!, online: true };
  request.mockClear();
  const view = await service().list();
  expect(request.mock.calls[0]).toEqual([
    "PATCH",
    "/notifications/counter/sync",
    {
      branchId: "branch-1",
      body: {
        ops: [
          { id: "n1", action: "snooze", preset: "tomorrow", at: expect.any(String) },
          { id: "n2", action: "read" },
        ],
      },
    },
  ]);
  expect(request.mock.calls[1][0]).toBe("GET");
  expect(view!.pending).toBe(0);
});

it("falls back to the kept list when the server can't be reached, and keeps the actions", async () => {
  await service().list();
  request.mockRejectedValue(new ApiError(0, "NETWORK", "The server could not be reached."));
  const view = await service().act({ ids: ["n1"], action: "archive" });
  expect(view).toMatchObject({ offline: true, pending: 1 });
});

it("shows nothing from a server that predates the route", async () => {
  request.mockRejectedValue(new ApiError(404, "NOT_FOUND", "Not found"));
  await expect(service().list()).resolves.toBeNull();
});

it("needs a length to snooze for", async () => {
  await expect(service().act({ ids: ["n1"], action: "snooze" })).rejects.toThrow("snooze");
});
