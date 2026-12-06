import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type {
  CounterJournalSyncStatus,
  CounterJournalSyncView,
  DesktopReleaseView,
  OfflineAssignmentView,
  OfflineCounterCardView,
  TerminalCounterView,
  TerminalEnrollmentCodeView,
} from "@pharmaceylon/shared";
import { ApiError } from "@/lib/api-error";
import { apiJson, fetchTenantBranches } from "@/lib/auth-client";
import { syncTime } from "./offline-sync";
import CountersSettingsPage from "./page";

const mockSetBranchId = jest.fn();
jest.mock("@/lib/auth-client", () => ({
  apiJson: jest.fn(),
  fetchTenantBranches: jest.fn(() =>
    Promise.resolve([
      { id: "branch-1", code: "CMB", name: "Colombo — Main", city: null, timezone: "Asia/Colombo" },
      { id: "branch-2", code: "GAL", name: "Galle — Fort", city: null, timezone: "Asia/Colombo" },
      { id: "branch-3", code: "KDY", name: "Kandy", city: null, timezone: "Asia/Colombo" },
    ]),
  ),
}));
const managerRoles = [
  { branchId: "branch-1", role: "manager", roleId: "r1" },
  { branchId: "branch-2", role: "manager", roleId: "r1" },
];
let mockRoles = managerRoles;
jest.mock("@/lib/use-auth", () => ({
  useAuth: () => ({
    branchId: "branch-1",
    user: { id: "me", branchRoles: mockRoles },
    setBranchId: mockSetBranchId,
  }),
}));
// The tenant-wide counter defaults card has its own tests; this file covers the counters.
jest.mock("./counter-defaults-card", () => ({ CounterDefaultsCard: () => null }));

const empty: TerminalCounterView = {
  registerId: "11111111-1111-4111-8111-111111111111",
  tillId: "t1",
  label: "Front counter",
  isActive: true,
  hasHistory: false,
  hasOpenShift: false,
  openShift: null,
  terminal: null,
};
const enrolled: TerminalCounterView = {
  registerId: "22222222-2222-4222-8222-222222222222",
  tillId: "t2",
  label: "Back counter",
  isActive: true,
  hasHistory: true,
  hasOpenShift: false,
  openShift: null,
  terminal: {
    terminalId: "33333333-3333-4333-8333-333333333333",
    label: "DISPENSARY-PC",
    enrollmentId: "44444444-4444-4444-8444-444444444444",
    enrolledAt: Date.UTC(2026, 9, 30),
    lastSeenAt: null,
    appVersion: null,
    hasOpenSession: false,
    offlineGrantExpiresAt: null,
    revokedKey: null,
  },
};
const retired: TerminalCounterView = {
  registerId: "77777777-7777-4777-8777-777777777777",
  tillId: "t3",
  label: "Old till",
  isActive: false,
  hasHistory: true,
  hasOpenShift: false,
  openShift: null,
  terminal: null,
};
const code: TerminalEnrollmentCodeView = {
  codeId: "55555555-5555-4555-8555-555555555555",
  registerId: empty.registerId,
  tillId: "t1",
  counterLabel: "Front counter",
  createdByUserId: "u1",
  createdAt: Date.now(),
  expiresAt: Date.now() + 3_600_000,
  usedAt: null,
  usedByUserId: null,
  enrollmentId: null,
  revokedAt: null,
  status: "outstanding",
};

const noon = new Date();
noon.setHours(12, 2, 0, 0);
const synced: CounterJournalSyncView = {
  enrollmentId: enrolled.terminal!.enrollmentId!,
  terminalId: enrolled.terminal!.terminalId,
  terminalLabel: "DISPENSARY-PC",
  registerId: enrolled.registerId,
  current: true,
  revokedAt: null,
  retiredAt: null,
  head: { sequence: 41, acceptedAt: noon.getTime() - 60_000 },
  lastReceivedAt: noon.getTime(),
  stoppedAt: null,
  openStockCases: 0,
};
const ZONE = "Asia/Colombo";
const status = (...enrollments: CounterJournalSyncView[]): CounterJournalSyncStatus => ({
  timezone: ZONE,
  enrollments,
});
let journal: CounterJournalSyncStatus | Error = status(synced);

// W6 #68 Phase C: the branch's offline counter (revised D13).
const noShifts = { days: 14, timeZone: "Asia/Colombo", shifts: [], kpis: { openShifts: 0, shiftsWithVariance: 0, netVarianceMinor: 0 } };
const noOffline: OfflineAssignmentView = {
  branchId: "branch-1",
  nomination: null,
  nominationVersion: 0,
  delegations: [],
  authorizations: [],
};
let offlineView: OfflineAssignmentView | Error = noOffline;
let releaseView: DesktopReleaseView = { release: null };
let cardView: OfflineCounterCardView = { counter: null };

beforeEach(() => {
  journal = status(synced);
  offlineView = noOffline;
  releaseView = { release: null };
  cardView = { counter: null };
  (apiJson as jest.Mock).mockReset();
  (apiJson as jest.Mock).mockImplementation((path: string, init?: RequestInit) => {
    if (init?.method === "POST" && path === "/terminals/enrollment-codes")
      return Promise.resolve({ code: "ABCDE-FGHJK", view: code });
    if (path === "/terminals/desktop-release") return Promise.resolve(releaseView);
    if (path === "/terminals/offline-counter") return Promise.resolve(cardView);
    if (path === "/terminals/offline-assignment")
      return offlineView instanceof Error ? Promise.reject(offlineView) : Promise.resolve(offlineView);
    if (init?.method === "PATCH") return Promise.resolve(empty);
    if (init?.method === "DELETE" || init?.method === "POST") return Promise.resolve(undefined);
    if (path === "/terminals/counters?includeInactive=true")
      return Promise.resolve([empty, enrolled, retired]);
    if (path === "/terminals/counters") return Promise.resolve([empty, enrolled]);
    if (path === "/terminals/enrollment-codes") return Promise.resolve([code]);
    if (path === "/terminals/offline-journal/sync-status")
      return journal instanceof Error ? Promise.reject(journal) : Promise.resolve(journal);
    if (path.startsWith("/reports/shift-cash")) return Promise.resolve(noShifts);
    return Promise.reject(new Error(path));
  });
});

afterEach(() => {
  mockRoles = managerRoles;
  mockSetBranchId.mockReset();
});

