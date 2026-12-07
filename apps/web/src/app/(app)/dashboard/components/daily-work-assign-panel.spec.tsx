import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { DailyWorkItem } from "@pharmaceylon/shared";
import { apiJson } from "@/lib/auth-client";
import { ApiError } from "@/lib/api-error";
import { DailyWorkAssignPanel, mergeConflict } from "./daily-work-assign-panel";

jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));
const mockedApi = jest.mocked(apiJson);

const item = {
  id: "po:1",
  canAssign: true,
  assignee: null,
  priority: 2,
  priorityAuto: 2,
  priorityOverride: null,
  assignmentVersion: 3,
} as unknown as DailyWorkItem;

const candidates = [
  { id: "u1", name: "Asha", role: "manager", eligible: true, reason: null },
  { id: "u2", name: "Ravi", role: "cashier", eligible: false, reason: "missing_permission" },
];

beforeEach(() => {
  mockedApi.mockReset();
  mockedApi.mockResolvedValueOnce(candidates);
});

it("renders nothing without canAssign", () => {
  const { container } = render(
    <DailyWorkAssignPanel item={{ ...item, canAssign: false }} onUpdated={jest.fn()} />,
  );
  expect(container).toBeEmptyDOMElement();
  expect(mockedApi).not.toHaveBeenCalled();
});

it("disables ineligible staff and assigns with the expected version", async () => {
  const onUpdated = jest.fn();
  mockedApi.mockResolvedValueOnce({ ...item, assignmentVersion: 4 });
  render(<DailyWorkAssignPanel item={item} onUpdated={onUpdated} />);
  await screen.findByRole("option", { name: /Asha/ });
  expect(screen.getByRole("option", { name: /Ravi/ })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Assigned to"), { target: { value: "u1" } });
  fireEvent.click(screen.getByRole("button", { name: "Save assignment" }));
  await waitFor(() => expect(onUpdated).toHaveBeenCalled());
  const [path, init] = mockedApi.mock.calls[1];
  expect(path).toBe("/dashboard/work/po%3A1/assignment");
  expect(JSON.parse(String(init?.body))).toEqual({ assigneeId: "u1", expectedVersion: 3 });
});

it("needs a reason before saving a priority change", async () => {
  render(<DailyWorkAssignPanel item={item} onUpdated={jest.fn()} />);
  await screen.findByRole("option", { name: /Asha/ });
  fireEvent.change(screen.getByLabelText("Priority"), { target: { value: "0" } });
  const save = screen.getByRole("button", { name: "Save priority" });
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Reason for priority change"), {
    target: { value: "Stock out tomorrow" },
  });
  expect(save).toBeEnabled();
});

it("on a conflict, shows the other person's assignee and priority under the new version", async () => {
  const onUpdated = jest.fn();
  const other = { id: "u1", name: "Asha", role: "manager" };
  const override = { level: 0, reason: "Stock out", setBy: { id: "u9", name: "Owner" }, setAt: "2026-12-06T10:00:00Z" };
  mockedApi.mockRejectedValueOnce(
    new ApiError("Conflict", 409, {
      code: "assignment_conflict",
      assignmentVersion: 5,
      assignee: other,
      priority: 0,
      priorityOverride: override,
    }),
  );
  render(<DailyWorkAssignPanel item={item} onUpdated={onUpdated} />);
  await screen.findByRole("option", { name: /Asha/ });
  fireEvent.change(screen.getByLabelText("Priority"), { target: { value: "1" } });
  fireEvent.change(screen.getByLabelText("Reason for priority change"), {
    target: { value: "Supplier is late" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save priority" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(/Someone else just changed this task/);
  expect(onUpdated).toHaveBeenCalledWith({
    ...item,
    assignmentVersion: 5,
    assignee: other,
    priority: 0,
    priorityOverride: override,
  });
});

it("a retry after a conflict is made against the refreshed state", async () => {
  const other = { id: "u1", name: "Asha", role: "manager" };
  let current: DailyWorkItem = item;
  const onUpdated = jest.fn((next: DailyWorkItem) => {
    current = next;
  });
  mockedApi.mockRejectedValueOnce(
    new ApiError("Conflict", 409, {
      code: "assignment_conflict",
      assignmentVersion: 5,
      assignee: other,
      priority: 2,
      priorityOverride: null,
    }),
  );
  const { rerender } = render(<DailyWorkAssignPanel item={current} onUpdated={onUpdated} />);
  await screen.findByRole("option", { name: /Asha/ });
  fireEvent.change(screen.getByLabelText("Assigned to"), { target: { value: "u1" } });
  fireEvent.click(screen.getByRole("button", { name: "Save assignment" }));
  await screen.findByRole("alert");
  rerender(<DailyWorkAssignPanel item={current} onUpdated={onUpdated} />);

  // The picker now shows the server's assignee, so saving the same person is not offered.
  expect(screen.getByLabelText("Assigned to")).toHaveValue("u1");
  expect(screen.getByRole("button", { name: "Save assignment" })).toBeDisabled();

  mockedApi.mockResolvedValueOnce({ ...current, assignee: null, assignmentVersion: 6 });
  fireEvent.change(screen.getByLabelText("Assigned to"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Unassign" }));
  await waitFor(() => expect(mockedApi).toHaveBeenCalledTimes(3));
  expect(JSON.parse(String(mockedApi.mock.calls[2][1]?.body))).toEqual({
    assigneeId: null,
    expectedVersion: 5,
  });
});

describe("mergeConflict", () => {
  it("keeps fields the conflict body leaves out", () => {
    expect(mergeConflict(item, { assignmentVersion: 9 })).toEqual({ ...item, assignmentVersion: 9 });
  });
});
