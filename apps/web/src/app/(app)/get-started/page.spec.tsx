import { fireEvent, render, screen, within } from "@testing-library/react";
import GetStartedPage from "./page";
import {
  completeSetupJourney,
  confirmSetupTask,
  fetchSetupBranches,
  fetchSetupReadiness,
} from "@/lib/setup-readiness-client";
import type { SetupReadiness } from "@/lib/setup-readiness-client";

const mockSetBranchId = jest.fn();
jest.mock("@/lib/use-auth", () => ({
  useAuth: () => ({ branchId: "branch-a", setBranchId: mockSetBranchId }),
}));
const mockUserRoles = { current: ["owner"] };
jest.mock("@/lib/use-role-access", () => ({
  useRoleAccess: () => ({ userRoles: mockUserRoles.current }),
}));
jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace: jest.fn() }),
}));
jest.mock("@/lib/setup-readiness-client", () => ({
  fetchSetupReadiness: jest.fn(),
  fetchSetupBranches: jest.fn(),
  confirmSetupTask: jest.fn(),
  completeSetupJourney: jest.fn(),
  notifySetupJourneyChanged: jest.fn(),
}));
jest.mock("../products/import/components/opening-stock-drafts", () => ({
  OpeningStockDrafts: () => <div>Opening-stock drafts</div>,
}));

const liveDesktopTasks: SetupReadiness["tasks"] = [
  {
    key: "enroll_counter",
    title: "Install PharmaCeylon POS and enroll your first counter",
    description: "Download the desktop app",
    complete: true,
    available: true,
    optional: false,
    href: "/settings/counters",
  },
  {
    key: "prepare_staff",
    title: "Prepare staff for the counter",
    description: "Each seller signs in on an enrolled counter",
    complete: false,
    available: true,
    optional: true,
    href: "/users",
  },
  {
    key: "choose_offline_counter",
    title: "Choose an offline counter — optional",
    description: "Nominate which counter may sell offline",
    complete: false,
    available: true,
    optional: true,
    href: "/settings/offline-selling",
  },
];

const liveReadyBase: SetupReadiness = {
  journeyEnabled: true,
  readyForSales: true,
  completedCount: 5,
  totalCount: 5,
  percent: 100,
  tenant: { id: "tenant", name: "Pharmacy", hasLogo: true },
  branch: {
    id: "branch-a",
    name: "Main",
    code: "MAIN",
    setupMode: "fresh",
    desktopPosLive: true,
    plannedCounterCount: 2,
  },
  desktopSetup: {
    enrolledCounters: 1,
    staffPrepared: false,
    testReceipt: false,
    offlineCounterChosen: false,
  },
  optional: {
    teamInvited: true,
    logoAdded: true,
    catalogOrganized: true,
    catalogCoverage: { ranged: 1, categorized: 1, unplaced: 0, percent: 100 },
  },
  nextTask: null,
  tasks: [
    {
      key: "business_branch",
      title: "Business and branch",
      description: "Done",
      complete: true,
      available: true,
      href: "/settings/tenant-profile",
    },
    {
      key: "products",
      title: "Products",
      description: "Done",
      complete: true,
      available: true,
      href: "/products",
    },
    {
      key: "opening_inventory",
      title: "Opening stock",
      description: "Done",
      complete: true,
      available: true,
      href: "/products/import?mode=stage",
    },
    {
      key: "sales_settings",
      title: "Sales settings",
      description: "Done",
      complete: true,
      available: true,
      href: "/settings/main",
    },
    ...liveDesktopTasks,
  ],
};

const inProgress: SetupReadiness = {
  ...liveReadyBase,
  readyForSales: false,
  completedCount: 3,
  totalCount: 5,
  percent: 60,
  branch: { ...liveReadyBase.branch, desktopPosLive: false },
  nextTask: "opening_inventory",
  tasks: [
    liveReadyBase.tasks[0],
    liveReadyBase.tasks[3],
    liveReadyBase.tasks[1],
    {
      ...liveReadyBase.tasks[2],
      title: "Confirm your opening stock",
      complete: false,
      facts: [{ label: "Batches on the shelf", value: "12", ok: true }],
    },
    { ...liveDesktopTasks[0], complete: false, available: true },
    { ...liveDesktopTasks[2], available: false },
    { ...liveDesktopTasks[1], available: false },
  ],
};

beforeEach(() => {
  jest.clearAllMocks();
  mockUserRoles.current = ["owner"];
  (fetchSetupBranches as jest.Mock).mockResolvedValue([]);
});

