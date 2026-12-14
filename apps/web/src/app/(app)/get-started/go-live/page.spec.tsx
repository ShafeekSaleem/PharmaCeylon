import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import GoLivePage from "./page";
import { passedText, rowAction, type GoLiveReport } from "./go-live-api";

const mockReport = jest.fn();
const mockGoLive = jest.fn();

jest.mock("@/lib/use-auth", () => ({ useAuth: () => ({ branchId: "b1" }) }));
jest.mock("@/lib/branch-rollout", () => ({
  notifyPosRolloutChanged: jest.fn(),
}));
jest.mock("./go-live-api", () => ({
  ...jest.requireActual("./go-live-api"),
  goLiveApi: { report: () => mockReport(), goLive: () => mockGoLive() },
}));

const ok = (key: string, label: string) => ({
  key,
  label,
  status: "passed" as const,
  detail: "fine",
});

function report(over: Partial<GoLiveReport> = {}): GoLiveReport {
  return {
    branch: { id: "b1", name: "Nugegoda" },
    state: "not_live",
    liveSince: null,
    mustPass: [
      ok("setup_steps", "Every setup step is done"),
      ok("pharmacist", "Registered pharmacist"),
    ],
    goodToHave: [
      {
        key: "email",
        label: "Email is not set up",
        status: "warn",
        detail: "Stays in the app",
      },
      {
        key: "offline_counter",
        label: "Offline counter chosen",
        status: "warn",
        detail: "None",
        href: "/settings/offline-selling",
      },
    ],
    canGoLive: true,
    checkedAt: "2026-12-14T00:00:00.000Z",
    ...over,
  };
}

beforeEach(() => jest.resetAllMocks());

it("switches the branch live when every must-pass check passes", async () => {
  mockReport.mockResolvedValue(report());
  mockGoLive.mockResolvedValue(
    report({
      state: "live",
      liveSince: "2026-12-14T00:00:00.000Z",
      canGoLive: false,
    }),
  );
  render(<GoLivePage />);
  expect(await screen.findByText("Ready to go live")).toBeInTheDocument();
  expect(screen.getByText("2 of 2 passed")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Switch Nugegoda live" }));
  expect(
    await screen.findByText("Nugegoda is selling for real"),
  ).toBeInTheDocument();
  expect(mockGoLive).toHaveBeenCalled();
});

it("keeps the switch off while something must still pass, and links to the fix", async () => {
  mockReport.mockResolvedValue(
    report({
      canGoLive: false,
      mustPass: [
        ok("setup_steps", "Every setup step is done"),
        {
          key: "pharmacist",
          label: "Registered pharmacist",
          status: "missing",
          detail: "Record one",
          href: "/users/registrations",
        },
      ],
    }),
  );
  render(<GoLivePage />);
  expect(await screen.findByText("Not ready yet")).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Switch Nugegoda live" }),
  ).toBeDisabled();
  expect(screen.getByRole("link", { name: "Fix" })).toHaveAttribute(
    "href",
    "/users/registrations",
  );
  expect(screen.getByRole("link", { name: "Details" })).toHaveAttribute(
    "href",
    "/settings/offline-selling",
  );
});

it("runs the check again on request", async () => {
  mockReport.mockResolvedValue(report());
  render(<GoLivePage />);
  await screen.findByText("Ready to go live");
  fireEvent.click(screen.getByRole("button", { name: "Run the check again" }));
  await waitFor(() => expect(mockReport).toHaveBeenCalledTimes(2));
});

it("words counts and links", () => {
  expect(
    passedText([
      ok("a", "A"),
      { key: "b", label: "B", status: "missing", detail: "" },
    ]),
  ).toBe("1 of 2 passed");
  expect(
    rowAction({
      key: "x",
      label: "X",
      status: "passed",
      detail: "",
      href: "/x",
    }),
  ).toBeNull();
});
