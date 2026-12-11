/** @jest-environment jsdom */
import { afterEach, expect, it, jest } from "@jest/globals";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { CounterNotificationsView } from "../../shared/ipc-contract";
import { CriticalBanner, NotificationBell, NotificationDrawer } from "./Notifications";

afterEach(cleanup);

const view: CounterNotificationsView = {
  items: [
    {
      id: "n1", category: "sales", severity: "info", title: "Refund approved · INV-10477",
      message: "Rs 2,300 · ready to pay out here", requiresAction: true, readAt: null,
      createdAt: new Date(Date.now() - 12 * 60_000).toISOString(), target: "work",
    },
    {
      id: "n2", category: "system", severity: "critical", title: "Counter 2 not heard from for 14 minutes",
      message: null, requiresAction: true, readAt: "2026-12-11T10:00:00.000Z",
      createdAt: new Date().toISOString(), target: "counter",
    },
  ],
  unread: 1,
  bannerEnabled: true,
  asOf: "2026-12-11T10:42:00.000Z",
  offline: false,
  pending: 0,
};

it("shows the unread count on the bell", () => {
  render(<NotificationBell unread={3} open={false} onClick={() => undefined} />);
  expect(screen.getByRole("button", { name: "Notifications, 3 unread" }).textContent).toBe("3");
});

it("lists the counter's notices with open, snooze and dismiss, and the web count", () => {
  const onAct = jest.fn(async (..._args: unknown[]) => undefined);
  const onOpen = jest.fn();
  render(
    <NotificationDrawer view={view} error={null} webTasks={5} onClose={() => undefined} onOpen={onOpen} onAct={onAct} />,
  );
  const drawer = screen.getByRole("dialog", { name: "Notifications" });
  expect(within(drawer).getByText("For this counter and for you · 1 unread")).toBeTruthy();
  expect(within(drawer).getByText("Counter work · 12 min ago")).toBeTruthy();
  expect(within(drawer).getByText("5 tasks need you on the web")).toBeTruthy();

  fireEvent.click(within(drawer).getByRole("button", { name: "Open in Counter work" }));
  expect(onOpen).toHaveBeenCalledWith(view.items[0]);

  fireEvent.click(within(drawer).getAllByRole("button", { name: "Snooze" })[0]!);
  fireEvent.click(within(drawer).getByRole("menuitem", { name: "Until tomorrow" }));
  expect(onAct).toHaveBeenCalledWith(["n1"], "snooze", "tomorrow");

  fireEvent.click(within(drawer).getAllByRole("button", { name: "Dismiss" })[1]!);
  expect(onAct).toHaveBeenCalledWith(["n2"], "archive");

  fireEvent.click(within(drawer).getByRole("button", { name: "Mark all read" }));
  expect(onAct).toHaveBeenCalledWith(["n1"], "read");
});

it("says when the list is from before an outage", () => {
  render(
    <NotificationDrawer
      view={{ ...view, offline: true }}
      error={null}
      webTasks={null}
      onClose={() => undefined}
      onOpen={() => undefined}
      onAct={jest.fn(async () => undefined)}
    />,
  );
  expect(screen.getByText(/Offline: this list is from/)).toBeTruthy();
  expect(screen.queryByText(/need you on the web/)).toBeNull();
});

it("offers View and Dismiss on the critical banner", () => {
  const onView = jest.fn();
  const onDismiss = jest.fn();
  render(<CriticalBanner notice={view.items[1]!} onView={onView} onDismiss={onDismiss} />);
  expect(screen.getByRole("alert").textContent).toContain("Critical: Counter 2 not heard from for 14 minutes");
  fireEvent.click(screen.getByRole("button", { name: "View" }));
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(onView).toHaveBeenCalled();
  expect(onDismiss).toHaveBeenCalled();
});
