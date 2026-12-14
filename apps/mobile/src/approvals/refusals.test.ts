import { ApiError } from "@pharmaceylon/shared";
import { CHANGED_MESSAGE, decisionErrorMessage, shouldReload } from "./presentation";

/**
 * M2 #398 Phase 5: the two refusals the pilot checks, in the words the API really sends, read
 * clearly on the phone. The API's own tests cover when it refuses.
 */
describe("stale and self-approval refusals (M2 #398 Phase 5)", () => {
  it("shows the API's self-approval refusal as written and keeps the screen", () => {
    const words =
      "You raised this transfer, and your role can't approve its own requests. Ask another approver.";
    const refusal = new ApiError(words, 403, { statusCode: 403, message: words });
    expect(decisionErrorMessage(refusal)).toBe(words);
    expect(shouldReload(refusal)).toBe(false);
  });

  it("turns a stale-document conflict into plain words and reads it again", () => {
    const words = "Approval changed; refresh and review before dispatching";
    const conflict = new ApiError(words, 409, { statusCode: 409, message: words });
    expect(decisionErrorMessage(conflict)).toBe(CHANGED_MESSAGE);
    expect(CHANGED_MESSAGE).toMatch(/changed since you opened it/);
    expect(shouldReload(conflict)).toBe(true);
  });
});
