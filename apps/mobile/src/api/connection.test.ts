import type { AppStateStatus } from "react-native";
import { createConnectionMonitor, healthProbe, OFFLINE_CHECK_MS, ONLINE_CHECK_MS } from "./connection";

type Listener = (state: AppStateStatus) => void;

function fakeTimers() {
  let next = 1;
  const pending = new Map<number, { run: () => void; ms: number }>();
  return {
    timers: {
      setTimeout: (run: () => void, ms: number) => {
        const id = next++;
        pending.set(id, { run, ms });
        return id;
      },
      clearTimeout: (handle: unknown) => void pending.delete(handle as number),
    },
    pending,
    fire() {
      const first = [...pending.entries()][0];
      if (!first) throw new Error("nothing is waiting");
      pending.delete(first[0]);
      first[1].run();
    },
  };
}

function fakeAppState(current: AppStateStatus = "active") {
  const listeners = new Set<Listener>();
  return {
    currentState: current,
    addEventListener: (_type: "change", listener: Listener) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    },
    emit: (state: AppStateStatus) => listeners.forEach((listener) => listener(state)),
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("createConnectionMonitor (phone app review, Phase 0)", () => {
  it("starts unknown and follows what each call reports", () => {
    const monitor = createConnectionMonitor({ probe: async () => true });
    const seen: string[] = [];
    monitor.subscribe(() => seen.push(monitor.getState()));
    expect(monitor.getState()).toBe("unknown");
    monitor.report(false);
    monitor.report(false);
    monitor.report(true);
    expect(seen).toEqual(["offline", "online"]);
  });

  it("looks once at a time and treats a failed look as offline", async () => {
    let calls = 0;
    const monitor = createConnectionMonitor({
      probe: async () => {
        calls += 1;
        throw new Error("boom");
      },
    });
    const [a, b] = await Promise.all([monitor.check(), monitor.check()]);
    expect([a, b]).toEqual([false, false]);
    expect(calls).toBe(1);
    expect(monitor.getState()).toBe("offline");
  });

  it("looks on screen, sooner while offline, and stops in the background", async () => {
    const clock = fakeTimers();
    const answers = [false, true];
    const probe = jest.fn(async () => answers.shift() ?? true);
    const monitor = createConnectionMonitor({ probe, timers: clock.timers });
    const appState = fakeAppState("active");
    const stop = monitor.start(appState);

    await flush();
    expect(probe).toHaveBeenCalledTimes(1);
    expect(monitor.getState()).toBe("offline");
    expect([...clock.pending.values()].map((entry) => entry.ms)).toEqual([OFFLINE_CHECK_MS]);

    clock.fire();
    await flush();
    expect(monitor.getState()).toBe("online");
    expect([...clock.pending.values()].map((entry) => entry.ms)).toEqual([ONLINE_CHECK_MS]);

    appState.emit("background");
    expect(clock.pending.size).toBe(0);

    appState.emit("active");
    await flush();
    expect(probe).toHaveBeenCalledTimes(3);

    stop();
    expect(clock.pending.size).toBe(0);
  });

  it("does not look while the app opens in the background", () => {
    const clock = fakeTimers();
    const probe = jest.fn(async () => true);
    const monitor = createConnectionMonitor({ probe, timers: clock.timers });
    monitor.start(fakeAppState("background"));
    expect(probe).not.toHaveBeenCalled();
    expect(clock.pending.size).toBe(0);
  });
});

describe("healthProbe", () => {
  it("reads the API root's /health and says whether it answered", async () => {
    const urls: string[] = [];
    const ok = healthProbe("https://a.lk/api/v1/", (async (url: string) => {
      urls.push(url);
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch);
    await expect(ok()).resolves.toBe(true);
    expect(urls).toEqual(["https://a.lk/api/v1/health"]);

    const down = healthProbe("https://a.lk/api/v1", (async () =>
      new Response("", { status: 503 })) as unknown as typeof fetch);
    await expect(down()).resolves.toBe(false);

    const failing = healthProbe("https://a.lk/api/v1", (async () => {
      throw new TypeError("Network request failed");
    }) as unknown as typeof fetch);
    await expect(failing()).resolves.toBe(false);
  });

  it("gives up after its time limit", async () => {
    const hanging = healthProbe(
      "https://a.lk/api/v1",
      ((_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) =>
          (init.signal as AbortSignal).addEventListener("abort", () => reject(new Error("aborted"))),
        )) as unknown as typeof fetch,
      10,
    );
    await expect(hanging()).resolves.toBe(false);
  });
});