const cardOf = async (name: string) => screen.findByRole("region", { name });
const openMenu = (card: HTMLElement, name: string) =>
  fireEvent.click(within(card).getByRole("button", { name: `Actions for ${name}` }));
const sent = (method: string) =>
  (apiJson as jest.Mock).mock.calls.find((c) => c[1]?.method === method);

describe("one card per counter (UI1 #205)", () => {
  it("shows each counter's state in plain words, with its computer and enrol date", async () => {
    render(<CountersSettingsPage />);
    const back = await cardOf("Back counter");
    expect(within(back).getByText("In use")).toBeInTheDocument();
    expect(within(back).getByText(/DISPENSARY-PC · enrolled/)).toBeInTheDocument();
    const front = await cardOf("Front counter");
    expect(within(front).getByText("No computer yet")).toBeInTheDocument();
    expect(within(front).getAllByText(/Code waiting, expires/).length).toBeGreaterThan(0);
  });

  it("gives a counter with no computer one primary action and the enrolment steps", async () => {
    render(<CountersSettingsPage />);
    const front = await cardOf("Front counter");
    expect(within(front).getByRole("button", { name: "Get enrolment code" })).toBeInTheDocument();
    expect(within(front).queryByRole("button", { name: "Rename" })).not.toBeInTheDocument();
    const steps = within(front).getAllByRole("listitem");
    expect(steps).toHaveLength(3);
    expect(steps[1]).toHaveTextContent(/Open PharmaCeylon POS on the new computer/);
    // No computer, so nothing to report lost or retire.
    expect(within(front).queryByRole("button", { name: "Retire this computer" })).toBeNull();
  });

  it("makes Rename the primary action once a computer is enrolled, and keeps the rest in a menu", async () => {
    render(<CountersSettingsPage />);
    const back = await cardOf("Back counter");
    expect(within(back).getByRole("button", { name: "Rename" })).toBeInTheDocument();
    expect(within(back).queryByRole("button", { name: "Stop using" })).toBeNull();
    expect(within(back).queryByRole("button", { name: "Delete" })).toBeNull();
    openMenu(back, "Back counter");
    const menu = screen.getByRole("menu");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((i) => i.textContent),
    ).toEqual([expect.stringMatching(/^Stop using/), expect.stringMatching(/^Delete/)]);
  });

  it("explains a blocked action once, inside the menu, not as fine print on the card", async () => {
    render(<CountersSettingsPage />);
    const back = await cardOf("Back counter");
    expect(within(back).queryByText(/A computer is still set up here/)).toBeNull();
    openMenu(back, "Back counter");
    const stop = screen.getByRole("menuitem", { name: /^Stop using/ });
    expect(stop).toBeDisabled();
    expect(stop).toHaveTextContent("A computer is still set up here. Retire it first.");
    const del = screen.getByRole("menuitem", { name: /^Delete/ });
    expect(del).toBeDisabled();
    expect(del).toHaveTextContent(/records are kept/);
  });

  it("shows what reached the server, and that nothing has checked in or opened a shift yet", async () => {
    render(<CountersSettingsPage />);
    const back = await cardOf("Back counter");
    // The card keeps when offline sales last arrived, now that "last heard from" has its own fact.
    expect(
      await within(back).findByText(
        `All on the server, last received ${syncTime(noon.getTime(), ZONE)}`,
      ),
    ).toBeInTheDocument();
    expect(within(back).getByText("Last heard from")).toBeInTheDocument();
    expect(within(back).getByText("Not yet")).toBeInTheDocument();
    expect(within(back).getByText("App version")).toBeInTheDocument();
    expect(within(back).getByText("None")).toBeInTheDocument();
  });

  const serving = (counters: TerminalCounterView[]) =>
    (apiJson as jest.Mock).mockImplementation((path: string) => {
      if (path === "/terminals/counters") return Promise.resolve(counters);
      if (path === "/terminals/enrollment-codes") return Promise.resolve([]);
      if (path === "/terminals/offline-journal/sync-status") return Promise.resolve(status(synced));
      return Promise.reject(new Error(path));
    });

  it("says so when a shift is open, as far as an older API reports it", async () => {
    serving([{ ...enrolled, hasOpenShift: true }]);
    render(<CountersSettingsPage />);
    expect(
      await within(await cardOf("Back counter")).findByText("A shift is open"),
    ).toBeInTheDocument();
  });

  it("names the open shift, who opened it and when (W6 #68 Phase B)", async () => {
    const openedAt = Date.now() - 30 * 60_000;
    serving([
      {
        ...enrolled,
        hasOpenShift: true,
        openShift: {
          shiftId: "s1",
          shiftNumber: "S-0412",
          openedAt,
          staffUserId: "u9",
          staffName: "Nimal Perera",
        },
      },
    ]);
    render(<CountersSettingsPage />);
    expect(
      await within(await cardOf("Back counter")).findByText(
        `S-0412 · Nimal Perera, since ${syncTime(openedAt, ZONE)}`,
      ),
    ).toBeInTheDocument();
  });

  it("shows when each computer last checked in and its app version, flagging an older one", async () => {
    const now = Date.now();
    serving([
      { ...enrolled, terminal: { ...enrolled.terminal!, lastSeenAt: now - 5 * 60_000, appVersion: "1.4.2" } },
      {
        ...enrolled,
        registerId: "88888888-8888-4888-8888-888888888888",
        label: "Side counter",
        terminal: {
          ...enrolled.terminal!,
          terminalId: "99999999-9999-4999-8999-999999999999",
          enrollmentId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          lastSeenAt: now - 30_000,
          appVersion: "1.10.0",
        },
      },
    ]);
    render(<CountersSettingsPage />);
    const back = await cardOf("Back counter");
    expect(within(back).getByText("5 min ago")).toBeInTheDocument();
    expect(within(back).getByText(/1\.4\.2/)).toBeInTheDocument();
    expect(within(back).getByText("· older than 1.10.0", { exact: false })).toBeInTheDocument();
    const side = await cardOf("Side counter");
    expect(within(side).getByText("Just now")).toBeInTheDocument();
    expect(within(side).getByText("1.10.0")).toBeInTheDocument();
    expect(within(side).queryByText(/older than/)).toBeNull();
  });

  it("warns when a computer with an open shift has gone quiet", async () => {
    serving([
      {
        ...enrolled,
        hasOpenShift: true,
        terminal: {
          ...enrolled.terminal!,
          lastSeenAt: Date.now() - 25 * 60_000,
          appVersion: "1.4.2",
          hasOpenSession: true,
        },
      },
    ]);
    render(<CountersSettingsPage />);
    expect(
      await within(await cardOf("Back counter")).findByText(
        "Not heard from for 25 min, though a shift is open and someone is still signed in there. It may be offline or switched off.",
      ),
    ).toBeInTheDocument();
  });

  it("reads times on the branch's own clock, even when the journal can't be read", async () => {
    const branches = fetchTenantBranches as jest.Mock;
    const usual = branches.getMockImplementation();
    branches.mockImplementation(() =>
      Promise.resolve([
        { id: "branch-1", code: "LDN", name: "London", city: null, timezone: "Europe/London" },
      ]),
    );
    journal = new Error("Forbidden");
    const openedAt = Date.now() - 3 * 60 * 60_000;
    serving([
      {
        ...enrolled,
        hasOpenShift: true,
        openShift: {
          shiftId: "s1",
          shiftNumber: "S-1",
          openedAt,
          staffUserId: "u9",
          staffName: null,
        },
      },
    ]);
    try {
      render(<CountersSettingsPage />);
      expect(
        await within(await cardOf("Back counter")).findByText(
          `S-1, since ${syncTime(openedAt, "Europe/London")}`,
        ),
      ).toBeInTheDocument();
    } finally {
      branches.mockImplementation(usual);
    }
  });

  it("re-reads the counters each minute while the page is in view", async () => {
    jest.useFakeTimers();
    try {
      render(<CountersSettingsPage />);
      await cardOf("Back counter");
      const reads = () =>
        (apiJson as jest.Mock).mock.calls.filter((c) => c[0] === "/terminals/counters").length;
      const before = reads();
      await act(async () => {
        jest.advanceTimersByTime(60_000);
      });
      expect(reads()).toBe(before + 1);
    } finally {
      jest.useRealTimers();
    }
  });

  it("warns when two counters in use have names staff could mix up", async () => {
    (apiJson as jest.Mock).mockImplementation((path: string) => {
      if (path === "/terminals/counters")
        return Promise.resolve([
          { ...empty, label: "Counter 1" },
          { ...enrolled, label: "counter 1 (2)" },
          { ...retired, label: "Counter 2", isActive: true },
        ]);
      if (path === "/terminals/enrollment-codes") return Promise.resolve([]);
      if (path === "/terminals/offline-journal/sync-status") return Promise.resolve(status(synced));
      return Promise.reject(new Error(path));
    });
    render(<CountersSettingsPage />);
    const copy = await cardOf("counter 1 (2)");
    expect(within(copy).getByRole("note")).toHaveTextContent(
      "The name is close to “Counter 1”. Rename it so staff can tell them apart.",
    );
    // "Counter 2" is a different counter, not a near-duplicate.
    expect(within(await cardOf("Counter 2")).queryByRole("note")).toBeNull();
  });
});

