import { fireEvent, render, screen } from "@testing-library/react";
import { SentBackBanner } from "./sent-back-banner";

const sentBack = {
  question: "Why 200 and not 100?",
  at: "2026-12-18T04:00:00Z",
  by: { id: "u2", fullName: "Kamal Silva" },
  answer: null,
  answeredAt: null,
};

it("shows the raiser the question and sends the order again with their answer", () => {
  const resubmit = jest.fn();
  render(<SentBackBanner order={{ status: "draft", sentBack }} canResubmit busy={false} onResubmit={resubmit} />);
  expect(screen.getByRole("heading", { name: "Sent back with a question" })).toBeInTheDocument();
  expect(screen.getByText("Why 200 and not 100?")).toBeInTheDocument();
  expect(screen.getByText(/Kamal Silva asked/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Your answer (optional)"), { target: { value: " Two weeks of stock " } });
  fireEvent.click(screen.getByRole("button", { name: "Send for approval again" }));
  expect(resubmit).toHaveBeenCalledWith("Two weeks of stock");
});

it("offers no resend to someone who can't edit orders", () => {
  render(<SentBackBanner order={{ status: "draft", sentBack }} canResubmit={false} busy={false} onResubmit={jest.fn()} />);
  expect(screen.queryByRole("button", { name: "Send for approval again" })).not.toBeInTheDocument();
});

it("shows the approver the question and the answer once it is back for approval", () => {
  render(
    <SentBackBanner
      order={{ status: "pending_approval", sentBack: { ...sentBack, answer: "Two weeks of stock", answeredAt: "2026-12-18T05:00:00Z" } }}
      canResubmit
      busy={false}
      onResubmit={jest.fn()}
    />,
  );
  expect(screen.getByText("Why 200 and not 100?")).toBeInTheDocument();
  expect(screen.getByText("Two weeks of stock")).toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("shows nothing for an order never sent back, or one that went on", () => {
  const { container, rerender } = render(
    <SentBackBanner order={{ status: "draft", sentBack: null }} canResubmit busy={false} onResubmit={jest.fn()} />,
  );
  expect(container).toBeEmptyDOMElement();
  rerender(<SentBackBanner order={{ status: "issued", sentBack }} canResubmit busy={false} onResubmit={jest.fn()} />);
  expect(container).toBeEmptyDOMElement();
});
