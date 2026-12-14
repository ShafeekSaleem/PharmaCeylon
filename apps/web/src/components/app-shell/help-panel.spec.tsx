import { fireEvent, render, screen } from "@testing-library/react";
import { HelpPanel } from "./help-panel";
import { helpForPath } from "@/lib/help-content";

let mockPath = "/customers";
jest.mock("next/navigation", () => ({ usePathname: () => mockPath }));

describe("HelpPanel", () => {
  beforeEach(() => {
    mockPath = "/customers";
  });

  it("opens from the button with this page's topics and the guide link", () => {
    render(<HelpPanel />);
    fireEvent.click(
      screen.getByRole("button", { name: /help for this page/i }),
    );
    expect(
      screen.getByRole("heading", { name: "Help · Customers" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Who counts as a customer")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Full setup guide" }),
    ).toHaveAttribute("href", "/help/setup-guide");
  });

  it("opens on ? and closes on Escape, but ignores ? typed in a field", () => {
    render(
      <>
        <input aria-label="Search" />
        <HelpPanel />
      </>,
    );
    fireEvent.keyDown(screen.getByLabelText("Search"), { key: "?" });
    expect(
      screen.queryByRole("heading", { name: /^Help ·/ }),
    ).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: "?" });
    expect(
      screen.getByRole("heading", { name: "Help · Customers" }),
    ).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(
      screen.queryByRole("heading", { name: /^Help ·/ }),
    ).not.toBeInTheDocument();
  });

  it("expands a topic to show its detail and link", () => {
    render(<HelpPanel />);
    fireEvent.keyDown(window, { key: "?" });
    const topic = screen.getByRole("button", {
      name: /Bringing customers from another system/,
    });
    expect(topic).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(topic);
    expect(topic).toHaveAttribute("aria-expanded", "true");
    expect(
      screen.getByRole("link", { name: "Import customers" }),
    ).toHaveAttribute("href", "/customers/import");
  });
});

describe("helpForPath", () => {
  it("picks the longest matching prefix and falls back to general help", () => {
    expect(helpForPath("/settings/desktop-pos").page).toBe("Desktop POS");
    expect(helpForPath("/customers/abc").page).toBe("Customers");
    expect(helpForPath("/settings/receipts").page).toBe("PharmaCeylon");
    expect(helpForPath("/customersx").page).toBe("PharmaCeylon");
  });
});
