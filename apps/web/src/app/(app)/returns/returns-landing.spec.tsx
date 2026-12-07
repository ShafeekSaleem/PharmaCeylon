import { render, screen } from "@testing-library/react";
import { useBranchRollout } from "@/lib/branch-rollout";
import { usePermissions } from "@/lib/permissions";
import { queryString } from "./query-string";
import { ReturnsLanding } from "./returns-landing";

jest.mock("@/lib/branch-rollout", () => ({
  useBranchRollout: jest.fn(),
  webPosHidden: (r: { state: string } | null) => r?.state === "live",
}));
jest.mock("@/lib/permissions", () => ({ usePermissions: jest.fn() }));

function setup(state: "not_live" | "live" | "fallback" | null, keys: string[]) {
  jest.mocked(useBranchRollout).mockReturnValue({
    rollout: state ? { state, liveSince: null, fallback: null } : null,
    loading: false,
    resolved: state !== null,
    failed: false,
  });
  jest.mocked(usePermissions).mockReturnValue({ permissionKeys: keys } as never);
  render(<ReturnsLanding />);
}

const ALL = ["returns.approve", "sales.view", "sales.pos_use"];

it("points a live branch at the counter and the refund approvals, not the web till", () => {
  setup("live", ALL);
  expect(screen.getByText(/done at the counter in PharmaCeylon POS/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Refunds waiting for approval" })).toHaveAttribute(
    "href",
    "/sales?view=pending-approvals",
  );
  expect(screen.queryByRole("link", { name: "Refund at the web till" })).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Open supplier returns" })).toHaveAttribute(
    "href",
    "/purchasing/supplier-returns",
  );
});

it("keeps the web till's refunds before go-live and during a fallback", () => {
  setup("not_live", ALL);
  expect(screen.getByRole("link", { name: "Refund at the web till" })).toHaveAttribute(
    "href",
    "/pos?mode=returns",
  );
});

it("treats an unknown branch state as live", () => {
  setup(null, ALL);
  expect(screen.queryByRole("link", { name: "Refund at the web till" })).not.toBeInTheDocument();
});

it("only links what the person may open", () => {
  setup("fallback", []);
  expect(screen.queryByRole("link", { name: "Refund at the web till" })).not.toBeInTheDocument();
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
