import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { PracticeBanner } from "./practice-banner";

const mockView = jest.fn();
const mockLeave = jest.fn();
const mockReset = jest.fn();

jest.mock("@/lib/practice-api", () => ({
  practiceApi: {
    view: () => mockView(),
    leave: () => mockLeave(),
    reset: () => mockReset(),
  },
}));

beforeEach(() => jest.resetAllMocks());

it("names the real pharmacy and goes back to it", async () => {
  mockView.mockResolvedValue({
    inPractice: true,
    pharmacyName: "Lanka Care",
    canManage: false,
    practice: null,
  });
  mockLeave.mockResolvedValue(undefined);
  render(<PracticeBanner />);
  expect(await screen.findByText(/never reach Lanka Care/)).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Reset sample data" }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Back to my pharmacy" }));
  await waitFor(() => expect(mockLeave).toHaveBeenCalled());
});

it("lets an owner reset, after saying so", async () => {
  mockView.mockResolvedValue({
    inPractice: true,
    pharmacyName: "Lanka Care",
    canManage: true,
    practice: null,
  });
  mockReset.mockResolvedValue(null);
  render(<PracticeBanner />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Reset sample data" }),
  );
  expect(mockReset).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Yes, reset" }));
  await waitFor(() => expect(mockReset).toHaveBeenCalled());
});
