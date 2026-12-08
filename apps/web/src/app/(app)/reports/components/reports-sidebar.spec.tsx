import { fireEvent, render, screen } from "@testing-library/react";
import { ReportsSidebar } from "./reports-sidebar";

it("lists every report grouped down the left and finds one by name (UI1 Phase 5)", () => {
  const onNavigate = jest.fn();
  render(<ReportsSidebar category="sales" report="sales-summary" onNavigate={onNavigate} branchCount={1} />);
  expect(screen.getByRole("button", { name: "Sales summary" })).toHaveAttribute("aria-current", "page");
  expect(screen.getByText("Profit")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Expiring stock" })).toBeInTheDocument();
  // Branch comparisons need a second branch.
  expect(screen.queryByRole("button", { name: "By branch" })).not.toBeInTheDocument();

  fireEvent.change(screen.getByRole("searchbox", { name: "Find a report" }), { target: { value: "supplier" } });
  expect(screen.queryByRole("button", { name: "Sales summary" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Spend by supplier" }));
  expect(onNavigate).toHaveBeenCalledWith("purchasing", "supplier-spend");
});
