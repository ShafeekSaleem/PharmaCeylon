import { render, screen } from "@testing-library/react";
import { usePermissions } from "@/lib/permissions";
import { queryString } from "./query-string";
import { ReturnsLanding } from "./returns-landing";

jest.mock("@/lib/permissions", () => ({ usePermissions: jest.fn() }));

function setup(keys: string[]) {
  jest.mocked(usePermissions).mockReturnValue({ permissionKeys: keys } as never);
  render(<ReturnsLanding />);
}

const ALL = ["returns.approve", "sales.view", "sales.pos_use"];

it("points refunds at the counter and the refund approvals, never a web till", () => {
  setup(ALL);
  expect(screen.getByText(/done at the counter in PharmaCeylon POS/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Refunds waiting for approval" })).toHaveAttribute(
    "href",
    "/sales?view=pending-approvals",
  );
  for (const link of screen.getAllByRole("link")) {
    expect(link.getAttribute("href")).not.toMatch(/^\/pos/);
  }
  expect(screen.getByRole("link", { name: "Open supplier returns" })).toHaveAttribute(
    "href",
    "/purchasing/supplier-returns",
  );
});

it("only links what the person may open", () => {
  setup([]);
  expect(screen.queryByRole("link", { name: "Refunds waiting for approval" })).not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Find the sale" })).not.toBeInTheDocument();
});

describe("queryString", () => {
  it("passes old supplier-return links on intact", () => {
    expect(queryString({ return: "r1" })).toBe("return=r1");
    expect(queryString({ status: "pending_approval", productId: ["a", "b"], x: undefined })).toBe(
      "status=pending_approval&productId=a&productId=b",
    );
    expect(queryString({})).toBe("");
  });
});
