import { render, screen } from "@testing-library/react";
import type { CounterGrantSettings, OfflineCounterCardView } from "@pharmaceylon/shared";
import { apiJson } from "@/lib/auth-client";
import { OfflineManagersCard } from "./offline-managers-card";
import { managerCounterStatus } from "./offline-manager-status";

jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));
jest.mock("@/lib/use-auth", () => ({ useAuth: () => ({ branchId: "branch-a" }) }));

const api = apiJson as jest.Mock;
type Counter = NonNullable<OfflineCounterCardView["counter"]>;
type Staff = Counter["staff"][number];

const counter = (staff: Staff[], over: Partial<Counter> = {}): OfflineCounterCardView => ({
  counter: {
    registerId: null,
    counterLabel: "Front counter",
    terminalId: "t1",
    computerLabel: "PC-1",
    enrollmentId: "e1",
    disabled: false,
    grant: { version: 3, issuedAt: 0, expiresAt: 1, externalCardAllowed: false },
    snapshotGeneratedAt: null,
    maxSnapshotAgeAtOutageMs: 1,
    staff,
    health: null,
    ...over,
  },
});
const staff = (over: Partial<Staff> = {}): Staff => ({
  staffUserId: "m1",
  name: "Mala",
  inGrant: true,
  offlineManagerActions: ["acknowledge_business_hours", "assist_shift_handover"],
  state: "ready",
  ...over,
});
const BOTH = ["acknowledge_business_hours", "assist_shift_handover"] as const;

describe("managerCounterStatus", () => {
  it("is blocked without an offline counter", () => {
    expect(managerCounterStatus("m1", BOTH, { counter: null })).toMatchObject({
      tone: "blocked",
      text: expect.stringContaining("No offline counter"),
    });
  });

  it("says a permission holder who never prepared the counter isn't ready", () => {
    expect(managerCounterStatus("m1", BOTH, counter([]))).toEqual({
      tone: "blocked",
      text: "Not prepared on Front counter. They sign in there once with their PIN while it is online.",
    });
  });

  it("is ready when the permission carries every action the role grants", () => {
    expect(managerCounterStatus("m1", BOTH, counter([staff()]))).toEqual({
      tone: "ok",
      text: "Ready on Front counter for after-hours selling and shift handover.",
    });
  });

  it("names an action the role gained that the permission doesn't carry yet", () => {
    const card = counter([staff({ offlineManagerActions: ["acknowledge_business_hours"] })]);
    expect(managerCounterStatus("m1", BOTH, card)).toEqual({
      tone: "pending",
      text: "Ready on Front counter for after-hours selling. Shift handover is added at the next renewal.",
    });
  });

  it("is pending when prepared but not yet in the permission", () => {
    const card = counter([staff({ state: "next_renewal", inGrant: false, offlineManagerActions: [] })]);
    expect(managerCounterStatus("m1", BOTH, card).tone).toBe("pending");
  });

  it("is blocked after a PIN change or on a retired counter", () => {
    expect(managerCounterStatus("m1", BOTH, counter([staff({ state: "pin_changed" })])).tone).toBe(
      "blocked",
    );
    expect(
      managerCounterStatus("m1", BOTH, counter([staff()], { disabled: true })).text,
    ).toContain("revoked or retired");
  });
});

describe("OfflineManagersCard", () => {
  const settings = (offlineEnabled: boolean) =>
    ({
      offlineEnabled,
      offlineManagers: [
        { userId: "m1", name: "Mala", offlineManagerActions: [...BOTH] },
        { userId: "m2", name: "Nimal", offlineManagerActions: ["assist_shift_handover"] },
      ],
    }) as unknown as CounterGrantSettings;

  beforeEach(() => api.mockReset());

  it("shows each manager's standing on the offline counter", async () => {
    api.mockImplementation((path: string) =>
      Promise.resolve(path === "/terminals/offline-counter" ? counter([staff()]) : settings(true)),
    );
    render(<OfflineManagersCard />);
    expect(
      await screen.findByText("Ready on Front counter for after-hours selling and shift handover."),
    ).toBeTruthy();
    expect(screen.getByText(/Not prepared on Front counter/)).toBeTruthy();
  });

  it("still lists managers when readiness can't load, and skips it while offline is off", async () => {
    api.mockImplementation((path: string) =>
      path === "/terminals/offline-counter"
        ? Promise.reject(new Error("nope"))
        : Promise.resolve(settings(false)),
    );
    render(<OfflineManagersCard />);
    expect(await screen.findByText("Mala")).toBeTruthy();
    expect(screen.queryByText(/Not prepared/)).toBeNull();
  });
});
