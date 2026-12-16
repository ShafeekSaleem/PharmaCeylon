import { fireEvent, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SwipeRow } from "./SwipeRow";

jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: "light" },
  NotificationFeedbackType: { Success: "success", Warning: "warning" },
}));

/** Dec 16, option 3: a swipe is a shortcut, so screen readers get the same actions. */
describe("SwipeRow", () => {
  it("offers the row's swipe actions to screen readers too", async () => {
    const snooze = jest.fn();
    const archive = jest.fn();
    await render(
      <GestureHandlerRootView>
        <SwipeRow
          testID="row"
          left={{ label: "Snooze 1 h", icon: "clock", tone: "warn", onAction: snooze }}
          right={{ label: "Archive", icon: "archive", tone: "plain", onAction: archive }}
        >
          <Text>Low stock at Nugegoda</Text>
        </SwipeRow>
      </GestureHandlerRootView>,
    );
    const wrapper = screen.getByTestId("row");
    expect(wrapper.props.accessibilityActions.map((item: { name: string }) => item.name)).toEqual([
      "Snooze 1 h",
      "Archive",
    ]);
    await fireEvent(wrapper, "accessibilityAction", { nativeEvent: { actionName: "Archive" } });
    expect(archive).toHaveBeenCalledTimes(1);
    expect(snooze).not.toHaveBeenCalled();
  });

  it("shows nothing underneath until the row moves", async () => {
    await render(
      <GestureHandlerRootView>
        <SwipeRow
          right={{ label: "Assign", icon: "user-plus", tone: "plain", onAction: jest.fn() }}
        >
          <Text>Count the cold room</Text>
        </SwipeRow>
      </GestureHandlerRootView>,
    );
    expect(screen.queryByText("Assign")).toBeNull();
  });
});
