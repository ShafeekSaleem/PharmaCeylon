import { render, screen } from "@testing-library/react";
import css from "../inventory.module.css";
import { InventoryFilterSelect } from "./inventory-filter-select";

const options = [
  { value: "current", label: "Colombo" },
  { value: "other", label: "Kandy" },
  { value: "all", label: "All 2" },
];

function trigger(value: string, defaultValue?: string) {
  render(
    <InventoryFilterSelect
      label="Branch"
      value={value}
      defaultValue={defaultValue}
      options={options}
      onChange={jest.fn()}
    />,
  );
  return screen.getByRole("button", { name: /Branch/ });
}

describe("InventoryFilterSelect", () => {
  it("looks applied when a value other than All is chosen", () => {
    expect(trigger("other")).toHaveClass(css.inventoryFilterTriggerActive);
  });

  it("stays neutral on All", () => {
    expect(trigger("all", "current")).not.toHaveClass(css.inventoryFilterTriggerActive);
  });

  it("stays neutral on the value the page opens on", () => {
    expect(trigger("current", "current")).not.toHaveClass(css.inventoryFilterTriggerActive);
  });

  it("looks applied once moved off that value", () => {
    expect(trigger("other", "current")).toHaveClass(css.inventoryFilterTriggerActive);
  });
});
