import { validityLabel } from "./rx-row-display";

const today = new Date(2026, 11, 8);

it("says how long a prescription stays valid, as on the board", () => {
  expect(validityLabel(null, today)).toEqual({ label: "No end date", tone: "plain" });
  expect(validityLabel("2027-03-07T00:00:00.000Z", today)).toEqual({ label: "Until 7 Mar 2027", tone: "plain" });
  expect(validityLabel("2026-12-12T00:00:00.000Z", today)).toEqual({ label: "Runs out 12 Dec", tone: "warn" });
  expect(validityLabel("2026-12-08T00:00:00.000Z", today).tone).toBe("warn");
  expect(validityLabel("2026-12-02T00:00:00.000Z", today)).toEqual({ label: "Expired 2 Dec", tone: "late" });
});
