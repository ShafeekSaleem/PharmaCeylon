import { EventEmitter } from "node:events";
import type { UpdateHold } from "./update-holds";
import { UpdateService, type Updater } from "./update-service";

class FakeUpdater extends EventEmitter {
  checks = 0;
  installs: [boolean | undefined, boolean | undefined][] = [];
  next: (u: FakeUpdater) => void = (u) => void u.emit("update-not-available");
  async checkForUpdates() {
    this.checks += 1;
    this.next(this);
    return null;
  }
  quitAndInstall(silent?: boolean, runAfter?: boolean) {
    this.installs.push([silent, runAfter]);
  }
}

const quiet = { info: jest.fn(), warn: jest.fn() };

function setup(holds: UpdateHold[] = [], backup: () => Promise<void> = async () => undefined) {
  const updater = new FakeUpdater();
  const state = { holds, backups: 0 };
  const service = new UpdateService({
    updater: updater as unknown as Updater,
    currentVersion: "0.1.0",
    holds: () => state.holds,
    backup: async () => {
      state.backups += 1;
      await backup();
    },
    logger: quiet,
    now: () => 1_000,
  });
  return { updater, service, state };
}

const downloads = (version: string) => (u: FakeUpdater) => {
  u.emit("update-available", { version });
  u.emit("download-progress", { percent: 42.4 });
  u.emit("update-downloaded", { version });
};

describe("app updates on the counter", () => {
  it("are off in a development build", async () => {
    const service = new UpdateService({
      updater: null,
      currentVersion: "0.1.0",
      holds: () => [],
      backup: async () => undefined,
      logger: quiet,
    });
    await service.check();
    expect(service.status().phase).toBe("off");
    expect(await service.install()).toMatchObject({ ok: false, error: { code: "NO_UPDATE" } });
  });

  it("say when the counter is up to date", async () => {
    const { service } = setup();
    await service.check();
    expect(service.status()).toMatchObject({ phase: "idle", availableVersion: null, lastCheckedAt: 1_000, problem: null });
  });

  it("download in the background and wait for someone to install", async () => {
    const { updater, service } = setup();
    updater.next = (u) => {
      u.emit("update-available", { version: "0.2.0" });
      u.emit("download-progress", { percent: 42.4 });
    };
    await service.check();
    expect(service.status()).toMatchObject({ phase: "downloading", availableVersion: "0.2.0", percent: 42 });
    updater.emit("update-downloaded", { version: "0.2.0" });
    expect(service.status()).toMatchObject({ phase: "ready", availableVersion: "0.2.0", holds: [] });
    expect(updater.installs).toEqual([]);
  });

  it("do not check again once an update is ready", async () => {
    const { updater, service } = setup();
    updater.next = downloads("0.2.0");
    await service.check();
    await service.check();
    expect(updater.checks).toBe(1);
  });

  it("back up the store, then install silently and reopen the app", async () => {
    const { updater, service, state } = setup();
    updater.next = downloads("0.2.0");
    await service.check();
    expect(await service.install()).toEqual({ ok: true });
    expect(state.backups).toBe(1);
    expect(updater.installs).toEqual([[true, true]]);
    expect(service.status().phase).toBe("installing");
  });

  it("wait while anything has not reached the server, and say what", async () => {
    const { updater, service, state } = setup([{ kind: "unconfirmed_sales", count: 1 }]);
    updater.next = downloads("0.2.0");
    await service.check();
    expect(service.status().holds).toEqual(["1 sale has no confirmed outcome. Confirm it on Sell first."]);
    expect(await service.install()).toMatchObject({ ok: false, error: { code: "UPDATE_HELD" } });
    expect(state.backups).toBe(0);
    expect(updater.installs).toEqual([]);

    state.holds = [];
    expect(await service.install()).toEqual({ ok: true });
  });

  it("do not start when the store cannot be backed up", async () => {
    const { updater, service } = setup([], async () => {
      throw new Error("disk full");
    });
    updater.next = downloads("0.2.0");
    await service.check();
    expect(await service.install()).toMatchObject({ ok: false, error: { code: "BACKUP_FAILED" } });
    expect(updater.installs).toEqual([]);
    expect(service.status()).toMatchObject({ phase: "ready", problem: expect.stringMatching(/backed up/) });
  });

  it("report an unreachable update server as a plain fact and try again later", async () => {
    const { updater, service } = setup();
    updater.next = (u) => void u.emit("error", new Error("net::ERR_INTERNET_DISCONNECTED"));
    await service.check();
    expect(service.status()).toMatchObject({ phase: "failed", problem: expect.stringMatching(/try again/) });
    updater.next = (u) => void u.emit("update-not-available");
    await service.check();
    expect(service.status()).toMatchObject({ phase: "idle", problem: null });
  });
});
