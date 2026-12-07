import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { DailyWorkItem } from "@pharmaceylon/shared";
import { apiJson } from "@/lib/auth-client";
import { ApiError } from "@/lib/api-error";
import { DailyWorkEscalatePanel } from "./daily-work-escalate-panel";

jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));
const mockedApi = jest.mocked(apiJson);

const item = {
  id: "po:1",
  priority: 2,
  priorityAuto: 2,
  priorityOverride: null,
  assignmentVersion: 3,
} as unknown as DailyWorkItem;

beforeEach(() => mockedApi.mockReset());

it("needs a reason, then escalates with the expected version", async () => {
  const onUpdated = jest.fn();
  mockedApi.mockResolvedValueOnce({ ...item, priority: 0, assignmentVersion: 4 });
  render(<DailyWorkEscalatePanel item={item} onUpdated={onUpdated} />);
  fireEvent.click(screen.getByRole("button", { name: "Escalate" }));
  const send = screen.getByRole("button", { name: "Escalate to owners and managers" });
  expect(send).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Why does this need help?"), {
    target: { value: "Van waiting outside" },
  });
  fireEvent.click(send);
  await waitFor(() => expect(onUpdated).toHaveBeenCalled());
  const [path, init] = mockedApi.mock.calls[0];
  expect(path).toBe("/dashboard/work/po%3A1/escalate");
  expect(init?.method).toBe("POST");
  expect(JSON.parse(String(init?.body))).toEqual({ reason: "Van waiting outside", expectedVersion: 3 });
  expect(screen.getByRole("status").textContent).toContain("owners and managers have been told");
});

it("says so when the task is already urgent", () => {
  render(
    <DailyWorkEscalatePanel
      item={{ ...item, priorityOverride: { level: 0, reason: "x", setBy: { id: "u", name: "A" }, setAt: "" } } as DailyWorkItem}
      onUpdated={jest.fn()}
    />,
  );
  expect(screen.queryByRole("button", { name: "Escalate" })).toBeNull();
  expect(screen.getByText(/Marked urgent/)).toBeTruthy();
});

it("explains a refusal from the server", async () => {
  mockedApi.mockRejectedValueOnce(
    new ApiError("Conflict", 409, { code: "already_escalated" }),
  );
  render(<DailyWorkEscalatePanel item={item} onUpdated={jest.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Escalate" }));
  fireEvent.change(screen.getByLabelText("Why does this need help?"), { target: { value: "Late" } });
  fireEvent.click(screen.getByRole("button", { name: "Escalate to owners and managers" }));
  expect((await screen.findByRole("alert")).textContent).toBe("This task is already marked urgent.");
});
