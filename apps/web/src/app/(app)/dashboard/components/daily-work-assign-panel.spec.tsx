import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { DailyWorkItem } from "@pharmaceylon/shared";
import { apiJson } from "@/lib/auth-client";
import { DailyWorkAssignPanel } from "./daily-work-assign-panel";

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
