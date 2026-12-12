import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import NotificationsPage from "./page";
import * as client from "@/lib/notifications-client";
import { loadDecision } from "@/lib/notification-decisions";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock("@/lib/use-auth", () => ({
  useAuth: () => ({
    branchId: "b1",
    user: { branchRoles: [{ branchId: "b1" }] },
    setBranchId: jest.fn(),
  }),
}));
jest.mock("@/lib/permissions", () => ({
  usePermissions: () => ({
    permissionKeys: ["inventory.view"],
    loading: false,
  }),
}));
jest.mock("@/components/ui", () => {
  const actual = jest.requireActual("@/components/ui");
  return {
    ...actual,
    PageHeader: ({
      title,
      actions,
    }: {
      title: string;
      actions?: React.ReactNode;
    }) => (
      <header>
        <h1>{title}</h1>
        {actions}
      </header>
    ),
  };
});
jest.mock("@/lib/notification-decisions", () => ({ loadDecision: jest.fn() }));
jest.mock("@/lib/notifications-client", () => {
  const actual = jest.requireActual("@/lib/notifications-client");
  return {
    ...actual,
    fetchNotifications: jest.fn(),
    archiveNotification: jest.fn(),
    restoreNotification: jest.fn(),
    bulkNotifications: jest.fn(),
    snoozeNotification: jest.fn(),
    unsnoozeNotification: jest.fn(),
    markNotificationRead: jest.fn(),
    markNotificationUnread: jest.fn(),
    markAllNotificationsRead: jest.fn(),
  };
});

const mocked = client as jest.Mocked<typeof client>;

function item(
  overrides: Partial<client.NotificationItem>,
): client.NotificationItem {
  return {
    id: "n1",
    branchId: "b1",
    category: "sales",
    severity: "warning",
    title: "Approve a refund",
    message: "Rs 4,850",
    actionLabel: "Open in Sales",
    actionHref: "/sales?request=r1",
    requiresAction: true,
    readAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    branch: { id: "b1", name: "Kandy", code: "K" },
    actions: [
      {
        type: "approve",
        kind: "sale_refund.approve",
        entityId: "r1",
        branchId: "b1",
      },
      {
        type: "reject",
        kind: "sale_refund.approve",
        entityId: "r1",
        branchId: "b1",
      },
      { type: "open", label: "Open in Sales", href: "/sales?request=r1" },
    ],
    ...overrides,
  };
}

const page = (
  items: client.NotificationItem[],
): client.NotificationsResponse => ({
  items,
  filteredTotal: items.length,
  total: items.length,
  unread: 1,
  actionRequired: 1,
  snoozed: 2,
  archived: 11,
  skip: 0,
  take: 50,
});

beforeEach(() => {
  jest.clearAllMocks();
  mocked.fetchNotifications.mockResolvedValue(
    page([
      item({}),
      item({
        id: "n2",
        title: "14 products below their reorder point",
        requiresAction: false,
        actions: [],
      }),
    ]),
  );
});

it("shows the five tabs with their counts and asks for the tab's rows", async () => {
  render(<NotificationsPage />);
  expect(await screen.findByText("Approve a refund")).toBeInTheDocument();
  for (const [name, count] of [
    ["All", "2"],
    ["Unread", "1"],
    ["Needs action", "1"],
    ["Snoozed", "2"],
    ["Archived", "11"],
  ]) {
    expect(
      within(
        screen.getByRole("tab", { name: new RegExp(`^${name}`) }),
      ).getByText(count),
    ).toBeInTheDocument();
  }
  expect(screen.getByText("Today")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("tab", { name: /^Snoozed/ }));
  await waitFor(() =>
    expect(mocked.fetchNotifications).toHaveBeenLastCalledWith(
      expect.stringContaining("status=snoozed"),
    ),
  );
});

it("dismisses with an Undo that restores it", async () => {
  mocked.archiveNotification.mockResolvedValue(item({}));
  mocked.restoreNotification.mockResolvedValue(item({}));
  render(<NotificationsPage />);
  await screen.findByText("Approve a refund");
  fireEvent.click(screen.getAllByRole("button", { name: "Dismiss" })[0]);
  expect(await screen.findByText(/Find it under Archived/)).toBeInTheDocument();
  expect(mocked.archiveNotification).toHaveBeenCalledWith("n1");
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  });
  expect(mocked.restoreNotification).toHaveBeenCalledWith("n1");
});

it("acts on the selected rows and reports what was skipped", async () => {
  mocked.bulkNotifications.mockResolvedValue({
    done: ["n2"],
    failed: [{ id: "n1", reason: "cannot_snooze" }],
  });
  render(<NotificationsPage />);
  await screen.findByText("Approve a refund");
  fireEvent.click(screen.getByRole("checkbox", { name: "Select all shown" }));
  const bar = screen.getByRole("toolbar", { name: "Selected notifications" });
  expect(within(bar).getByText("2 selected")).toBeInTheDocument();
  fireEvent.click(within(bar).getByRole("button", { name: "Snooze" }));
  fireEvent.click(within(bar).getByRole("menuitem", { name: /For 1 hour/ }));
  await waitFor(() =>
    expect(mocked.bulkNotifications).toHaveBeenCalledWith(
      ["n1", "n2"],
      "snooze",
      { preset: "1h" },
    ),
  );
  expect(
    await screen.findByText(
      "Snoozed 1 notification. 1 couldn’t be: cannot_snooze.",
    ),
  ).toBeInTheDocument();
});

it("approves from the row through the module's own decision", async () => {
  const approve = jest
    .fn()
    .mockResolvedValue(
      "RF-0012 approved. The refund is waiting at the counter.",
    );
  (loadDecision as jest.Mock).mockResolvedValue({
    kind: "sale_refund.approve",
    subject: "Refund RF-0012",
    facts: [{ label: "Amount", value: "Rs 4850" }],
    rejectNeedsReason: false,
    canReject: true,
    rejectLabel: "Decline refund",
    href: "/sales?request=r1",
    approve,
    reject: jest.fn(),
  });
  render(<NotificationsPage />);
  await screen.findByText("Approve a refund");
  fireEvent.click(screen.getByRole("button", { name: "Approve" }));
  expect(await screen.findByText("Rs 4850")).toBeInTheDocument();
  const dialog = screen.getByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Approve" }));
  await waitFor(() => expect(approve).toHaveBeenCalled());
  expect(await screen.findByText(/RF-0012 approved/)).toBeInTheDocument();
});
