import { fireEvent, render, screen, within } from "@testing-library/react";
import { AddWidgetDrawer } from "./add-widget-drawer";
import type { WidgetDef } from "../widgets/types";

const catalog: WidgetDef[] = [
  { key: "branch.financial", title: "Money today", roles: ["owner"], category: "Overview", width: "wide", rows: 10 },
  { key: "owner.payment-mix", title: "Payment mix", roles: ["owner"], category: "Overview", width: "narrow", rows: 10 },
  { key: "counter.status", title: "Counters", roles: ["owner"], category: "Operations", width: "wide", rows: 10 },
  { key: "owner.inventory-health", title: "Stock health", roles: ["owner"], category: "Inventory", width: "narrow", rows: 10 },
];

function setup(active: string[] = ["branch.financial"]) {
  const onAdd = jest.fn();
  render(
    <AddWidgetDrawer
      open
      onClose={() => undefined}
      catalog={catalog}
      activeKeys={new Set(active)}
      onAdd={onAdd}
    />,
  );
  return { onAdd };
}

describe("AddWidgetDrawer gallery", () => {
  it("groups widgets, marks the ones on the dashboard and adds from a card", () => {
    const { onAdd } = setup();
    const groups = screen.getByRole("navigation", { name: "Widget groups" });
    expect(within(groups).getByRole("button", { name: /All widgets\s*4/ })).toBeTruthy();
    expect(within(groups).getByRole("button", { name: /Overview\s*2/ })).toBeTruthy();
    expect(screen.getByText("On your dashboard")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add Money today" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add Counters" }));
    expect(onAdd).toHaveBeenCalledWith("counter.status");
  });

  it("shows what the selected widget holds and adds it from the panel", () => {
    const { onAdd } = setup();
    const detail = screen.getByRole("complementary", { name: "Widget details" });
    // The first widget not yet on the dashboard is selected to start with.
    expect(within(detail).getByRole("heading", { name: "Payment mix" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Stock health/ }));
    expect(within(detail).getByRole("heading", { name: "Stock health" })).toBeTruthy();
    expect(within(detail).getByText("Batches expiring in 30 days")).toBeTruthy();
    fireEvent.click(within(detail).getByRole("button", { name: "Add to dashboard" }));
    expect(onAdd).toHaveBeenCalledWith("owner.inventory-health");
  });

  it("filters by group and by search", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Operations\s*1/ }));
    expect(screen.getByRole("button", { name: "Add Counters" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add Payment mix" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /All widgets/ }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search widgets" }), {
      target: { value: "expiring" },
    });
    expect(screen.getByRole("button", { name: "Add Stock health" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add Counters" })).toBeNull();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search widgets" }), {
      target: { value: "zzz" },
    });
    expect(screen.getByText(/No widgets match/)).toBeTruthy();
  });

  it("stays open after an add, so several widgets go on in one visit", () => {
    const { onAdd } = setup();
    expect(screen.getByText("Add as many widgets as you like, then press Done.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add Counters" }));
    fireEvent.click(screen.getByRole("button", { name: "Add Stock health" }));
    expect(onAdd).toHaveBeenCalledTimes(2);
    expect(screen.getByText("2 widgets added")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Done" })).toBeTruthy();
  });

  it("lists both views' widgets with tags, counting and adding only this view's", () => {
    const tagged: WidgetDef[] = [
      { ...catalog[0]!, views: ["branch", "branches"], widths: { branches: "narrow" } },
      { key: "branches.stock", title: "Stock gaps by branch", roles: ["owner"], category: "Inventory", width: "narrow", rows: 10, views: ["branches"] },
      catalog[3]!,
    ];
    const onAdd = jest.fn();
    render(
      <AddWidgetDrawer open onClose={() => undefined} catalog={tagged} activeKeys={new Set()} onAdd={onAdd} view="branch" />,
    );
    const groups = screen.getByRole("navigation", { name: "Widget groups" });
    expect(within(groups).getByRole("button", { name: /All widgets\s*2/ })).toBeTruthy();
    expect(screen.getByText("All branches only")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add Stock gaps by branch" })).toBeNull();
    expect(screen.getAllByText("Current branch").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Add Money today" }));
    expect(onAdd).toHaveBeenCalledWith("branch.financial");
  });
});