describe("GetStartedPage — Get started hub (OB1 B1)", () => {
  it("shows the five stages with progress and opens the stage of the next step", async () => {
    (fetchSetupReadiness as jest.Mock).mockResolvedValue(inProgress);
    render(<GetStartedPage />);

    expect(
      await screen.findByRole("heading", { name: "Get Main ready to sell" }),
    ).toBeInTheDocument();
    const stages = screen.getByRole("group", { name: "Setup stages" });
    const buttons = within(stages).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual([
      expect.stringContaining("Your pharmacy2 of 2 done"),
      expect.stringContaining("Your stock1 of 2 done"),
      expect.stringContaining("Your counters0 of 1 done"),
      expect.stringContaining("Your teamOptional steps only"),
      expect.stringContaining("Go liveNothing to do yet"),
    ]);
    expect(
      within(stages).getByRole("button", { name: /Your stock/ }),
    ).toHaveAttribute("aria-pressed", "true");
    const stock = screen.getByRole("region", { name: "Your stock" });
    expect(
      within(stock).getByText("Stage 2 of 5 · 1 of 2 done"),
    ).toBeInTheDocument();
    expect(screen.getByText("Opening-stock drafts")).toBeInTheDocument();
  });

  it("confirms opening stock from its facts in the stock stage", async () => {
    (fetchSetupReadiness as jest.Mock).mockResolvedValue(inProgress);
    (confirmSetupTask as jest.Mock).mockResolvedValue(inProgress);
    render(<GetStartedPage />);

    expect(await screen.findByText("Batches on the shelf")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "These are correct" }));
    expect(confirmSetupTask).toHaveBeenCalledWith("opening_inventory");
  });

  it("opens another stage from the stage buttons and the collapsed rows", async () => {
    (fetchSetupReadiness as jest.Mock).mockResolvedValue(inProgress);
    render(<GetStartedPage />);
    await screen.findByRole("region", { name: "Your stock" });

    const others = screen.getByRole("region", { name: "Other stages" });
    fireEvent.click(
      within(others).getByRole("button", { name: /Your counters/ }),
    );
    const counters = screen.getByRole("region", { name: "Your counters" });
    expect(
      within(counters).getByRole("link", { name: "Set up counter" }),
    ).toHaveAttribute("href", "/settings/counters");
    // Optional steps that wait for a counter still say they are optional, not blocked.
    const offline = within(counters)
      .getByText("Choose an offline counter — optional")
      .closest("li")!;
    expect(within(offline).queryByText("After previous step")).toBeNull();
  });

  it("lists what is still needed before the branch can sell", async () => {
    (fetchSetupReadiness as jest.Mock).mockResolvedValue(inProgress);
    render(<GetStartedPage />);
    const needed = await screen.findByRole("region", { name: "Still needed" });
    expect(
      within(needed).getByText("Still needed before Main can sell"),
    ).toBeInTheDocument();
    expect(
      within(needed)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([
      "Confirm your opening stock",
      "Install PharmaCeylon POS and enroll your first counter",
    ]);
    expect(
      screen.queryByRole("button", { name: /Finish setup/ }),
    ).not.toBeInTheDocument();
  });

  it("offers to finish once the branch is ready to sell", async () => {
    (fetchSetupReadiness as jest.Mock).mockResolvedValue(liveReadyBase);
    (completeSetupJourney as jest.Mock).mockResolvedValue({
      completed: true,
      completedAt: "2026-12-13T00:00:00Z",
      nextPath: "/dashboard?setup=complete",
    });
    render(<GetStartedPage />);
    fireEvent.click(
      await screen.findByRole("button", {
        name: "Finish setup and go to dashboard",
      }),
    );
    expect(completeSetupJourney).toHaveBeenCalled();
  });

  it("switches to another branch still in setup from the branch picker", async () => {
    (fetchSetupReadiness as jest.Mock).mockResolvedValue(inProgress);
    (fetchSetupBranches as jest.Mock).mockResolvedValue([
      {
        branchId: "branch-a",
        name: "Main",
        completedCount: 3,
        totalCount: 5,
        readyForSales: false,
        isNew: false,
      },
      {
        branchId: "branch-b",
        name: "Maharagama",
        completedCount: 1,
        totalCount: 5,
        readyForSales: false,
        isNew: true,
      },
    ]);
    render(<GetStartedPage />);
    const picker = await screen.findByRole("group", { name: "Branch" });
    fireEvent.click(
      within(picker).getByRole("button", { name: /Maharagama new · 1 of 5/ }),
    );
    expect(mockSetBranchId).toHaveBeenCalledWith("branch-b");
    expect(
      within(picker).getByRole("link", { name: "+ Add a branch" }),
    ).toHaveAttribute("href", "/settings/branches");
  });

  it("hides the branch picker when only one branch is in setup", async () => {
    (fetchSetupReadiness as jest.Mock).mockResolvedValue(inProgress);
    render(<GetStartedPage />);
    await screen.findByRole("region", { name: "Your stock" });
    expect(screen.queryByRole("group", { name: "Branch" })).toBeNull();
  });

  it("tells a non-owner the journey is owners-only and shows no checklist", async () => {
    mockUserRoles.current = ["manager"];
    (fetchSetupReadiness as jest.Mock).mockResolvedValue(inProgress);
    render(<GetStartedPage />);
    expect(
      screen.getByText(
        "The setup journey is available to workspace owners only.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Setup stages" })).toBeNull();
  });
});
