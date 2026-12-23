import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { apiJson } from "@/lib/auth-client";
import type { SaleActivityEntry } from "../types";
import { SaleActivity, activityDetail, activityTitle } from "./sale-activity";

jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));

const mockApi = apiJson as jest.Mock;

function entry(overrides: Partial<SaleActivityEntry> = {}): SaleActivityEntry {
  return {
    id: "e1",
    kind: "sale.posted",
    at: "2026-12-21T08:35:00Z",
    actor: { id: "u1", fullName: "Dinesh W." },
    details: {},
    ...overrides,
  };
}

beforeEach(() => mockApi.mockReset());

describe("activity labels", () => {
  it("counts reprinted copies from the original", () => {
    expect(
      activityTitle(
        entry({ kind: "sale.receipt_reprinted", details: { count: 1 } }),
      ),
    ).toBe("Receipt printed again (2nd copy)");
    expect(
      activityTitle(
        entry({ kind: "sale.receipt_reprinted", details: { count: 10 } }),
      ),
    ).toBe("Receipt printed again (11th copy)");
  });

  it("falls back to the event's own words", () => {
    expect(activityTitle(entry({ kind: "sale.something_new" }))).toBe(
      "Something new",
    );
  });

  it("shows where a reprint happened and why a sale was voided", () => {
    expect(
      activityDetail(
        entry({
          kind: "sale.receipt_reprinted",
          details: { count: 1, counterLabel: "Counter 2" },
        }),
      ),
    ).toBe("at Counter 2");
    expect(
      activityDetail(
        entry({ kind: "sale.voided", details: { reason: "Wrong item" } }),
      ),
    ).toBe("“Wrong item”");
    // Voided at a counter: a manager approved it with their PIN.
    expect(
      activityDetail(
        entry({
          kind: "sale.voided",
          details: {
            amount: "200.00",
            refundedTo: [{ method: "cash", amount: "200.00" }],
            approverName: "Sanduni F.",
            reason: "Rung up by mistake",
          },
        }),
      ),
    ).toMatch(/200\.00 · to cash · approved by Sanduni F\. · “Rung up by mistake”$/);
    expect(activityDetail(entry())).toBeNull();
  });

  it("shows a till refund's total and where it went, from the real payload", () => {
    const refunded = (refundedTo: unknown) =>
      activityDetail(entry({ kind: "sale.refunded", details: { refundTotal: "60.00", refundedTo } }));
    expect(refunded([{ method: "cash", amount: "60.00" }])).toMatch(/60\.00 · to cash$/);
    expect(
      refunded([
        { method: "cash", amount: "40.00" },
        { method: "card", amount: "20.00" },
      ]),
    ).toMatch(/60\.00 · to cash .*40\.00 \+ card .*20\.00$/);
  });
});

describe("SaleActivity", () => {
  it("lists what happened and adds a note on top", async () => {
    mockApi.mockImplementation((path: string, init?: RequestInit) => {
      if (path === "/sales/history/sale-1/activity") {
        return Promise.resolve([
          entry({
            id: "e2",
            kind: "sale.receipt_reprinted",
            at: "2026-12-21T09:00:00Z",
            details: { count: 1, counterLabel: "Counter 2" },
          }),
          entry(),
        ]);
      }
      if (path === "/sales/sale-1/notes" && init?.method === "POST") {
        expect(JSON.parse(String(init.body))).toEqual({
          body: "Customer called back",
        });
        return Promise.resolve(
          entry({
            id: "n1",
            kind: "sale.note",
            at: "2026-12-21T09:30:00Z",
            body: "Customer called back",
          }),
        );
      }
      return Promise.reject(new Error(`unexpected ${path}`));
    });

    render(<SaleActivity saleId="sale-1" />);
    expect(
      await screen.findByText("Receipt printed again (2nd copy)"),
    ).toBeInTheDocument();
    expect(screen.getByText("Sold")).toBeInTheDocument();

    const add = screen.getByRole("button", { name: "Add note" });
    expect(add).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Note for the team"), {
      target: { value: "  Customer called back " },
    });
    fireEvent.click(add);

    expect(await screen.findByText("Customer called back")).toBeInTheDocument();
    const items = screen.getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("Customer called back");
    await waitFor(() =>
      expect(screen.getByLabelText("Note for the team")).toHaveValue(""),
    );
  });

  it("says when a note couldn't be saved and keeps the text", async () => {
    mockApi.mockImplementation((path: string) =>
      path.endsWith("/activity")
        ? Promise.resolve([])
        : Promise.reject(new Error("You can't add notes here")),
    );
    render(<SaleActivity saleId="sale-1" />);
    expect(
      await screen.findByText("Nothing recorded for this sale yet."),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Note for the team"), {
      target: { value: "Check stock" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You can't add notes here",
    );
    expect(screen.getByLabelText("Note for the team")).toHaveValue(
      "Check stock",
    );
  });
});
