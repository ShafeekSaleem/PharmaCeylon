import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { apiJson, fetchTenantBranches } from "@/lib/auth-client";
import { notifyPosRolloutChanged } from "@/lib/branch-rollout";
import DesktopPosSettingsPage from "./page";
import { defaultFallbackEnd, fallbackEndProblem, type PosRolloutAdminView } from "./rollout-api";

jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn(), fetchTenantBranches: jest.fn() }));
jest.mock("@/lib/branch-rollout", () => ({ notifyPosRolloutChanged: jest.fn() }));
jest.mock("@/lib/use-auth", () => ({ useAuth: () => ({ branchId: "b1" }) }));
let roles: string[] = ["owner"];
jest.mock("@/lib/use-role-access", () => ({ useRoleAccess: () => ({ userRoles: roles }) }));

const checklist = [
  { key: "counter_enrolled", label: "At least one counter is enrolled", status: "passed" },
  { key: "staff_prepared", label: "Staff are prepared on a counter", status: "missing" },
  { key: "test_receipt", label: "A test receipt has been printed", status: "passed" },
] as const;

function view(over: Partial<PosRolloutAdminView>): PosRolloutAdminView {
  return {
    branchId: "b1",
    state: "not_live",
    liveSince: null,
    fallback: null,
    checklist: [...checklist],
    canGoLive: false,
    maxFallbackHours: 168,
    ...over,
  };
}

beforeEach(() => {
  roles = ["owner"];
  jest.mocked(apiJson).mockReset();
  jest.mocked(notifyPosRolloutChanged).mockReset();
  jest
    .mocked(fetchTenantBranches)
    .mockResolvedValue([{ id: "b1", code: "COL", name: "Colombo 03", city: null, timezone: "Asia/Colombo" }]);
});

it("blocks going live until the checklist passes", async () => {
  jest.mocked(apiJson).mockResolvedValue(view({}) as never);
  render(<DesktopPosSettingsPage />);
  expect(await screen.findByText("Staff are prepared on a counter")).toBeInTheDocument();
  expect(screen.getByText("Not yet")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Go live" })).toBeDisabled();
});

it("goes live after confirming and tells open shells", async () => {
  jest.mocked(apiJson).mockImplementation(async (path, init) =>
    (init?.method === "POST"
      ? view({ state: "live", liveSince: "2026-12-07T10:00:00.000Z", canGoLive: false })
      : view({ canGoLive: true, checklist: checklist.map((c) => ({ ...c, status: "passed" as const })) })) as never,
  );
  render(<DesktopPosSettingsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Go live" }));
  const dialogButtons = await screen.findAllByRole("button", { name: "Go live" });
  fireEvent.click(dialogButtons[dialogButtons.length - 1]);
  await screen.findByRole("button", { name: "Start web POS fallback" });
  expect(apiJson).toHaveBeenCalledWith("/tenant/branches/b1/pos-rollout/live", { method: "POST" });
  expect(notifyPosRolloutChanged).toHaveBeenCalled();
});

it("starts a fallback with the end time and reason the owner set", async () => {
  jest.mocked(apiJson).mockImplementation(async (path, init) =>
    (init?.method === "POST"
      ? view({
          state: "fallback",
          liveSince: "2026-12-01T00:00:00.000Z",
          fallback: { startedAt: "2026-12-07T10:00:00.000Z", endsAt: "2099-01-01T12:00:00.000Z" },
        })
      : view({ state: "live", liveSince: "2026-12-01T00:00:00.000Z" })) as never,
  );
  render(<DesktopPosSettingsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "Start web POS fallback" }));
  expect(screen.getByText(/current SLMC registration/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Why the counters can't sell (optional)"), {
    target: { value: "Power cut" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Start fallback" }));
  await screen.findByRole("button", { name: "End fallback now" });
  const call = jest.mocked(apiJson).mock.calls.find(([p]) => String(p).endsWith("/fallback"));
  expect(call?.[1]?.method).toBe("POST");
  const body = JSON.parse(String(call?.[1]?.body));
  expect(body.reason).toBe("Power cut");
  expect(new Date(body.endsAt).getTime()).toBeGreaterThan(Date.now());
});

it("shows managers the state without the controls", async () => {
  roles = ["manager"];
  jest.mocked(apiJson).mockResolvedValue(view({ state: "live" }) as never);
  render(<DesktopPosSettingsPage />);
  expect(await screen.findByText("Only an owner can change this.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Start web POS fallback" })).not.toBeInTheDocument();
});

it("ends a running fallback", async () => {
  jest.mocked(apiJson).mockImplementation(async (_path, init) =>
    (init?.method === "DELETE"
      ? view({ state: "live" })
      : view({
          state: "fallback",
          fallback: { startedAt: "2026-12-07T10:00:00.000Z", endsAt: "2099-01-01T12:00:00.000Z" },
        })) as never,
  );
  render(<DesktopPosSettingsPage />);
  fireEvent.click(await screen.findByRole("button", { name: "End fallback now" }));
  fireEvent.click(await screen.findByRole("button", { name: "End fallback" }));
  await waitFor(() =>
    expect(apiJson).toHaveBeenCalledWith("/tenant/branches/b1/pos-rollout/fallback", { method: "DELETE" }),
  );
});

describe("fallback end time", () => {
  const now = new Date("2026-12-07T10:10:00");
  it("defaults to about four hours ahead, on the half hour", () => {
    expect(defaultFallbackEnd(now)).toBe("2026-12-07T14:30");
  });
  it("must be ahead and within the longest fallback", () => {
    expect(fallbackEndProblem("2026-12-07T09:00", 168, now)).toMatch(/future/);
    expect(fallbackEndProblem("2026-12-20T09:00", 168, now)).toMatch(/at most 7 days/);
    expect(fallbackEndProblem("2026-12-08T09:00", 168, now)).toBeNull();
  });
});
