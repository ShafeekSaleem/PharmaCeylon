import { fireEvent, render, screen } from "@testing-library/react";
import { GlobalSearch } from "./global-search";

jest.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
  useRouter: () => ({ push: jest.fn() }),
}));
jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));

const KEYS = ["sales.pos_use", "purchasing.manage", "transfers.manage", "inventory.view"];

function open() {
  render(<GlobalSearch permissionKeys={KEYS} />);
  fireEvent.focus(screen.getByLabelText("Search products, sales, suppliers and more"));
}

beforeEach(() => localStorage.clear());

describe("GlobalSearch after the web till was removed (P7 #53)", () => {
  it("offers no way into the web till, even from an old recent entry", () => {
    localStorage.setItem(
      "pc_global_search_recent",
      JSON.stringify([
        {
          id: "new-sale",
          type: "action",
          title: "Start a new sale",
          subtitle: "Open POS / Checkout",
          href: "/pos",
          permission: "sales.pos_use",
        },
      ]),
    );
    open();
    expect(screen.queryByText("Start a new sale")).not.toBeInTheDocument();
    expect(screen.getByText("Create purchase order")).toBeInTheDocument();
  });
});
