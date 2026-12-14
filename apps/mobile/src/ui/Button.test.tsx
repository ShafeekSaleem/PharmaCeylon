import { fireEvent, render, screen } from "@testing-library/react-native";
import { darkTheme, ThemeContext } from "../theme";
import { Button } from "./Button";

describe("Button (M2 Phase 5)", () => {
  it("presses once and says so to screen readers", async () => {
    const onPress = jest.fn();
    await render(<Button label="Approve" onPress={onPress} />);
    await fireEvent.press(screen.getByRole("button", { name: "Approve" }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("can't be pressed while busy", async () => {
    const onPress = jest.fn();
    await render(<Button label="Approve" onPress={onPress} busy />);
    const button = screen.getByRole("button", { name: "Approve" });
    expect(button).toBeDisabled();
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it("takes the dark theme's teal", async () => {
    await render(
      <ThemeContext value={darkTheme}>
        <Button label="Approve" onPress={() => {}} />
      </ThemeContext>,
    );
    expect(screen.getByRole("button", { name: "Approve" })).toHaveStyle({
      backgroundColor: darkTheme.colors.accent,
    });
  });
});
