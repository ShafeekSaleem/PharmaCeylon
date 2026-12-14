import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { FirstStepsView } from "@pharmaceylon/shared";
import { FirstStepsCard } from "./first-steps-card";

const mockApiJson = jest.fn();
jest.mock("@/lib/auth-client", () => ({
  apiJson: (...args: unknown[]) => mockApiJson(...args),
}));

const view: FirstStepsView = {
  role: "manager",
  roleLabel: "Manager",
  title: "Sanduni, here is your first week",
  where: "Web · Nugegoda",
  footnote: "Shown on your dashboard until done. Hide it any time.",
  hidden: false,
  complete: false,
  steps: [
    {
      key: "password",
      title: "Set your password",
      detail: "Done",
      state: "done",
      action: null,
      seenCounts: false,
    },
    {
      key: "approvals",
      title: "Learn approvals",
      detail: "What waits for you",
      state: "now",
      action: { label: "Show me", href: "/dashboard?filter=approvals" },
      seenCounts: true,
    },
  ],
};

beforeEach(() => jest.clearAllMocks());

it("shows the role's steps and records an opened step", async () => {
  mockApiJson.mockResolvedValue({ steps: view });
  render(<FirstStepsCard />);
  expect(
    await screen.findByText("Sanduni, here is your first week"),
  ).toBeInTheDocument();
  expect(screen.getByLabelText("Done")).toBeInTheDocument();
  const link = screen.getByRole("link", { name: "Show me" });
  expect(link).toHaveAttribute("href", "/dashboard?filter=approvals");
  fireEvent.click(link);
  await waitFor(() =>
    expect(mockApiJson).toHaveBeenCalledWith(
      "/setup/first-steps/seen",
      expect.objectContaining({ body: JSON.stringify({ key: "approvals" }) }),
    ),
  );
});

it("shows nothing for owners or once hidden", async () => {
  mockApiJson.mockResolvedValue({ steps: null });
  const { container } = render(<FirstStepsCard />);
  await waitFor(() => expect(mockApiJson).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});

it("hides the list", async () => {
  mockApiJson
    .mockResolvedValueOnce({ steps: view })
    .mockResolvedValueOnce({ steps: { ...view, hidden: true } });
  const { container } = render(<FirstStepsCard />);
  fireEvent.click(await screen.findByRole("button", { name: "Hide" }));
  await waitFor(() => expect(container).toBeEmptyDOMElement());
});
