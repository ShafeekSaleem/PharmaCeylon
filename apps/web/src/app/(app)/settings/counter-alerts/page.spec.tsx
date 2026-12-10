import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { COUNTER_ALERT_TYPES, defaultCounterAlertPolicy } from "@pharmaceylon/shared";
import { apiJson } from "@/lib/auth-client";
import CounterAlertsSettingsPage from "./page";

let permissionKeys = ["tenant.management"];
jest.mock("@/lib/permissions", () => ({ usePermissions: () => ({ permissionKeys }) }));
jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));

const roles = [
  { key: "owner", name: "Owner", isSystem: true },
  { key: "manager", name: "Manager", isSystem: true },
  { key: "shift-lead", name: "Shift lead", isSystem: false },
];

beforeEach(() => {
  permissionKeys = ["tenant.management"];
  (apiJson as jest.Mock).mockReset();
  (apiJson as jest.Mock).mockImplementation((path: string) =>
    Promise.resolve(
      path.endsWith("approval-roles")
        ? roles
        : { version: 2, policy: defaultCounterAlertPolicy(), unreachableTypes: [] },
    ),
  );
});

it("lists every counter alert type with owners and managers as default recipients", async () => {
  render(<CounterAlertsSettingsPage />);
  expect(await screen.findByText("Counter offline")).toBeInTheDocument();
  expect(screen.getAllByRole("switch")).toHaveLength(COUNTER_ALERT_TYPES.length);
  const group = screen.getByRole("group", { name: "Counter offline recipients" });
  expect(within(group).getByRole("button", { name: "Owner" })).toHaveAttribute("aria-pressed", "true");
  expect(within(group).getByRole("button", { name: "Shift lead" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

it("saves the loaded version with a custom role added and an alert switched off", async () => {
  render(<CounterAlertsSettingsPage />);
  const group = await screen.findByRole("group", { name: "Counter offline recipients" });
  fireEvent.click(within(group).getByRole("button", { name: "Shift lead" }));
  fireEvent.click(screen.getByRole("switch", { name: "Send incident note alerts" }));
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() =>
    expect(apiJson).toHaveBeenCalledWith(
      "/tenant/settings/counter-alerts",
      expect.objectContaining({ method: "PUT" }),
    ),
  );
  const put = (apiJson as jest.Mock).mock.calls.find((c) => c[1]?.method === "PUT");
  const body = JSON.parse(put[1].body);
  expect(body.expectedVersion).toBe(2);
  expect(body.policy.rules[0]).toEqual({
    type: "counter_offline",
    enabled: true,
    recipientRoleKeys: ["manager", "owner", "shift-lead"],
    thresholdMinutes: 10,
  });
  expect(body.policy.rules.find((r: { type: string }) => r.type === "incident_note").enabled).toBe(
    false,
  );
});

it("won't save an alert that is on with nobody to receive it", async () => {
  render(<CounterAlertsSettingsPage />);
  const group = await screen.findByRole("group", { name: "Counter offline recipients" });
  fireEvent.click(within(group).getByRole("button", { name: "Owner" }));
  fireEvent.click(within(group).getByRole("button", { name: "Manager" }));
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByText(/Choose who gets "Counter offline"/)).toBeInTheDocument();
  expect((apiJson as jest.Mock).mock.calls.some((c) => c[1]?.method === "PUT")).toBe(false);
});

it("is read-only without settings access", async () => {
  permissionKeys = [];
  render(<CounterAlertsSettingsPage />);
  expect((await screen.findAllByRole("switch"))[0]).toBeDisabled();
  expect(screen.queryByRole("button", { name: /Save/ })).not.toBeInTheDocument();
});

it("warns about alerts whose only recipient role was deleted", async () => {
  const policy = defaultCounterAlertPolicy();
  policy.rules[0] = { ...policy.rules[0], recipientRoleKeys: [] };
  (apiJson as jest.Mock).mockImplementation((path: string) =>
    Promise.resolve(
      path.endsWith("approval-roles")
        ? roles
        : { version: 3, policy, unreachableTypes: ["counter_offline"] },
    ),
  );
  render(<CounterAlertsSettingsPage />);
  expect(
    await screen.findByText(/Counter offline lost its only recipient role when it was deleted/),
  ).toBeInTheDocument();
});

it("groups the alerts and says who each one tells", async () => {
  render(<CounterAlertsSettingsPage />);
  const connection = await screen.findByRole("region", { name: "Connection" });
  expect(connection).toHaveTextContent("Counter offline");
  expect(connection).toHaveTextContent("tells Manager and Owner");
  expect(screen.getByRole("region", { name: "How alerts arrive" })).toHaveTextContent("Email digest");
  fireEvent.click(screen.getByRole("switch", { name: "Send incident note alerts" }));
  expect(screen.getByText("1 unsaved change: incident note")).toBeInTheDocument();
});

it("sets how long a counter may be quiet before the alert, and saves it (#365)", async () => {
  render(<CounterAlertsSettingsPage />);
  const box = await screen.findByRole("spinbutton", { name: /Counter offline: not heard from for/ });
  expect(box).toHaveValue(10);
  fireEvent.change(box, { target: { value: "15" } });
  expect(screen.getByText("1 unsaved change: counter offline")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect((apiJson as jest.Mock).mock.calls.some((c) => c[1]?.method === "PUT")).toBe(true));
  const put = (apiJson as jest.Mock).mock.calls.find((c) => c[1]?.method === "PUT");
  expect(JSON.parse(put[1].body).policy.rules[0].thresholdMinutes).toBe(15);
});

it("refuses a threshold out of range before saving (#365)", async () => {
  render(<CounterAlertsSettingsPage />);
  const box = await screen.findByRole("spinbutton", { name: /Offline permission expiring: warn/ });
  fireEvent.change(box, { target: { value: "5" } });
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(await screen.findByText(/needs a whole number of minutes from 15 to 720/)).toBeInTheDocument();
  expect((apiJson as jest.Mock).mock.calls.some((c) => c[1]?.method === "PUT")).toBe(false);
});