describe("choosing the branch on the page", () => {
  it("lists only the branches the person works at and switches to the one chosen", async () => {
    render(<CountersSettingsPage />);
    fireEvent.click(await screen.findByText("Branch"));
    expect(screen.queryByRole("option", { name: "Kandy" })).toBeNull();
    fireEvent.mouseDown(screen.getByRole("option", { name: "Galle — Fort" }));
    expect(mockSetBranchId).toHaveBeenCalledWith("branch-2");
  });

  it("is not shown to someone who works at one branch only", async () => {
    mockRoles = [{ branchId: "branch-1", role: "manager", roleId: "r1" }];
    render(<CountersSettingsPage />);
    await cardOf("Front counter");
    await waitFor(() => expect(screen.queryByText("Branch")).toBeNull());
  });
});

it("issues an enrolment code and shows it once", async () => {
  render(<CountersSettingsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Get enrolment code" }));
  fireEvent.click(screen.getByRole("button", { name: "Issue code" }));
  expect(await screen.findByLabelText("Enrollment code")).toHaveTextContent("ABCDE-FGHJK");
  const issue = (apiJson as jest.Mock).mock.calls.find(
    (c) => c[0] === "/terminals/enrollment-codes" && c[1]?.method === "POST",
  )!;
  expect(JSON.parse(issue[1].body)).toEqual({ registerId: empty.registerId, expiresInMinutes: 60 });
});

it("reports a computer lost only with a reason", async () => {
  render(<CountersSettingsPage />);
  const back = await cardOf("Back counter");
  fireEvent.click(within(back).getByRole("button", { name: "Report lost" }));
  const revoke = screen.getByRole("button", { name: "Revoke key" });
  expect(revoke).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Stolen overnight" } });
  fireEvent.click(revoke);
  await waitFor(() =>
    expect(apiJson).toHaveBeenCalledWith(
      `/terminals/enrollments/${enrolled.terminal!.enrollmentId}/revoke`,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ reason: "Stolen overnight" }),
      }),
    ),
  );
});

