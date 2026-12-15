import { fireEvent, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import { BottomSheet } from "./BottomSheet";
import { LoadProblem, OfflineBanner } from "./bits";

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

/** M2 #398 Phase 5: the shared pieces every tab leans on. */
describe("shared screen pieces (M2 #398 Phase 5)", () => {
  it("offers Try again when a tab can't load", async () => {
    const onRetry = jest.fn();
    await render(<LoadProblem message="Couldn't load today's figures." onRetry={onRetry} />);
    expect(screen.getByText("Couldn't load today's figures.")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it.each([
    [14, "04:30"],
    [15, "14 Dec, 04:30"],
  ])("shows the cached timestamp on December %d", async (day, timestamp) => {
    const now = jest.spyOn(Date, "now").mockReturnValue(new Date(2026, 11, day, 12).getTime());
    try {
      await render(<OfflineBanner at={new Date(2026, 11, 14, 4, 30).getTime()} />);
      expect(
        screen.getByText(`Offline. Showing what you last saw at ${timestamp}.`),
      ).toBeOnTheScreen();
    } finally {
      now.mockRestore();
    }
  });

  it("shows the sheet's content only while it is open", async () => {
    const onClose = jest.fn();
    const sheet = (visible: boolean) => (
      <BottomSheet visible={visible} onClose={onClose}>
        <Text>Approve this transfer?</Text>
      </BottomSheet>
    );
    await render(sheet(false));
    expect(screen.queryByText("Approve this transfer?")).not.toBeOnTheScreen();
    await screen.rerender(sheet(true));
    expect(screen.getByText("Approve this transfer?")).toBeOnTheScreen();
    await fireEvent.press(screen.getByLabelText("Close"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
