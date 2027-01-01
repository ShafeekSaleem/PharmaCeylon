import { dispenserLabel, refundNote } from "./prescription-people";

it("names the dispenser and their SLMC number, or says what wasn't recorded", () => {
  const by = { id: "p", fullName: "Dilshan W", slmcNumber: "PH-1" };
  expect(dispenserLabel(by)).toBe("dispensed by Dilshan W · SLMC PH-1");
  expect(dispenserLabel({ ...by, slmcNumber: null })).toBe("dispensed by Dilshan W · no registration recorded");
  expect(dispenserLabel(null)).toBe("dispenser not recorded");
});

it("says when the goods came back (review on #285)", () => {
  expect(refundNote("posted")).toBe("");
  expect(refundNote("refunded")).toBe(" · refunded");
  expect(refundNote("partially_refunded")).toBe(" · partly refunded");
});
