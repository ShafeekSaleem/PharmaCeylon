import { render, screen } from "@testing-library/react";
import { PENDING_OFFLINE_TITLE, PendingOfflineNote, PendingOfflineSummary, pendingOfflineLabel } from "./pending-offline";

it("says how many units sold offline are pending posting, and why they're not counted", () => {
  render(<PendingOfflineNote qty={1250} />);
  const note = screen.getByText(pendingOfflineLabel(1250));
  expect(note).toHaveTextContent(/sold offline, pending posting$/);
  expect(note).toHaveAttribute("title", PENDING_OFFLINE_TITLE);
});

it.each([0, null, undefined])("shows nothing when %s units are pending", (qty) => {
  const { container } = render(<PendingOfflineNote qty={qty} />);
  expect(container).toBeEmptyDOMElement();
});

it("never calls pending units reserved or guaranteed", () => {
  expect(`${pendingOfflineLabel(3)} ${PENDING_OFFLINE_TITLE}`).not.toMatch(/reserved|guaranteed/i);
});

describe("PendingOfflineSummary", () => {
  it("says the page shows posted stock without the pending units, and links to stock cases", () => {
    render(<PendingOfflineSummary units={7} sales={2} canReview />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "7 units sold at an offline counter (2 sales) are pending posting. The stock figures below are posted stock and don't include them until each sale is posted.");
    expect(screen.getByRole("link", { name: "Review stock cases" })).toHaveAttribute("href", "/inventory/stock-cases");
  });

  it("reads right for one unit, and offers no link without access to stock cases", () => {
    render(<PendingOfflineSummary units={1} sales={1} canReview={false} />);
    expect(screen.getByRole("alert")).toHaveTextContent("1 unit sold at an offline counter (1 sale) is pending posting.");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("shows nothing when nothing is pending", () => {
    const { container } = render(<PendingOfflineSummary units={0} sales={0} canReview />);
    expect(container).toBeEmptyDOMElement();
  });
});
