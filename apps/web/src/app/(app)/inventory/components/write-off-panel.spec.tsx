import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { WriteOffPanel } from "./write-off-panel";
import { apiJson } from "@/lib/auth-client";
import { useBranchRollout } from "@/lib/branch-rollout";

jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));
jest.mock("@/lib/use-auth", () => ({ useAuth: () => ({ branchId: "branch", user: { id: "cashier" } }) }));
jest.mock("../hooks/use-inventory-access", () => ({ useInventoryAccess: () => ({ canWriteOff: true }) }));
jest.mock("@/lib/permissions", () => ({ usePermissions: () => ({ canSelfApprove: false }) }));
jest.mock("@/lib/branch-rollout", () => ({ useBranchRollout: jest.fn() }));
const base = { id: "held", status: "awaiting_approval", executionApprovalId: null, qty: 2, kind: "lost", kindLabel: "Lost",
  note: "Missing", requestReason: "Missing", fromQuarantine: false,
  product: { name: "Test tablets" }, batch: { batchNo: "B-1" }, requester: { id: "other", fullName: "Colleague" },
  approvalReview: { expectedVersion: 1, expectedDigest: "a".repeat(64) } };

function rollout(state: "not_live" | "live" | "fallback" | null) {
  jest.mocked(useBranchRollout).mockReturnValue({
    rollout: state ? { state, liveSince: null, fallback: null } : null,
    loading: false, resolved: state !== null, failed: false,
  } as never);
}
beforeEach(() => {
  jest.mocked(apiJson).mockReset();
  rollout("not_live");
});

