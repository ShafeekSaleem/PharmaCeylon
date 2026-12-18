import {
  DEFAULT_LOCK_AFTER_MINUTES,
  HIDE_IN_RECENTS_DEFAULT,
  lockMinutesFrom,
  securitySettings,
} from "./security-settings";

jest.mock("expo-secure-store", () => {
  const values = new Map<string, string>();
  return {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 6,
    setItemAsync: jest.fn(async (key: string, value: string) => void values.set(key, value)),
    getItemAsync: jest.fn(async (key: string) => values.get(key) ?? null),
    deleteItemAsync: jest.fn(async (key: string) => void values.delete(key)),
  };
});

beforeEach(() => securitySettings.reset());

describe("lock time and recent apps (phone app review, Phase 1)", () => {
  it("starts on a one-minute lock and the default for recent apps", async () => {
    await securitySettings.load();
    expect(securitySettings.get()).toEqual({
      lockAfterMinutes: DEFAULT_LOCK_AFTER_MINUTES,
      hideInRecents: HIDE_IN_RECENTS_DEFAULT,
    });
    expect(securitySettings.lockAfterMs()).toBe(60_000);
  });

  it("keeps a choice across launches and tells listeners", async () => {
    const listener = jest.fn();
    const stop = securitySettings.subscribe(listener);
    await securitySettings.pickLockAfter(15);
    await securitySettings.setHideInRecents(!HIDE_IN_RECENTS_DEFAULT);
    expect(listener).toHaveBeenCalledTimes(2);
    stop();

    securitySettings.reset();
    await securitySettings.load();
    expect(securitySettings.get()).toEqual({
      lockAfterMinutes: 15,
      hideInRecents: !HIDE_IN_RECENTS_DEFAULT,
    });
    expect(securitySettings.lockAfterMs()).toBe(15 * 60_000);
  });

  it("refuses a lock time it doesn't offer", async () => {
    await securitySettings.pickLockAfter(60);
    expect(securitySettings.get().lockAfterMinutes).toBe(DEFAULT_LOCK_AFTER_MINUTES);
  });

  it("reads a saved time that is no longer offered as the nearest shorter one", () => {
    expect(lockMinutesFrom(null)).toBe(1);
    expect(lockMinutesFrom(10)).toBe(5);
    expect(lockMinutesFrom(30)).toBe(15);
    expect(lockMinutesFrom(0.5)).toBe(1);
  });
});
