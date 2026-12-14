import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { SalesReviewView } from "@pharmaceylon/shared";
import HowYouSellPage from "./page";

const mockFetch = jest.fn();
const mockConfirm = jest.fn();
const mockNotify = jest.fn();
const mockRoles = { current: ["owner"] };

jest.mock("@/lib/use-auth", () => ({
  useAuth: () => ({ branchId: "branch-a" }),
}));
jest.mock("@/lib/use-role-access", () => ({
  useRoleAccess: () => ({ userRoles: mockRoles.current }),
}));
jest.mock("@/lib/setup-readiness-client", () => ({
  fetchSalesReview: () => mockFetch(),
  confirmSalesReview: (sections: string[]) => mockConfirm(sections),
  notifySetupJourneyChanged: () => mockNotify(),
}));

function view(confirmed: string[] = []): SalesReviewView {
  const section = (
    key: SalesReviewView["sections"][number]["key"],
    title: string,
  ) => ({
    key,
    title,
    description: `${title} description`,
    href: `/settings/${key}`,
    rows: [{ label: `${title} row`, value: `${title} value` }],
    confirmedAt: confirmed.includes(key) ? "2026-12-13T10:00:00.000Z" : null,
  });
  return {
    branchId: "branch-a",
    branchName: "Nugegoda",
    sections: [
      section("approvals", "Approvals"),
      section("receipts", "Receipts"),
      section("payments", "Ways to pay"),
      section("offline", "When the internet drops"),
    ],
    receipt: {
      header: "Lanka Care",
      subline: "Nugegoda · PH/1",
      footer: "Thank you",
      paperSize: "80mm",
    },
    confirmedCount: confirmed.length,
    allConfirmed: confirmed.length === 4,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockRoles.current = ["owner"];
});

it("shows each section with its rows, a receipt preview and progress", async () => {
  mockFetch.mockResolvedValue(view(["approvals"]));
  render(<HowYouSellPage />);
  expect(await screen.findByText("1 of 4 confirmed")).toBeInTheDocument();
  const approvals = screen.getByRole("region", { name: "Approvals" });
  expect(within(approvals).getByText("Confirmed by you")).toBeInTheDocument();
  const receipts = screen.getByRole("region", { name: "Receipts" });
  expect(within(receipts).getByText("Receipts value")).toBeInTheDocument();
  expect(within(receipts).getByLabelText("Receipt preview")).toHaveTextContent(
    "LANKA CARE",
  );
  expect(
    within(receipts).getByRole("link", { name: "Change" }),
  ).toHaveAttribute("href", "/settings/receipts");
  expect(
    screen.getByRole("button", { name: "Confirm the remaining 3" }),
  ).toBeInTheDocument();
});

it("confirms one section", async () => {
  mockFetch.mockResolvedValue(view());
  mockConfirm.mockResolvedValue(view(["payments"]));
  render(<HowYouSellPage />);
  const payments = await screen.findByRole("region", { name: "Ways to pay" });
  fireEvent.click(
    within(payments).getByRole("button", { name: "Looks right" }),
  );
  await waitFor(() => expect(mockConfirm).toHaveBeenCalledWith(["payments"]));
  expect(
    await within(payments).findByText("Confirmed by you"),
  ).toBeInTheDocument();
  expect(mockNotify).not.toHaveBeenCalled();
});

it("confirms the remaining sections together and tells the shell", async () => {
  mockFetch.mockResolvedValue(view(["approvals"]));
  mockConfirm.mockResolvedValue(
    view(["approvals", "receipts", "payments", "offline"]),
  );
  render(<HowYouSellPage />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Confirm the remaining 3" }),
  );
  await waitFor(() =>
    expect(mockConfirm).toHaveBeenCalledWith([
      "receipts",
      "payments",
      "offline",
    ]),
  );
  expect(
    await screen.findByRole("link", { name: "Back to Get started" }),
  ).toBeInTheDocument();
  expect(mockNotify).toHaveBeenCalled();
});

it("is for owners only", () => {
  mockRoles.current = ["manager"];
  mockFetch.mockResolvedValue(view());
  render(<HowYouSellPage />);
  expect(screen.getByText(/owners only/)).toBeInTheDocument();
});
