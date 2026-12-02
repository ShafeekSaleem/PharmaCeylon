import { render, screen, within } from "@testing-library/react";
import GetStartedPage from "./page";
import { fetchSetupReadiness } from "@/lib/setup-readiness-client";
import type { SetupReadiness } from "@/lib/setup-readiness-client";

jest.mock("@/lib/use-auth", () => ({
  useAuth: () => ({ branchId: "branch-a" }),
}));
jest.mock("@/lib/use-role-access", () => ({
  useRoleAccess: () => ({ userRoles: ["owner"] }),
}));
jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace: jest.fn() }),
}));
jest.mock("@/lib/setup-readiness-client", () => ({
  fetchSetupReadiness: jest.fn(),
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

describe("GetStartedPage — live branch setup readiness (W8 #70)", () => {
  beforeEach(() => {
    (fetchSetupReadiness as jest.Mock).mockResolvedValue(liveReadyBase);
  });

  it("shows API required-only progress counts", async () => {
    render(<GetStartedPage />);
    expect(
      await screen.findByText("5 of 5 essentials complete"),
    ).toBeInTheDocument();
    expect(screen.getByText("100%")).toBeInTheDocument();
  });

  it("lists desktop live tasks with correct links and no checkout", async () => {
    (fetchSetupReadiness as jest.Mock).mockResolvedValue({
      ...liveReadyBase,
      readyForSales: false,
      completedCount: 4,
      tasks: liveReadyBase.tasks.map((task) =>
        task.key === "enroll_counter"
          ? { ...task, complete: false, available: true }
          : task,
      ),
    });
    render(<GetStartedPage />);
    await screen.findByText("Branch setup");
    expect(
      screen.getByRole("link", { name: "Set up counter" }),
    ).toHaveAttribute("href", "/settings/counters");
    const staffRow = screen
      .getByText("Prepare staff for the counter")
      .closest("li");
    expect(staffRow).toBeTruthy();
    expect(
      within(staffRow!).getByRole("link", { name: "Continue" }),
    ).toHaveAttribute("href", "/users");
    const offlineRow = screen
      .getByText("Choose an offline counter — optional")
      .closest("li");
    expect(
      within(offlineRow!).getByRole("link", { name: "Continue" }),
    ).toHaveAttribute("href", "/settings/offline-selling");
    expect(document.querySelector('a[href*="checkout"]')).toBeNull();
    expect(screen.queryByText("checkout")).not.toBeInTheDocument();
  });

  it("marks optional task rows with an Optional label", async () => {
    render(<GetStartedPage />);
    await screen.findByText("Prepare staff for the counter");
    const optionalLabels = screen.getAllByText("Optional", { exact: true });
    expect(optionalLabels.length).toBeGreaterThanOrEqual(2);
    const staffRow = screen
      .getByText("Prepare staff for the counter")
      .closest("li");
    expect(within(staffRow!).getByText("Optional")).toBeInTheDocument();
  });

  it("reflects ready for sales with one enrolled counter and incomplete optional steps", async () => {
    render(<GetStartedPage />);
    expect(
      await screen.findByText("Main is ready for sales"),
    ).toBeInTheDocument();
    expect(screen.getByText("Ready for real sales")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Finish setup and go to dashboard" }),
    ).toBeInTheDocument();
  });

  it("does not render the duplicate static counter-dependencies card", async () => {
    render(<GetStartedPage />);
    await screen.findByText("Prepare staff for the counter");
    expect(
      screen.queryByLabelText("Counter setup dependencies"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Counters enrolled:", { exact: false }),
    ).not.toBeInTheDocument();
  });
});

describe("GetStartedPage — not-live checkout", () => {
  it("keeps legacy not-live checkout confirm actions", async () => {
    (fetchSetupReadiness as jest.Mock).mockResolvedValue({
      ...liveReadyBase,
      readyForSales: false,
      completedCount: 4,
      totalCount: 5,
      percent: 80,
      desktopSetup: undefined,
      branch: { ...liveReadyBase.branch, desktopPosLive: false },
      nextTask: "checkout",
      tasks: [
        ...liveReadyBase.tasks.slice(0, 4),
        {
          key: "checkout",
          title: "Try a test sale",
          description: "Complete a sale on web POS",
          complete: false,
          available: true,
          href: "/pos?setup=checkout",
        },
      ],
    });
    render(<GetStartedPage />);
    expect(
      await screen.findByRole("button", { name: "Ready to sell" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the till" })).toHaveAttribute(
      "href",
      "/pos?setup=checkout",
    );
  });
});

describe("GetStartedPage — before counter enrolled", () => {
  it("shows Optional on unavailable optional rows instead of After previous step", async () => {
    (fetchSetupReadiness as jest.Mock).mockResolvedValue({
      ...liveReadyBase,
      readyForSales: false,
      completedCount: 4,
      totalCount: 5,
      percent: 80,
      nextTask: "enroll_counter",
      tasks: [
        ...liveReadyBase.tasks.slice(0, 4),
        { ...liveDesktopTasks[0], complete: false, available: true },
        { ...liveDesktopTasks[1], complete: false, available: false },
        { ...liveDesktopTasks[2], complete: false, available: false },
      ],
    });
    render(<GetStartedPage />);
    await screen.findByText("Prepare staff for the counter");
    const staffRow = screen
      .getByText("Prepare staff for the counter")
      .closest("li");
    expect(within(staffRow!).getByText("Optional")).toBeInTheDocument();
    expect(
      within(staffRow!).queryByText("After previous step"),
    ).not.toBeInTheDocument();
    const offlineRow = screen
      .getByText("Choose an offline counter — optional")
      .closest("li");
    expect(within(offlineRow!).getByText("Optional")).toBeInTheDocument();
    expect(
      within(offlineRow!).queryByText("After previous step"),
    ).not.toBeInTheDocument();
  });
});

describe("GetStartedPage — live branch in progress", () => {
  it("still confirms posted opening stock when enroll is incomplete", async () => {
    (fetchSetupReadiness as jest.Mock).mockResolvedValue({
      ...liveReadyBase,
      readyForSales: false,
      completedCount: 3,
      totalCount: 5,
      percent: 60,
      nextTask: "opening_inventory",
      tasks: [
        ...liveReadyBase.tasks.slice(0, 2),
        {
          key: "opening_inventory",
          title: "Stage and post opening stock",
          description: "Stage on the web",
          complete: false,
          available: true,
          href: "/products/import?mode=stage",
          facts: [{ label: "Units counted", value: "10" }],
        },
        liveReadyBase.tasks[3],
        { ...liveDesktopTasks[0], complete: false },
        ...liveDesktopTasks.slice(1),
      ],
    });
    render(<GetStartedPage />);
    expect(
      await screen.findByRole("button", { name: "These are correct" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Ready to sell" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Counter setup pending")).not.toBeInTheDocument();
  });
});