import { render, screen, fireEvent } from "@testing-library/react";
import { defaults } from "../lib/overview-layout";
import { OverviewEditor } from "./overview-editor";
it("previews edits without changing the saved layout until Save", () => {
  const initial = defaults(true),
    onSave = jest.fn();
  render(
    <OverviewEditor
      current
      initial={initial}
      onSave={onSave}
      onClose={jest.fn()}
    />,
  );
  fireEvent.change(screen.getByRole("searchbox"), {
    target: { value: "approvals" },
  });
  fireEvent.click(screen.getByRole("checkbox", { name: /Pending approvals/ }));
  fireEvent.click(screen.getByLabelText("Full width for Pending approvals"));
  fireEvent.click(screen.getByLabelText("Move Pending approvals up"));
  expect(onSave).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Save layout"));
  expect(onSave).toHaveBeenCalledWith({
    order: ["priorities", "insights", "trend", "approvals", "inventory"],
    wide: ["approvals"],
    footer: true,
  });
  expect(initial).toEqual(defaults(true));
});
it("keeps restoring defaults reversible", () => {
  const onSave = jest.fn(),
    onClose = jest.fn();
  render(
    <OverviewEditor
      current={false}
      initial={{ order: [], wide: [], footer: false }}
      onSave={onSave}
      onClose={onClose}
    />,
  );
  fireEvent.click(screen.getByText("Restore defaults"));
  expect(
    screen.getByRole("checkbox", { name: /Branch performance/ }),
  ).toBeChecked();
  fireEvent.click(screen.getByText("Cancel"));
  expect(onClose).toHaveBeenCalled();
  expect(onSave).not.toHaveBeenCalled();
});
