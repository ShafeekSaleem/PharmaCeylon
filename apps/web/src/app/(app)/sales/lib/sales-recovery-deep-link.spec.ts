import {
  salesRecoveryHrefPatched,
  salesRecoveryHrefWithoutIds,
} from "./sales-recovery-deep-link";

describe("salesRecoveryHrefWithoutIds", () => {
  it("drops id params and keeps the Sales tab", () => {
    const params = new URLSearchParams(
      "view=incident-notes&recordId=abc&status=held",
    );
    expect(salesRecoveryHrefWithoutIds(params, ["recordId"])).toBe(
      "/sales?view=incident-notes&status=held",
    );
  });
});

describe("salesRecoveryHrefPatched", () => {
  it("removes status when switching to the open queue", () => {
    const params = new URLSearchParams(
      "view=incident-notes&recordId=abc&status=held",
    );
    expect(
      salesRecoveryHrefPatched(params, { recordId: null, status: null }),
    ).toBe("/sales?view=incident-notes");
  });
});