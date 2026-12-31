import { act, fireEvent, render, screen } from "@testing-library/react";
import { FilterPopover } from "./filter-popover";

/** jsdom lays nothing out, so the button's position and the panel's width are given here. */
function layOut({ buttonLeft, panelWidth, windowWidth }: Record<string, number>) {
  jest
    .spyOn(HTMLElement.prototype, "getBoundingClientRect")
    .mockReturnValue({ left: buttonLeft } as DOMRect);
  jest.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(panelWidth);
  jest.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(windowWidth);
}

function openPanel() {
  render(
    <FilterPopover active={false} triggerLabel="More filters" panelAriaLabel="Sales filters">
      <p>Rows</p>
    </FilterPopover>,
  );
  fireEvent.click(screen.getByRole("button", { name: "More filters" }));
  return screen.getByRole("dialog", { name: "Sales filters" });
}

describe("FilterPopover", () => {
  afterEach(() => jest.restoreAllMocks());

  it("lines the panel up with its button when there is room", () => {
    layOut({ buttonLeft: 300, panelWidth: 400, windowWidth: 1430 });
    expect(openPanel().style.left).toBe("0px");
  });

  it("slides the panel left when it would run off the right of the window", () => {
    layOut({ buttonLeft: 1190, panelWidth: 400, windowWidth: 1430 });
    expect(openPanel().style.left).toBe("-176px");
  });

  it("never slides it past the left edge, and follows a resize", () => {
    layOut({ buttonLeft: 40, panelWidth: 400, windowWidth: 390 });
    const panel = openPanel();
    expect(panel.style.left).toBe("-24px");

    layOut({ buttonLeft: 40, panelWidth: 400, windowWidth: 1430 });
    act(() => void window.dispatchEvent(new Event("resize")));
    expect(panel.style.left).toBe("0px");
  });

  it("lets a panel close itself, and gives focus back to its button", () => {
    render(
      <FilterPopover active={false} panelAriaLabel="Sales filters">
        {(close) => (
          <button type="button" onClick={close}>
            Apply
          </button>
        )}
      </FilterPopover>,
    );
    const trigger = screen.getByRole("button", { name: "Filter" });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });
});
