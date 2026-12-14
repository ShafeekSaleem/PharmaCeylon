import { allowScreenCaptureAsync, preventScreenCaptureAsync } from "expo-screen-capture";
import { blockScreenshots } from "./screen-capture";

jest.mock("expo-screen-capture", () => ({
  preventScreenCaptureAsync: jest.fn(() => Promise.resolve()),
  allowScreenCaptureAsync: jest.fn(() => Promise.resolve()),
}));

const prevent = preventScreenCaptureAsync as jest.MockedFunction<typeof preventScreenCaptureAsync>;
const allow = allowScreenCaptureAsync as jest.MockedFunction<typeof allowScreenCaptureAsync>;

describe("blockScreenshots", () => {
  it("blocks with the screen's own key and lifts only that key", () => {
    const lift = blockScreenshots("decide");
    expect(prevent).toHaveBeenCalledWith("decide");
    expect(allow).not.toHaveBeenCalled();
    lift();
    expect(allow).toHaveBeenCalledWith("decide");
  });

  it("keeps the screen usable when the phone can't block screenshots", async () => {
    prevent.mockReturnValueOnce(Promise.reject(new Error("not supported")));
    allow.mockReturnValueOnce(Promise.reject(new Error("not supported")));
    const lift = blockScreenshots("approvals");
    expect(() => lift()).not.toThrow();
    // Let the rejected promises settle; an unhandled rejection would fail the test.
    await new Promise<void>((resolve) => setImmediate(() => resolve()));
  });
});
