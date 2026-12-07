import { render, screen } from "@testing-library/react";
import { apiJson } from "@/lib/auth-client";
import { PosMovedNotice } from "./pos-moved-notice";

jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));
const canAccess = jest.fn();
let roles: string[] = ["manager"];
jest.mock("@/lib/use-role-access", () => ({
  useRoleAccess: () => ({ canAccess, userRoles: roles }),
}));

beforeEach(() => {
  jest.mocked(apiJson).mockReset();
  canAccess.mockReset().mockReturnValue(true);
  roles = ["manager"];
});

it("offers owners the web POS fallback; nobody else", async () => {
  jest.mocked(apiJson).mockResolvedValue({ release: null } as never);
  roles = ["owner"];
  const { unmount } = render(<PosMovedNotice />);
  expect(
    await screen.findByRole("link", { name: "Turn on the web POS fallback" }),
  ).toHaveAttribute("href", "/settings/desktop-pos");
  unmount();
  roles = ["manager"];
  render(<PosMovedNotice />);
  await screen.findByRole("link", { name: "Set up a counter" });
  expect(screen.queryByRole("link", { name: /fallback/ })).not.toBeInTheDocument();
});

it("says checkout has moved and offers the installer once it is published", async () => {
  jest.mocked(apiJson).mockResolvedValue({
    release: {
      version: "1.2.0",
      downloadUrl: "https://example.test/PharmaCeylonPOS-1.2.0.exe",
      sha256: null,
      releaseNotesUrl: null,
      publishedAt: null,
    },
  } as never);
  render(<PosMovedNotice />);
  expect(
    screen.getByRole("heading", { name: "Checkout has moved to PharmaCeylon POS" }),
  ).toBeInTheDocument();
  expect(
    await screen.findByRole("link", { name: "Download PharmaCeylon POS 1.2.0" }),
  ).toHaveAttribute("href", "https://example.test/PharmaCeylonPOS-1.2.0.exe");
  expect(screen.getByRole("link", { name: "Set up a counter" })).toHaveAttribute(
    "href",
    "/settings/counters",
  );
  expect(screen.getByRole("link", { name: "Find a sale or reprint a receipt" })).toHaveAttribute(
    "href",
    "/sales",
  );
  expect(screen.getByRole("link", { name: "Approve refunds" })).toHaveAttribute(
    "href",
    "/sales?view=pending-approvals",
  );
});

it("never makes up a download link before the installer is published", async () => {
  jest.mocked(apiJson).mockResolvedValue({ release: null } as never);
  render(<PosMovedNotice />);
  await screen.findByRole("link", { name: "Set up a counter" });
  expect(screen.queryByRole("link", { name: /Download/ })).not.toBeInTheDocument();
});

it("lists only the pages this person may open", async () => {
  jest.mocked(apiJson).mockRejectedValue(new Error("offline"));
  canAccess.mockImplementation((roles?: string[]) => !roles || roles.includes("cashier"));
  render(<PosMovedNotice />);
  expect(screen.queryByRole("link", { name: "Set up a counter" })).not.toBeInTheDocument();
  for (const link of screen.queryAllByRole("link")) {
    expect(link.getAttribute("href")).not.toMatch(/^\/settings/);
  }
});
