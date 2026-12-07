import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { DailyWorkItem } from "@pharmaceylon/shared";
import { apiJson } from "@/lib/auth-client";
import { ApiError } from "@/lib/api-error";
import { DailyWorkSnoozePanel } from "./daily-work-snooze-panel";

jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));
const mockedApi = jest.mocked(apiJson);

const item = {
  id: "po:1",
  kind: "purchase_order.receive",
  blocked: false,
  overdue: false,
  snoozedUntil: null,
} as unknown as DailyWorkItem;

beforeEach(() => mockedApi.mockReset());

it("snoozes for a chosen time, at most 3 days ahead", async () => {
  const onUpdated = jest.fn();
  mockedApi.mockResolvedValueOnce({ ...item, snoozedUntil: "2026-12-10T10:00:00.000Z" });
  const before = Date.now();
  render(<DailyWorkSnoozePanel item={item} timezone="Asia/Colombo" onUpdated={onUpdated} />);
  fireEvent.click(screen.getByRole("button", { name: "3 days" }));
  await waitFor(() => expect(onUpdated).toHaveBeenCalled());
  const [path, init] = mockedApi.mock.calls[0];
  expect(path).toBe("/dashboard/work/po%3A1/snooze");
  expect(init?.method).toBe("PUT");
  const until = Date.parse(JSON.parse(String(init?.body)).until);
  expect(until - before).toBeLessThanOrEqual(3 * 24 * 3_600_000);
  expect(until - before).toBeGreaterThan(71 * 3_600_000);
});

it("brings a snoozed task back", async () => {
  mockedApi.mockResolvedValueOnce({ ...item, snoozedUntil: null });
  render(
    <DailyWorkSnoozePanel
      item={{ ...item, snoozedUntil: "2026-12-08T04:30:00.000Z" }}
      timezone="Asia/Colombo"
      onUpdated={jest.fn()}
    />,
  );
  expect(screen.getByText(/Snoozed until/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Bring back now" }));
  await waitFor(() => expect(mockedApi).toHaveBeenCalledWith("/dashboard/work/po%3A1/snooze", { method: "DELETE" }));
});

it("offers no snooze for blocked, overdue or recovery tasks", () => {
  const { rerender } = render(
    <DailyWorkSnoozePanel item={{ ...item, blocked: true }} timezone="Asia/Colombo" onUpdated={jest.fn()} />,
  );
  expect(screen.queryByRole("button", { name: "1 hour" })).toBeNull();
  expect(screen.getByText("Blocked tasks can't be snoozed.")).toBeTruthy();
  rerender(
    <DailyWorkSnoozePanel
      item={{ ...item, kind: "sale_incident.review" } as DailyWorkItem}
      timezone="Asia/Colombo"
      onUpdated={jest.fn()}
    />,
  );
  expect(screen.getByText("Recovery work can't be snoozed.")).toBeTruthy();
});

it("explains a refusal from the server", async () => {
  mockedApi.mockRejectedValueOnce(new ApiError("Unprocessable", 422, { code: "cannot_snooze", reason: "overdue" }));
  render(<DailyWorkSnoozePanel item={item} timezone="Asia/Colombo" onUpdated={jest.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "1 hour" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Overdue tasks can't be snoozed.");
});
