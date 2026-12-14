import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import PracticePage from "./page";
import { usedByText } from "./practice-model";

const mockView = jest.fn();
const mockCreate = jest.fn();
const mockEnter = jest.fn();
const mockRemove = jest.fn();
const mockReset = jest.fn();

jest.mock("@/lib/practice-api", () => ({
  practiceApi: {
    view: () => mockView(),
    create: () => mockCreate(),
    enter: () => mockEnter(),
    remove: () => mockRemove(),
    reset: () => mockReset(),
  },
}));

const practice = {
  id: "p1",
  name: "Lanka Care (practice)",
  status: "ready" as const,
  createdAt: "2026-12-12T08:00:00.000Z",
  createdByName: "Nadeesha Perera",
  usedBy: 3,
  products: 22,
  customers: 6,
};

beforeEach(() => jest.resetAllMocks());

it("lets an owner set one up when there is none", async () => {
  mockView.mockResolvedValue({
    inPractice: false,
    pharmacyName: "Lanka Care",
    canManage: true,
    practice: null,
  });
  mockCreate.mockResolvedValue({
    inPractice: false,
    pharmacyName: "Lanka Care",
    canManage: true,
    practice,
  });
  render(<PracticePage />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Set up practice pharmacy" }),
  );
  expect(await screen.findByText(/22 sample products/)).toBeInTheDocument();
  expect(screen.getByText(/6 sample customers/)).toBeInTheDocument();
  expect(
    screen.getByText(/created 12 Dec by Nadeesha Perera · used by 3 people/),
  ).toBeInTheDocument();
});

it("tells staff who are not owners to ask an owner", async () => {
  mockView.mockResolvedValue({
    inPractice: false,
    pharmacyName: "Lanka Care",
    canManage: false,
    practice: null,
  });
  render(<PracticePage />);
  expect(await screen.findByText(/Ask an owner/)).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Set up practice pharmacy" }),
  ).not.toBeInTheDocument();
});

it("opens the practice pharmacy, and hides managing from staff", async () => {
  mockView.mockResolvedValue({
    inPractice: false,
    pharmacyName: "Lanka Care",
    canManage: false,
    practice,
  });
  mockEnter.mockResolvedValue(undefined);
  render(<PracticePage />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Open practice pharmacy" }),
  );
  await waitFor(() => expect(mockEnter).toHaveBeenCalled());
  expect(
    screen.queryByRole("button", { name: "Delete practice pharmacy" }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByText(/Open the practice pharmacy first/),
  ).toBeInTheDocument();
});

it("asks before deleting", async () => {
  mockView.mockResolvedValue({
    inPractice: false,
    pharmacyName: "Lanka Care",
    canManage: true,
    practice,
  });
  mockRemove.mockResolvedValue(undefined);
  render(<PracticePage />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Delete practice pharmacy" }),
  );
  expect(mockRemove).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
  await waitFor(() => expect(mockRemove).toHaveBeenCalled());
});

it("inside the practice, offers a counter code instead of opening it", async () => {
  mockView.mockResolvedValue({
    inPractice: true,
    pharmacyName: "Lanka Care",
    canManage: true,
    practice,
  });
  render(<PracticePage />);
  expect(
    await screen.findByRole("link", { name: "Make a counter code" }),
  ).toHaveAttribute("href", "/settings/counters");
  expect(
    screen.queryByRole("button", { name: "Open practice pharmacy" }),
  ).not.toBeInTheDocument();
});

it("says person or people", () => {
  expect(usedByText(1)).toBe("used by 1 person");
  expect(usedByText(4)).toBe("used by 4 people");
});
