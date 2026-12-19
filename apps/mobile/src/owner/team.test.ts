import { counterLine, memberLine, signOutQuestion } from "./team";

describe("team presentation", () => {
  it("says who is at a counter", () => {
    expect(counterLine({ counterId: "c", counterName: "Counter 1", people: [] })).toBe(
      "Nobody signed in",
    );
    expect(
      counterLine({
        counterId: "c",
        counterName: "Counter 1",
        people: [{ userId: "u", name: "Nimal", since: "2026-12-19T03:00:00Z" }],
      }),
    ).toMatch(/^Nimal since \d\d:\d\d$/);
  });

  it("reads a member's roles, counter and devices", () => {
    expect(
      memberLine({
        userId: "u",
        name: "Nimal",
        roles: ["Cashier", "Night lead"],
        atCounter: "Counter 1",
        devices: 2,
        canSignOut: true,
      }),
    ).toBe("Cashier, Night lead · at Counter 1 · 2 devices signed in");
    expect(
      memberLine({ userId: "u", name: "K", roles: ["Pharmacist"], atCounter: null, devices: 0, canSignOut: false }),
    ).toBe("Pharmacist");
  });

  it("warns that their counter locks", () => {
    expect(signOutQuestion({ name: "Nimal", atCounter: "Counter 1" })).toBe(
      "Sign Nimal out of every device? Counter 1 locks until someone signs in.",
    );
    expect(signOutQuestion({ name: "Kumari", atCounter: null })).toBe(
      "Sign Kumari out of every device? They'll need to sign in again everywhere.",
    );
  });
});