it("approval does not post stock until the separate Post write-off action is selected", async () => {
  let row = { ...base, executionApprovalId: null as string | null };
  jest.mocked(apiJson).mockImplementation(async (path) => {
    if (path === "/inventory/held-adjustments") return [row] as never;
    if (path === "/inventory/write-offs/summary") return { rows: [] } as never;
    if (String(path).endsWith("/accept")) row = { ...row, status: "approved", executionApprovalId: "approval-id" };
    return {} as never;
  });
  Object.defineProperty(globalThis.crypto, "randomUUID", { configurable: true, value: () => "approval-id" });
  render(<WriteOffPanel onChanged={jest.fn()} onError={jest.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Approve write-off" }));
  const postButton = await screen.findByRole("button", { name: "Post write-off" });
  expect(apiJson).not.toHaveBeenCalledWith(expect.stringMatching(/\/post$/), expect.anything());
  expect(apiJson).toHaveBeenCalledWith("/inventory/held-adjustments/held/accept", expect.objectContaining({
    body: JSON.stringify({ approvalId: "approval-id", ...base.approvalReview }),
  }));
  fireEvent.click(postButton);
  await waitFor(() => expect(apiJson).toHaveBeenCalledWith("/inventory/held-adjustments/held/post", expect.objectContaining({ method: "POST" })));
});

it("allows posting someone else's approval even when the requester cannot self-approve", async () => {
  jest.mocked(apiJson).mockImplementation(async path => String(path).endsWith("/summary") ? { rows: [] } as never
    : [{ ...base, status: "approved", executionApprovalId: "approval-id", requester: { id: "cashier", fullName: "Me" } }] as never);
  render(<WriteOffPanel onChanged={jest.fn()} onError={jest.fn()} />);
  expect(await screen.findByRole("button", { name: "Post write-off" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: "Review approval" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Correct" })).not.toBeInTheDocument();
});

it.each(["live", "fallback", "unknown"] as const)("hands an approved write-off to the counter when the branch is %s", async (state) => {
  rollout(state === "unknown" ? null : state);
  jest.mocked(apiJson).mockImplementation(async path => String(path).endsWith("/summary") ? { rows: [] } as never
    : [{ ...base, status: "approved", executionApprovalId: "approval-id" }] as never);
  render(<WriteOffPanel onChanged={jest.fn()} onError={jest.fn()} />);
  expect(await screen.findByText("Approved — waiting at the counter")).toBeInTheDocument();
  expect(screen.getByText(/Post the write-off in PharmaCeylon POS at/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Post write-off" })).not.toBeInTheDocument();
  // Approving, correcting and rejecting stay on the web.
  expect(screen.getByRole("button", { name: "Review approval" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Correct" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Reject" })).toBeInTheDocument();
});

it("corrects the quantity against the displayed preview and says it needs approving again", async () => {
  rollout("live");
  const onChanged = jest.fn();
  jest.mocked(apiJson).mockImplementation(async (path, options) => {
    if (String(path).endsWith("/summary")) return { rows: [] } as never;
    if (options?.method === "PATCH") return { ...base, qty: 1, needsFreshApproval: true } as never;
    return [{ ...base, status: "approved", executionApprovalId: "approval-id" }] as never;
  });
  render(<WriteOffPanel onChanged={onChanged} onError={jest.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Correct" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByRole("button", { name: "Save note" })).toBeInTheDocument();
  fireEvent.change(within(dialog).getByLabelText("Units to write off"), { target: { value: "1" } });
  expect(within(dialog).getByText(/its approval is withdrawn/)).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole("button", { name: "Save correction" }));
  await waitFor(() => expect(apiJson).toHaveBeenCalledWith("/inventory/held-adjustments/held", expect.objectContaining({
    method: "PATCH",
    body: JSON.stringify({ ...base.approvalReview, qty: 1, kind: "lost", fromQuarantine: false, note: "Missing" }),
  })));
  await waitFor(() => expect(onChanged).toHaveBeenCalledWith(expect.stringMatching(/approve it again/)));
});

it("needs a note before correcting to a correction with no reason on file", async () => {
  jest.mocked(apiJson).mockImplementation(async path => String(path).endsWith("/summary") ? { rows: [] } as never
    : [{ ...base, note: null, requestReason: null }] as never);
  render(<WriteOffPanel onChanged={jest.fn()} onError={jest.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Correct" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("What happened"), { target: { value: "correction" } });
  expect(within(dialog).getByRole("button", { name: "Save correction" })).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText("Note"), { target: { value: "Count was short" } });
  expect(within(dialog).getByRole("button", { name: "Save correction" })).toBeEnabled();
});

it("treats a note edit on a correction as material, since it is the reason posted", async () => {
  jest.mocked(apiJson).mockImplementation(async path => String(path).endsWith("/summary") ? { rows: [] } as never
    : [{ ...base, kind: "correction", kindLabel: "Correction", note: "Count off", requestReason: "Count off",
      status: "approved", executionApprovalId: "approval-id" }] as never);
  render(<WriteOffPanel onChanged={jest.fn()} onError={jest.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Correct" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByRole("button", { name: "Save note" })).toBeInTheDocument();
  fireEvent.change(within(dialog).getByLabelText("Note"), { target: { value: "Counted 3 short" } });
  expect(within(dialog).getByRole("button", { name: "Save correction" })).toBeInTheDocument();
  expect(within(dialog).getByText(/its approval is withdrawn/)).toBeInTheDocument();
});

it("after a refused save, reloads and retries against the current preview", async () => {
  const fresh = { expectedVersion: 2, expectedDigest: "b".repeat(64) };
  let review = base.approvalReview;
  let patches = 0;
  const onError = jest.fn();
  jest.mocked(apiJson).mockImplementation(async (path, options) => {
    if (String(path).endsWith("/summary")) return { rows: [] } as never;
    if (options?.method === "PATCH") {
      patches += 1;
      if (patches === 1) {
        review = fresh;
        throw new Error("This write-off changed; refresh before saving corrections");
      }
      return { ...base, qty: 1, needsFreshApproval: true } as never;
    }
    return [{ ...base, approvalReview: review }] as never;
  });
  render(<WriteOffPanel onChanged={jest.fn()} onError={onError} />);
  fireEvent.click(await screen.findByRole("button", { name: "Correct" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("Units to write off"), { target: { value: "1" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save correction" }));
  await waitFor(() => expect(onError).toHaveBeenCalledWith(expect.stringMatching(/changed; refresh/)));
  // The dialog stays open with the typed quantity, now pinned to the reloaded preview.
  await waitFor(() => expect(apiJson).toHaveBeenCalledTimes(5));
  expect(within(screen.getByRole("dialog")).getByLabelText("Units to write off")).toHaveValue(1);
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Save correction" }));
  await waitFor(() => expect(apiJson).toHaveBeenLastCalledWith("/inventory/held-adjustments/held", expect.objectContaining({
    method: "PATCH",
    body: JSON.stringify({ ...fresh, qty: 1, kind: "lost", fromQuarantine: false, note: "Missing" }),
  })));
});

it("closes the correction when the write-off was decided meanwhile", async () => {
  let rows: unknown[] = [base];
  const onError = jest.fn();
  jest.mocked(apiJson).mockImplementation(async (path, options) => {
    if (String(path).endsWith("/summary")) return { rows: [] } as never;
    if (options?.method === "PATCH") {
      rows = [];
      throw new Error("This write-off has already been decided — refresh to see it");
    }
    return rows as never;
  });
  render(<WriteOffPanel onChanged={jest.fn()} onError={onError} />);
  fireEvent.click(await screen.findByRole("button", { name: "Correct" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("Units to write off"), { target: { value: "1" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save correction" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(onError).toHaveBeenCalled();
});

it("marks a write-off corrected after approval as needing fresh approval, with what changed", async () => {
  jest.mocked(apiJson).mockImplementation(async path => String(path).endsWith("/summary") ? { rows: [] } as never
    : [{ ...base, qty: 1, lastApproval: { state: "changed", approvedVersion: 1, approvedAt: "2026-12-01T10:00:00Z",
      changes: ["the details", "quantity", "value"] } }] as never);
  render(<WriteOffPanel onChanged={jest.fn()} onError={jest.fn()} />);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Changed since approval — needs fresh approval. What changed: the details, quantity and value.");
  expect(screen.getByText(/Corrected, awaiting fresh approval/)).toBeInTheDocument();
});

it("shows no warning for a write-off never approved", async () => {
  jest.mocked(apiJson).mockImplementation(async path => String(path).endsWith("/summary") ? { rows: [] } as never
    : [{ ...base, lastApproval: { state: "none", approvedVersion: null, approvedAt: null, changes: [] } }] as never);
  render(<WriteOffPanel onChanged={jest.fn()} onError={jest.fn()} />);
  expect(await screen.findByText(/Awaiting approval/)).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
