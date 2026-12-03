import { expect, it } from "@jest/globals";
import { isCalendarDate } from "./ConfirmExpirySheet";

it("accepts only a real calendar date", () => {
  expect(["2027-09-30", "2028-02-29"].map(isCalendarDate)).toEqual([true, true]);
  expect(["2027-02-30", "2027-13-01", "30/09/2027", "", "2027-9-30"].map(isCalendarDate)).toEqual([false, false, false, false, false]);
});
