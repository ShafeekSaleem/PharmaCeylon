import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import NotificationPreferencesPage from "./page";
import { fetchNotificationPreferences, saveNotificationPreferences } from "@/lib/notifications-client";

jest.mock("@/lib/notifications-client", () => ({
  fetchNotificationPreferences: jest.fn(),
  saveNotificationPreferences: jest.fn(),
}));
let keys = ["inventory.view", "purchasing.view"];
jest.mock("@/lib/permissions", () => ({ usePermissions: () => ({ permissionKeys: keys, loading: false }) }));
jest.mock("@/components/ui", () => {
  const actual = jest.requireActual("@/components/ui");
  return { ...actual, PageHeader: ({ title }: { title: string }) => <h1>{title}</h1> };
});

const prefs = {
  inventoryEnabled: true,
  expiryEnabled: true,
  purchasingEnabled: false,
  transfersEnabled: true,
  stocktakesEnabled: true,
  salesEnabled: true,
  complianceEnabled: true,
  systemEnabled: true,
};

beforeEach(() => {
  keys = ["inventory.view", "purchasing.view"];
  (fetchNotificationPreferences as jest.Mock).mockResolvedValue(prefs);
  (saveNotificationPreferences as jest.Mock).mockImplementation(async (p) => p);
});

it("groups only the alerts your role can act on, each saying On or Off", async () => {
  render(<NotificationPreferencesPage />);
  expect(await screen.findByRole("region", { name: "Needs your decision" })).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Stock safety" })).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "People and settings" })).not.toBeInTheDocument();
  expect(screen.queryByText("Transfers")).not.toBeInTheDocument();
  expect(screen.getByRole("switch", { name: "Purchase orders alerts" })).toHaveAttribute("aria-checked", "false");
  expect(screen.getAllByText("On")).toHaveLength(2);
  expect(screen.getByText("Off")).toBeInTheDocument();
});

it("names what changed and saves it", async () => {
  render(<NotificationPreferencesPage />);
  fireEvent.click(await screen.findByRole("switch", { name: "Expiry alerts" }));
  expect(screen.getByText("1 unsaved change: expiry")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() =>
    expect(saveNotificationPreferences).toHaveBeenCalledWith({ ...prefs, expiryEnabled: false }),
  );
  expect(await screen.findByText("Notification choices saved.")).toBeInTheDocument();
});
