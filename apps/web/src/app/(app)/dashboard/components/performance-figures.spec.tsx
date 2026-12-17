import { render, screen } from "@testing-library/react";
import { formatMoney } from "@/app/(app)/inventory/utils";
import { PerformanceFigures } from "./performance-figures";

it("weights average sale by transactions and counts only branches with targets", () => {
  render(
    <PerformanceFigures
      branches={3}
      records={[
        { sales: 100, completed: 1, dailyTarget: 100 },
        { sales: 300, completed: 9, dailyTarget: 500 },
        { sales: 0, completed: 0, dailyTarget: null },
      ]}
    />,
  );
  expect(screen.getByText(formatMoney(40))).toBeInTheDocument();
  expect(screen.getByText("1 / 2")).toBeInTheDocument();
  expect(screen.getByRole("progressbar")).toHaveAttribute("value", "50");
});

it("keeps the actual achievement visible above the target", () => {
  render(
    <PerformanceFigures
      records={[{ sales: 125, completed: 1, dailyTarget: 100 }]}
    />,
  );
  expect(screen.getByText("125%")).toBeInTheDocument();
  expect(screen.getByRole("progressbar")).toHaveAttribute("value", "100");
});
