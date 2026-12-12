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
  desktopBannerEnabled: true,
  emailCategories: ["expiry"],
  emailCategoriesDefault: true,
  emailDigestEnabled: false,
  emailDigestTime: "20:00",
  emailDigestFrequency: "daily",
};
const { emailCategoriesDefault: _default, ...input } = prefs;
void _default;

beforeEach(() => {
  keys = ["inventory.view", "purchasing.view"];
  (fetchNotificationPreferences as jest.Mock).mockResolvedValue(prefs);
  (saveNotificationPreferences as jest.Mock).mockImplementation(async (p) => ({ ...prefs, ...p }));
});

it("groups only the alerts your role can act on, each saying On or Off", async () => {
  render(<NotificationPreferencesPage />);
  expect(await screen.findByRole("region", { name: "Needs your decision" })).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Stock safety" })).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "People and settings" })).not.toBeInTheDocument();
  expect(screen.queryByText("Transfers")).not.toBeInTheDocument();
  expect(screen.getByRole("switch", { name: "Purchase orders alerts" })).toHaveAttribute("aria-checked", "false");
  expect(screen.getByRole("switch", { name: "Expiry by email" })).toHaveAttribute("aria-checked", "true");
  expect(screen.getByRole("switch", { name: "Low stock by email" })).toHaveAttribute("aria-checked", "false");
  // Email follows In app: with purchase orders off in the app, its email switch is off and locked.
  expect(screen.getByRole("switch", { name: "Purchase orders by email" })).toBeDisabled();
});

it("names what changed and saves it", async () => {
  render(<NotificationPreferencesPage />);
  fireEvent.click(await screen.findByRole("switch", { name: "Expiry alerts" }));
  expect(screen.getByText("1 unsaved change: expiry")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  // Untouched email choices stay on the role default.
  const { emailCategories: _categories, ...rest } = input;
  void _categories;
  await waitFor(() =>
    expect(saveNotificationPreferences).toHaveBeenCalledWith({ ...rest, expiryEnabled: false }),
  );
  expect(await screen.findByText("Notification choices saved.")).toBeInTheDocument();
});

it("saves email, the summary and the counter banner", async () => {
  render(<NotificationPreferencesPage />);
  fireEvent.click(await screen.findByRole("switch", { name: "Low stock by email" }));
  fireEvent.click(screen.getByRole("switch", { name: "Summary email" }));
  fireEvent.change(screen.getByRole("combobox", { name: "Summary time" }), { target: { value: "daily-07:00" } });
  fireEvent.click(screen.getByRole("switch", { name: "Counter banner" }));
  expect(
    screen.getByText("4 unsaved changes: low stock email, summary email, summary time, counter banner"),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() =>
    expect(saveNotificationPreferences).toHaveBeenCalledWith({
      ...input,
      emailCategories: ["expiry", "inventory"],
      emailDigestEnabled: true,
      emailDigestTime: "07:00",
      desktopBannerEnabled: false,
    }),
  );
});

it("offers a weekly summary on Monday mornings", async () => {
  render(<NotificationPreferencesPage />);
  fireEvent.click(await screen.findByRole("switch", { name: "Summary email" }));
  fireEvent.change(screen.getByRole("combobox", { name: "Summary time" }), { target: { value: "weekly" } });
  fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() =>
    expect(saveNotificationPreferences).toHaveBeenCalledWith(
      expect.objectContaining({ emailDigestEnabled: true, emailDigestFrequency: "weekly", emailDigestTime: "07:00" }),
    ),
  );
});
