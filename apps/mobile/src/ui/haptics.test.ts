import * as Haptics from "expo-haptics";
import { buzz } from "./haptics";

jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: "light" },
  NotificationFeedbackType: { Success: "success", Warning: "warning" },
}));

describe("buzz", () => {
  it("gives a light tap when a swipe crosses the line", () => {
    buzz("swipe");
    expect(Haptics.impactAsync).toHaveBeenCalledWith("light");
  });

  it("gives a success buzz for an approval and a warning buzz for a rejection", () => {
    buzz("approved");
    expect(Haptics.notificationAsync).toHaveBeenCalledWith("success");
    buzz("rejected");
    expect(Haptics.notificationAsync).toHaveBeenCalledWith("warning");
  });

  it("stays quiet when the phone can't buzz", async () => {
    jest.mocked(Haptics.impactAsync).mockReturnValueOnce(Promise.reject(new Error("no motor")));
    expect(() => buzz("swipe")).not.toThrow();
    await Promise.resolve();
  });
});
