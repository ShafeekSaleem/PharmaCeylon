import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NotificationCenter } from "./notification-center";
import * as client from "@/lib/notifications-client";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock("@/lib/use-auth", () => ({
  useAuth: () => ({
    branchId: "b1",
    user: { branchRoles: [] },
    setBranchId: jest.fn(),
  }),
}));
jest.mock("@/lib/notification-decisions", () => ({
  loadDecision: jest.fn(() => new Promise(() => undefined)),
}));
jest.mock("@/lib/notifications-client", () => ({
  ...jest.requireActual("@/lib/notifications-client"),
  fetchNotifications: jest.fn(),
  fetchUnreadCount: jest.fn(() => Promise.resolve({ unread: 7 })),
  markNotificationRead: jest.fn(),
  markAllNotificationsRead: jest.fn(),
}));
const fetchNotifications = client.fetchNotifications as jest.Mock;

beforeEach(() => {
  fetchNotifications.mockResolvedValue({
    items: [
      {
        id: "n1",
        branchId: "b1",
        category: "purchasing",
        severity: "warning",
        title: "Review purchase order PO-0231",
        message: "Hemas",
        actionLabel: "Review order",
        actionHref: "/purchasing?po=p1",
        requiresAction: true,
        readAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        branch: null,
        actions: [
          {
            type: "approve",
            kind: "purchase_order.approve",
            entityId: "p1",
            branchId: "b1",
          },
          {
            type: "reject",
            kind: "purchase_order.approve",
            entityId: "p1",
            branchId: "b1",
          },
          { type: "open", label: "Review order", href: "/purchasing?po=p1" },
        ],
      },
    ],
    filteredTotal: 1,
    total: 7,
    unread: 7,
    actionRequired: 4,
    snoozed: 2,
    archived: 0,
    skip: 0,
    take: 6,
  });
});

it("polls only the unread count while the bell is closed, and loads the list when opened", async () => {
  fetchNotifications.mockClear();
  render(<NotificationCenter />);
  await screen.findByRole("button", { name: "Notifications, 7 unread" });
  expect(client.fetchUnreadCount).toHaveBeenCalled();
  expect(fetchNotifications).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Notifications, 7 unread" }));
  await waitFor(() => expect(fetchNotifications).toHaveBeenCalledWith("take=6&status=all"));
});

it("shows unread and decisions, the three tabs and the decision buttons", async () => {
  render(<NotificationCenter />);
  fireEvent.click(
    await screen.findByRole("button", { name: "Notifications, 7 unread" }),
  );
  expect(
    await screen.findByText("7 unread · 4 need your decision"),
  ).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: /Needs action/ })).toHaveTextContent(
    "4",
  );
  expect(screen.getByRole("button", { name: "Approve" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Reject" })).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Review order" }),
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole("tab", { name: /Snoozed/ }));
  await waitFor(() =>
    expect(fetchNotifications).toHaveBeenLastCalledWith(
      "take=6&status=snoozed",
    ),
  );

  fireEvent.click(screen.getByRole("button", { name: "Reject" }));
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
});
