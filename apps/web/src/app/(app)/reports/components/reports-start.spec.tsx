import { render, screen } from "@testing-library/react";
import { ReportsStart } from "./reports-start";

const mockPermissions = { permissionKeys: [] as string[] };
const mockRoles = { manages: false };

jest.mock("@/lib/permissions", () => ({
  usePermissions: () => mockPermissions,
}));
jest.mock("@/lib/use-role-access", () => ({
  useRoleAccess: () => ({ canAccess: () => mockRoles.manages }),
}));
jest.mock("@/components/ui", () => {
  const actual = jest.requireActual("@/components/ui/start-tiles");
  return { StartTiles: actual.StartTiles, usePracticeExampleTile: () => [] };
});

describe("ReportsStart", () => {
  it("offers an owner every way to get the first figures in", () => {
    mockPermissions.permissionKeys = ["products.import", "purchasing.manage"];
    mockRoles.manages = true;
    render(<ReportsStart wholePharmacy />);
    expect(
      screen.getByRole("heading", { name: "Nothing to report yet" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/once your pharmacy has stock, sales or orders/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Bring in your opening stock/ }),
    ).toHaveAttribute("href", "/products/import?mode=stage");
    expect(
      screen.getByRole("link", { name: /Set up a counter/ }),
    ).toHaveAttribute("href", "/settings/counters");
    expect(
      screen.getByRole("link", { name: /Start an order/ }),
    ).toHaveAttribute("href", "/purchasing");
  });

  it("only offers what the person may do", () => {
    mockPermissions.permissionKeys = [];
    mockRoles.manages = false;
    render(<ReportsStart wholePharmacy={false} />);
    expect(
      screen.getByText(/once this branch has stock, sales or orders/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