describe("the offline counter's card (W6 #68 Phase C)", () => {
  const key = enrolled.terminal!.enrollmentId!;
  const nominatedHere: OfflineAssignmentView = {
    ...noOffline,
    nomination: {
      terminalId: enrolled.terminal!.terminalId,
      enrollmentId: key,
      version: 1,
      activatedAt: noon.getTime(),
      activatedByUserId: "m1",
      activatedByFullName: "Dilini",
    },
    nominationVersion: 1,
  };
  const counterCard = (over: Partial<NonNullable<OfflineCounterCardView["counter"]>> = {}) => ({
    counter: {
      registerId: enrolled.registerId,
      counterLabel: "Back counter",
      terminalId: enrolled.terminal!.terminalId,
      computerLabel: "DISPENSARY-PC",
      enrollmentId: key,
      disabled: false,
      grant: { version: 2, issuedAt: Date.now() - 60_000, expiresAt: Date.now() + 3_600_000, externalCardAllowed: false },
      snapshotGeneratedAt: Date.now() - 60_000,
      maxSnapshotAgeAtOutageMs: 15 * 60_000,
      staff: [
        { staffUserId: "u1", name: "Nimal", inGrant: true, offlineManagerActions: [], state: "ready" as const },
        { staffUserId: "u2", name: "Kamala", inGrant: true, offlineManagerActions: ["assist_shift_handover" as const], state: "pin_changed" as const },
      ],
      health: null,
      ...over,
    },
  });

  it("shows readiness and who can sign in offline, warning about a changed PIN", async () => {
    offlineView = nominatedHere;
    cardView = counterCard();
    render(<CountersSettingsPage />);
    const facts = await screen.findByLabelText("Offline counter readiness");
    expect(facts).toHaveTextContent(/Offline permission\s*Valid until/);
    expect(facts).toHaveTextContent(/Stock and prices\s*Saved/);
    expect(screen.getByText(/hasn't reported its disk space/)).toBeInTheDocument();
    const staff = screen.getByRole("list", { name: "Staff on the offline counter" });
    expect(within(staff).getByText("Nimal")).toBeInTheDocument();
    expect(within(staff).getByText("Can sign in offline")).toBeInTheDocument();
    expect(within(staff).getByText("Changed their PIN")).toBeInTheDocument();
    expect(within(staff).getByText("Offline, can also close someone else's shift.")).toBeInTheDocument();
    expect(
      screen.getByText("Kamala can't sign in offline on Back counter until they sign in there once online."),
    ).toBeInTheDocument();
  });

  it("adds what the counter reported about itself", async () => {
    offlineView = nominatedHere;
    cardView = counterCard({
      health: {
        freeDiskBytes: 100 * 1024 ** 2,
        clock: { trusted: true, anchoredAt: Date.now() - 120_000 },
        lastBackupAt: Date.now() - 3_600_000,
        backupFailures: 0,
        undeliveredSupportRecords: 0,
        unresolvedCardPayments: 0,
        reportedAt: Date.now() - 30_000,
      },
    });
    render(<CountersSettingsPage />);
    const facts = await screen.findByLabelText("Offline counter readiness");
    expect(facts).toHaveTextContent("Problem: Only 100 MB free. Sales stop when it fills: free up space now.");
    expect(facts).toHaveTextContent(/Trusted time\s*Set from the server's time/);
    expect(screen.getByText(/as the counter reported them just now/)).toBeInTheDocument();
  });

  it("says a revoked offline counter can't renew, and drops sign-in promises and PIN advice", async () => {
    offlineView = nominatedHere;
    cardView = counterCard({ disabled: true });
    render(<CountersSettingsPage />);
    const facts = await screen.findByLabelText("Offline counter readiness");
    expect(facts).toHaveTextContent(/Key revoked, so it can't renew\. If the computer is still running, it may keep selling offline until/);
    expect(facts).not.toHaveTextContent(/Renewed by itself/);
    expect(screen.getByRole("note", { name: "Offline counter disabled" })).toBeInTheDocument();
    expect(screen.getByText("Who could sign in offline there")).toBeInTheDocument();
    const staff = screen.getByRole("list", { name: "Staff on the offline counter" });
    expect(within(staff).queryByText("Can sign in offline")).toBeNull();
    expect(within(staff).getByText("Only until its permission ends")).toBeInTheDocument();
    expect(screen.queryByText(/until they sign in there once online/)).toBeNull();
  });

  it("never shows a card read for a different computer than the one nominated", async () => {
    offlineView = nominatedHere;
    const stale = counterCard();
    cardView = { counter: { ...stale.counter, enrollmentId: "some-older-key" } };
    render(<CountersSettingsPage />);
    expect(await screen.findByText(/keeps selling through an internet outage/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Offline counter readiness")).toBeNull();
  });

  it("says when a refresh failed and the card shows an earlier read, until one succeeds", async () => {
    offlineView = nominatedHere;
    cardView = counterCard();
    jest.useFakeTimers();
    try {
      render(<CountersSettingsPage />);
      await screen.findByLabelText("Offline counter readiness");
      expect(screen.queryByText(/Couldn't refresh this just now/)).toBeNull();

      const card = (apiJson as jest.Mock).getMockImplementation()!;
      (apiJson as jest.Mock).mockImplementation((path: string, init?: RequestInit) =>
        path === "/terminals/offline-counter" ? Promise.reject(new Error("down")) : card(path, init),
      );
      await act(async () => {
        jest.advanceTimersByTime(60_000);
      });
      // The last good card stays, marked as such.
      expect(screen.getByLabelText("Offline counter readiness")).toBeInTheDocument();
      expect(
        screen.getByText(
          /^Couldn't refresh this just now; it shows what was read at \d{2}:\d{2}\. It tries again within a minute\.$/,
        ),
      ).toBeInTheDocument();

      (apiJson as jest.Mock).mockImplementation(card);
      await act(async () => {
        jest.advanceTimersByTime(60_000);
      });
      expect(screen.queryByText(/Couldn't refresh this just now/)).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it("leaves the details out when the card can't be read, keeping who holds the role", async () => {
    offlineView = nominatedHere;
    (apiJson as jest.Mock).mockImplementation((path: string) => {
      if (path === "/terminals/offline-counter") return Promise.reject(new Error("down"));
      if (path.startsWith("/reports/shift-cash")) return Promise.resolve(noShifts);
      if (path === "/terminals/counters") return Promise.resolve([enrolled]);
      if (path === "/terminals/enrollment-codes") return Promise.resolve([]);
      if (path === "/terminals/offline-journal/sync-status") return Promise.resolve(status(synced));
      if (path === "/terminals/desktop-release") return Promise.resolve({ release: null });
      return Promise.resolve(nominatedHere);
    });
    render(<CountersSettingsPage />);
    expect(await screen.findByText(/keeps selling through an internet outage/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Offline counter readiness")).toBeNull();
  });
});

describe("lost computers (W6 #68)", () => {
  const ahead = Date.now() + 6 * 3_600_000;

  it("warns before revoking a computer that holds offline permission, and says who is told", async () => {
    (apiJson as jest.Mock).mockImplementation((path: string, init?: RequestInit) => {
      if (path === "/terminals/counters")
        return Promise.resolve([
          { ...enrolled, terminal: { ...enrolled.terminal!, offlineGrantExpiresAt: ahead } },
        ]);
      if (path === "/terminals/desktop-release") return Promise.resolve({ release: null });
      if (path === "/terminals/offline-assignment") return Promise.resolve(noOffline);
      if (path === "/terminals/enrollment-codes") return Promise.resolve([]);
      if (path === "/terminals/offline-journal/sync-status") return Promise.resolve(status(synced));
      if (init?.method === "POST") return Promise.resolve(undefined);
      return Promise.reject(new Error(path));
    });
    render(<CountersSettingsPage />);
    fireEvent.click(
      within(await cardOf("Back counter")).getByRole("button", { name: "Report lost" }),
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(
      `It holds offline permission until ${syncTime(ahead, ZONE)}. If it is still running somewhere, it may keep selling offline until then`,
    );
    expect(dialog).toHaveTextContent("counter-alert recipients are told");
  });

  it("doesn't warn about a permission that has run out", async () => {
    (apiJson as jest.Mock).mockImplementation((path: string) => {
      if (path === "/terminals/counters")
        return Promise.resolve([
          { ...enrolled, terminal: { ...enrolled.terminal!, offlineGrantExpiresAt: 1 } },
        ]);
      if (path === "/terminals/enrollment-codes") return Promise.resolve([]);
      if (path === "/terminals/offline-journal/sync-status") return Promise.resolve(status(synced));
      if (path.startsWith("/reports/shift-cash")) return Promise.resolve(noShifts);
      return Promise.resolve(path === "/terminals/desktop-release" ? { release: null } : noOffline);
    });
    render(<CountersSettingsPage />);
    fireEvent.click(
      within(await cardOf("Back counter")).getByRole("button", { name: "Report lost" }),
    );
    expect(screen.getByRole("dialog")).not.toHaveTextContent(/holds offline permission/);
  });

  it("shows when, why and by whom the key was revoked, and what a lost offline counter can still do", async () => {
    const revokedAt = noon.getTime();
    (apiJson as jest.Mock).mockImplementation((path: string) => {
      if (path === "/terminals/counters")
        return Promise.resolve([
          {
            ...enrolled,
            terminal: {
              ...enrolled.terminal!,
              enrollmentId: null,
              revokedKey: {
                enrollmentId: "old-key",
                revokedAt,
                reason: "Stolen overnight",
                revokedByName: "Shafeek",
                offlineGrantExpiresAt: ahead,
              },
            },
          },
        ]);
      if (path === "/terminals/enrollment-codes") return Promise.resolve([]);
      if (path === "/terminals/offline-journal/sync-status") return Promise.resolve(status(synced));
      if (path.startsWith("/reports/shift-cash")) return Promise.resolve(noShifts);
      return Promise.resolve(path === "/terminals/desktop-release" ? { release: null } : noOffline);
    });
    render(<CountersSettingsPage />);
    const back = await cardOf("Back counter");
    const note = within(back).getByRole("note", { name: "Key revoked" });
    expect(note).toHaveTextContent(
      `Key revoked ${syncTime(revokedAt, ZONE)} by Shafeek: “Stolen overnight”`,
    );
    expect(note).toHaveTextContent(
      `it may keep selling offline until ${syncTime(ahead, ZONE)}: the server can't reach it`,
    );
    expect(within(note).getByRole("link", { name: "Offline selling" })).toHaveAttribute(
      "href",
      "/settings/offline-selling",
    );
    expect(within(back).queryByRole("button", { name: "Report lost" })).toBeNull();
  });
});

describe("the PharmaCeylon POS installer (W6 #68)", () => {
  const published: DesktopReleaseView = {
    release: {
      version: "1.10.0",
      downloadUrl: "https://downloads.example.com/PharmaCeylon-POS-Setup-1.10.0.exe",
      sha256: "a".repeat(64),
      releaseNotesUrl: "https://downloads.example.com/notes/1.10.0",
      publishedAt: Date.UTC(2026, 11, 1),
    },
  };
  const panel = () => screen.findByRole("region", { name: "PharmaCeylon POS for Windows" });

  it("says plainly when no installer is published, without a link", async () => {
    render(<CountersSettingsPage />);
    const p = await panel();
    expect(await within(p).findByText(/isn't published here yet/)).toBeInTheDocument();
    expect(within(p).queryByRole("link")).toBeNull();
  });

  it("offers the published installer, its notes and checksum, and names counters behind it", async () => {
    releaseView = published;
    (apiJson as jest.Mock).mockImplementation((path: string) => {
      if (path === "/terminals/counters")
        return Promise.resolve([
          empty,
          { ...enrolled, terminal: { ...enrolled.terminal!, appVersion: "1.9.3" } },
        ]);
      if (path === "/terminals/enrollment-codes") return Promise.resolve([]);
      if (path === "/terminals/offline-journal/sync-status") return Promise.resolve(status(synced));
      if (path.startsWith("/reports/shift-cash")) return Promise.resolve(noShifts);
      return Promise.resolve(path === "/terminals/desktop-release" ? published : noOffline);
    });
    render(<CountersSettingsPage />);
    const p = await panel();
    expect(await within(p).findByRole("link", { name: "Download installer" })).toHaveAttribute(
      "href",
      published.release!.downloadUrl,
    );
    expect(within(p).getByRole("link", { name: "What's new in 1.10.0" })).toHaveAttribute(
      "href",
      published.release!.releaseNotesUrl,
    );
    expect(within(p).getByText("a".repeat(64))).toBeInTheDocument();
    expect(within(p).getByRole("note")).toHaveTextContent(
      "One counter here runs an older version: Back counter (1.9.3). Install 1.10.0 on it.",
    );
  });

  it("names nobody when every counter is up to date", async () => {
    releaseView = published;
    render(<CountersSettingsPage />);
    const p = await panel();
    await within(p).findByRole("link", { name: "Download installer" });
    expect(within(p).queryByRole("note")).toBeNull();
  });
});

it("retires a computer only after a destructive, reasoned confirmation", async () => {
  render(<CountersSettingsPage />);
  const back = await cardOf("Back counter");
  fireEvent.click(within(back).getByRole("button", { name: "Retire this computer" }));
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("Retire DISPENSARY-PC?");
  const confirm = within(dialog).getByRole("button", { name: "Retire computer" });
  expect(confirm).toBeDisabled();
  expect(sent("POST")).toBeUndefined();
  fireEvent.change(screen.getByLabelText("Reason"), { target: { value: "Replaced" } });
  fireEvent.click(confirm);
  await waitFor(() =>
    expect(apiJson).toHaveBeenCalledWith(
      `/terminals/devices/${enrolled.terminal!.terminalId}/retire`,
      expect.objectContaining({ method: "POST" }),
    ),
  );
});

it("revokes a waiting code from the counter's card", async () => {
  render(<CountersSettingsPage />);
  const front = await cardOf("Front counter");
  fireEvent.click(
    within(front).getByRole("button", { name: "Revoke the waiting code for Front counter" }),
  );
  await waitFor(() =>
    expect(apiJson).toHaveBeenCalledWith(`/terminals/enrollment-codes/${code.codeId}/revoke`, {
      method: "POST",
    }),
  );
});

describe("renaming, stopping use of and deleting counters (#180)", () => {
  it("renames a counter", async () => {
    render(<CountersSettingsPage />);
    const back = await cardOf("Back counter");
    fireEvent.click(within(back).getByRole("button", { name: "Rename" }));
    fireEvent.change(screen.getByLabelText("Counter name"), { target: { value: "Back till" } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    await waitFor(() =>
      expect(apiJson).toHaveBeenCalledWith(
        `/terminals/counters/${enrolled.registerId}`,
        expect.objectContaining({ method: "PATCH", body: JSON.stringify({ label: "Back till" }) }),
      ),
    );
  });

  it("warns while renaming to a name close to another counter's", async () => {
    render(<CountersSettingsPage />);
    const back = await cardOf("Back counter");
    fireEvent.click(within(back).getByRole("button", { name: "Rename" }));
    fireEvent.change(screen.getByLabelText("Counter name"), { target: { value: "front-counter" } });
    expect(within(screen.getByRole("dialog")).getByRole("note")).toHaveTextContent(
      "The name is close to “Front counter”",
    );
  });

  it("shows the server's plain reason when a rename is refused", async () => {
    render(<CountersSettingsPage />);
    const back = await cardOf("Back counter");
    (apiJson as jest.Mock).mockImplementationOnce(() =>
      Promise.reject(new Error("Another counter already has that name.")),
    );
    fireEvent.click(within(back).getByRole("button", { name: "Rename" }));
    fireEvent.change(screen.getByLabelText("Counter name"), { target: { value: "Front counter" } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    expect(await screen.findByText("Another counter already has that name.")).toBeInTheDocument();
  });

  it("stops using an idle counter after confirming", async () => {
    render(<CountersSettingsPage />);
    openMenu(await cardOf("Front counter"), "Front counter");
    fireEvent.click(screen.getByRole("menuitem", { name: /^Stop using/ }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Stop using" }));
    await waitFor(() => expect(sent("PATCH")![1].body).toBe(JSON.stringify({ isActive: false })));
  });

  it("deletes a counter that was never used, after confirming", async () => {
    render(<CountersSettingsPage />);
    openMenu(await cardOf("Front counter"), "Front counter");
    fireEvent.click(screen.getByRole("menuitem", { name: /^Delete/ }));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Delete counter" }),
    );
    await waitFor(() => expect(sent("DELETE")![0]).toBe(`/terminals/counters/${empty.registerId}`));
  });

  it("lists counters no longer in use on request, as Retired, and starts using one again", async () => {
    render(<CountersSettingsPage />);
    await cardOf("Front counter");
    expect(screen.queryByText("Old till")).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Show counters no longer in use"));
    const old = await cardOf("Old till");
    expect(within(old).getByText("Retired")).toBeInTheDocument();
    fireEvent.click(within(old).getByRole("button", { name: "Use again" }));
    await waitFor(() =>
      expect(apiJson).toHaveBeenCalledWith(
        `/terminals/counters/${retired.registerId}`,
        expect.objectContaining({ method: "PATCH", body: JSON.stringify({ isActive: true }) }),
      ),
    );
  });
});

describe("offline sales (P5 #51)", () => {
  it("shows where the journal stopped and links its open stock cases", async () => {
    journal = status({
      ...synced,
      stoppedAt: {
        sequence: 42,
        outcome: "rejected",
        errorCode: "GRANT_INVALID",
        since: noon.getTime(),
      },
      openStockCases: 2,
    });
    render(<CountersSettingsPage />);
    const back = await cardOf("Back counter");
    expect(await within(back).findByText("Stopped at entry 42")).toBeInTheDocument();
    expect(
      within(back).getByText(
        `Refused ${syncTime(noon.getTime(), ZONE)}. Nothing after it syncs until it is reviewed.`,
      ),
    ).toBeInTheDocument();
    expect(within(back).getByRole("link", { name: "2 stock cases open" })).toHaveAttribute(
      "href",
      "/inventory/stock-cases",
    );
    expect(within(back).queryByText(/All on the server/)).not.toBeInTheDocument();
  });

  it("keeps an earlier, revoked key listed under its counter while its journal stops short", async () => {
    journal = status(synced, {
      ...synced,
      enrollmentId: "66666666-6666-4666-8666-666666666666",
      terminalLabel: "OLD-PC",
      current: false,
      revokedAt: noon.getTime(),
      stoppedAt: {
        sequence: 9,
        outcome: "held",
        errorCode: "TERMINAL_REVOKED",
        since: noon.getTime(),
      },
      openStockCases: 1,
    });
    render(<CountersSettingsPage />);
    const back = await cardOf("Back counter");
    const earlier = await within(back).findByText(/OLD-PC, key revoked/);
    expect(earlier).toHaveTextContent("stopped at entry 9");
    expect(within(earlier).getByRole("link", { name: "1 stock case open" })).toBeInTheDocument();
    expect(within(back).getByText(/^All on the server/)).toBeInTheDocument();
  });

  it("still lists the counters when the sync status can't be read", async () => {
    journal = new Error("Forbidden");
    render(<CountersSettingsPage />);
    const back = await cardOf("Back counter");
    // Offline sales need the journal; "last heard from" comes with the counters and still shows.
    expect((await within(back).findAllByText("Couldn't check")).length).toBe(1);
    expect(within(back).getByText("Not yet")).toBeInTheDocument();
    expect(within(back).getByText("In use")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("adding a counter", () => {
  it("adds a counter from the header button", async () => {
    render(<CountersSettingsPage />);
    await cardOf("Front counter");
    fireEvent.click(screen.getByRole("button", { name: "Add counter" }));
    const form = screen.getByRole("form", { name: "Add a counter" });
    fireEvent.change(within(form).getByLabelText("Counter name"), {
      target: { value: "Dispensary" },
    });
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Add counter" }),
    );
    await waitFor(() =>
      expect(apiJson).toHaveBeenCalledWith(
        "/terminals/counters",
        expect.objectContaining({ method: "POST", body: JSON.stringify({ label: "Dispensary" }) }),
      ),
    );
  });

  it("warns about a near-duplicate name while typing", async () => {
    render(<CountersSettingsPage />);
    await cardOf("Front counter");
    fireEvent.click(screen.getByRole("button", { name: "Add counter" }));
    fireEvent.change(screen.getByLabelText("Counter name"), {
      target: { value: "Front  Counter" },
    });
    expect(within(screen.getByRole("dialog")).getByRole("note")).toHaveTextContent(
      "The name is close to “Front counter”",
    );
  });

  it("tells the person when a counter with that name already exists, and keeps what they typed", async () => {
    const taken = "A counter named 'Front counter' already exists at this branch";
    (apiJson as jest.Mock).mockImplementation((path: string, init?: RequestInit) => {
      if (init?.method === "POST" && path === "/terminals/counters")
        return Promise.reject(new Error(taken));
      if (path === "/terminals/counters") return Promise.resolve([empty, enrolled]);
      if (path === "/terminals/enrollment-codes") return Promise.resolve([code]);
      if (path === "/terminals/offline-journal/sync-status") return Promise.resolve(status(synced));
      return Promise.reject(new Error(path));
    });
    render(<CountersSettingsPage />);
    await cardOf("Front counter");
    fireEvent.click(screen.getByRole("button", { name: "Add counter" }));
    const input = screen.getByLabelText("Counter name");
    fireEvent.change(input, { target: { value: "Front counter" } });
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Add counter" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(taken);
    expect(input).toHaveValue("Front counter");
  });
});

describe("choosing the offline counter (W6 #68 Phase C, revised D13)", () => {
  const ownerRoles = [{ branchId: "branch-1", role: "owner", roleId: "r0" }];
  const target = enrolled.terminal!;
  const authorization = (
    over: Partial<OfflineAssignmentView["authorizations"][number]> = {},
  ): OfflineAssignmentView["authorizations"][number] => ({
    authorizationId: "auth-1",
    tenantId: "t",
    branchId: "branch-1",
    targetTerminalId: target.terminalId,
    targetEnrollmentId: target.enrollmentId!,
    expectedNominationVersion: 0,
    reason: "Has the UPS",
    authorizedByUserId: "owner-1",
    authorizedByFullName: "Shafeek",
    authorizedAt: noon.getTime(),
    status: "authorized",
    authority: "owner",
    delegationId: null,
    revokedAt: null,
    revocationReason: null,
    consumedAt: null,
    ...over,
  });
  const nominated: OfflineAssignmentView = {
    ...noOffline,
    nomination: {
      terminalId: target.terminalId,
      enrollmentId: target.enrollmentId!,
      version: 1,
      activatedAt: noon.getTime(),
      activatedByUserId: "m1",
      activatedByFullName: "Dilini",
    },
    nominationVersion: 1,
  };
  const menuItem = () =>
    screen.queryByRole("menuitem", { name: /^Make this the offline counter/ });
  const posts = (path: string) =>
    (apiJson as jest.Mock).mock.calls.filter(
      (c) => c[0] === path && c[1]?.method === "POST",
    );

  beforeEach(() => {
    Object.defineProperty(globalThis.crypto, "randomUUID", {
      configurable: true,
      value: () => "11111111-aaaa-4aaa-8aaa-111111111111",
    });
  });

  it("lets an owner authorize an enrolled counter, then shows it waiting at the counter", async () => {
    mockRoles = ownerRoles;
    render(<CountersSettingsPage />);
    expect(await screen.findByText(/No counter sells offline at this branch yet/)).toBeInTheDocument();
    openMenu(await cardOf("Back counter"), "Back counter");
    fireEvent.click(menuItem()!);
    const dialog = await screen.findByRole("dialog");
    const authorize = within(dialog).getByRole("button", { name: "Authorize" });
    expect(authorize).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText(/Reason/), {
      target: { value: "  Has the UPS  " },
    });

    (apiJson as jest.Mock).mockImplementationOnce(() =>
      Promise.resolve({ ...noOffline, authorizations: [authorization()] }),
    );
    fireEvent.click(authorize);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const [call] = posts("/terminals/offline-assignment/authorizations");
    expect(JSON.parse(call![1].body)).toEqual({
      authorizationId: "11111111-aaaa-4aaa-8aaa-111111111111",
      targetTerminalId: target.terminalId,
      targetEnrollmentId: target.enrollmentId,
      expectedNominationVersion: 0,
      reason: "Has the UPS",
    });
    const back = await cardOf("Back counter");
    expect(within(back).getByText("Waiting for activation at the counter")).toBeInTheDocument();
    const waiting = screen.getByRole("group", { name: "Waiting for activation" });
    expect(waiting).toHaveTextContent("Back counter (DISPENSARY-PC), authorized");
    expect(waiting).toHaveTextContent("by Shafeek");
    expect(waiting).toHaveTextContent("“Has the UPS”");
    expect(waiting).toHaveTextContent(/signs in on that computer/);
  });

  it("never offers a counter without a computer, and says why", async () => {
    mockRoles = ownerRoles;
    render(<CountersSettingsPage />);
    openMenu(await cardOf("Front counter"), "Front counter");
    expect(menuItem()).toBeDisabled();
    expect(menuItem()).toHaveTextContent("It has no computer enrolled.");
  });

  it("shows the current offline counter and doesn't offer it again", async () => {
    mockRoles = ownerRoles;
    offlineView = nominated;
    render(<CountersSettingsPage />);
    const back = await cardOf("Back counter");
    expect(await within(back).findByText("Offline counter")).toBeInTheDocument();
    expect(
      screen.getByText(/keeps selling through an internet outage/).closest("p"),
    ).toHaveTextContent("Back counter (DISPENSARY-PC) keeps selling");
    openMenu(back, "Back counter");
    expect(menuItem()).toBeNull();
  });

  const side: TerminalCounterView = {
    ...enrolled,
    registerId: "99999999-9999-4999-8999-999999999990",
    label: "Side counter",
    terminal: {
      ...enrolled.terminal!,
      terminalId: "99999999-9999-4999-8999-999999999991",
      label: "SIDE-PC",
      enrollmentId: "99999999-9999-4999-8999-999999999992",
    },
  };

  it("explains that a replacement waits for D11 clearance", async () => {
    mockRoles = ownerRoles;
    offlineView = {
      ...nominated,
      authorizations: [
        authorization({
          targetTerminalId: side.terminal!.terminalId,
          targetEnrollmentId: side.terminal!.enrollmentId!,
          expectedNominationVersion: 1,
        }),
      ],
    };
    (apiJson as jest.Mock).mockImplementation((path: string) => {
      if (path === "/terminals/counters") return Promise.resolve([enrolled, side]);
      if (path === "/terminals/enrollment-codes") return Promise.resolve([]);
      if (path === "/terminals/offline-journal/sync-status") return Promise.resolve(status(synced));
      if (path === "/terminals/desktop-release") return Promise.resolve({ release: null });
      if (path.startsWith("/reports/shift-cash")) return Promise.resolve(noShifts);
      return Promise.resolve(offlineView);
    });
    render(<CountersSettingsPage />);
    const waiting = await screen.findByRole("group", { name: "Waiting for activation" });
    expect(waiting).toHaveTextContent("Side counter (SIDE-PC)");
    expect(waiting).toHaveTextContent(/current offline counter keeps the role/);
    expect(within(waiting).getByRole("link", { name: "Offline selling" })).toHaveAttribute(
      "href",
      "/settings/offline-selling",
    );
  });

  it("never shows an authorization on a key that's gone as waiting (W6 #68)", async () => {
    mockRoles = ownerRoles;
    offlineView = {
      ...noOffline,
      authorizations: [authorization({ targetEnrollmentId: "revoked-key" })],
    };
    render(<CountersSettingsPage />);
    const group = await screen.findByRole("group", {
      name: "Authorization that can't be activated",
    });
    expect(within(group).getByText("Can't be activated")).toBeInTheDocument();
    expect(group).toHaveTextContent("a computer no longer enrolled here");
    expect(group).toHaveTextContent(/can never be activated/);
    expect(group).not.toHaveTextContent(/signs in on that computer/);
    expect(within(group).getByRole("button", { name: "Revoke authorization" })).toBeEnabled();
  });

  it("revokes a waiting authorization with a reason", async () => {
    mockRoles = ownerRoles;
    offlineView = { ...noOffline, authorizations: [authorization()] };
    render(<CountersSettingsPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Revoke authorization" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Reason/), {
      target: { value: "Wrong counter" },
    });
    (apiJson as jest.Mock).mockImplementationOnce(() => Promise.resolve(noOffline));
    fireEvent.click(within(dialog).getByRole("button", { name: "Revoke authorization" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const [call] = posts("/terminals/offline-assignment/authorizations/auth-1/revoke");
    expect(JSON.parse(call![1].body)).toEqual({ reason: "Wrong counter" });
    expect(await screen.findByText(/No counter sells offline/)).toBeInTheDocument();
  });

  it("re-reads the offline counter when someone changed it meanwhile", async () => {
    mockRoles = ownerRoles;
    render(<CountersSettingsPage />);
    openMenu(await cardOf("Back counter"), "Back counter");
    fireEvent.click(menuItem()!);
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: "x" } });
    const reads = () =>
      (apiJson as jest.Mock).mock.calls.filter((c) => c[0] === "/terminals/offline-assignment")
        .length;
    const before = reads();
    (apiJson as jest.Mock).mockImplementationOnce(() =>
      Promise.reject(
        new ApiError("Nomination version changed", 409, { code: "NOMINATION_VERSION_CHANGED" }),
      ),
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Authorize" }));
    expect(
      await within(dialog).findByText(/The offline counter changed while you were choosing/),
    ).toBeInTheDocument();
    await waitFor(() => expect(reads()).toBe(before + 1));
  });

  it("lets only an owner or a delegated manager choose", async () => {
    // A manager without the owner's delegation sees the state but can't change it.
    const { unmount } = render(<CountersSettingsPage />);
    expect(await screen.findByText(/Only an owner, or a manager the owner has delegated/)).toBeInTheDocument();
    openMenu(await cardOf("Back counter"), "Back counter");
    expect(menuItem()).toBeNull();
    unmount();

    offlineView = {
      ...noOffline,
      delegations: [
        {
          delegationId: "d1",
          tenantId: "t",
          branchId: "branch-1",
          managerUserId: "me",
          delegatedByOwnerUserId: "owner-1",
          createdAt: 0,
          revokedAt: null,
        },
      ],
    };
    render(<CountersSettingsPage />);
    openMenu(await cardOf("Back counter"), "Back counter");
    expect(await screen.findByRole("menuitem", { name: /^Make this the offline counter/ })).toBeEnabled();
  });

  it("clears the waiting state once someone activates it at the counter", async () => {
    mockRoles = ownerRoles;
    offlineView = { ...noOffline, authorizations: [authorization()] };
    jest.useFakeTimers();
    try {
      render(<CountersSettingsPage />);
      const back = await cardOf("Back counter");
      expect(
        await within(back).findByText("Waiting for activation at the counter"),
      ).toBeInTheDocument();
      // Activated on the computer: the authorization is consumed and the nomination written.
      offlineView = {
        ...nominated,
        authorizations: [authorization({ status: "consumed", consumedAt: noon.getTime() })],
      };
      await act(async () => {
        jest.advanceTimersByTime(60_000);
      });
      expect(await within(back).findByText("Offline counter")).toBeInTheDocument();
      expect(within(back).queryByText("Waiting for activation at the counter")).toBeNull();
      expect(screen.queryByRole("button", { name: "Revoke authorization" })).toBeNull();

      // A failed refresh keeps the last answer on screen.
      offlineView = new Error("offline");
      await act(async () => {
        jest.advanceTimersByTime(60_000);
      });
      expect(within(back).getByText("Offline counter")).toBeInTheDocument();
      expect(screen.queryByText(/Couldn't check which counter sells offline/)).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it("still lists the counters when the offline counter can't be read", async () => {
    offlineView = new Error("Forbidden");
    render(<CountersSettingsPage />);
    expect(await cardOf("Back counter")).toBeInTheDocument();
    expect(
      await screen.findByText(/Couldn't check which counter sells offline/),
    ).toBeInTheDocument();
  });
});
