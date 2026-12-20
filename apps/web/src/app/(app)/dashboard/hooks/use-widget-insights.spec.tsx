import { act, render, screen } from "@testing-library/react";
import type { WidgetInsightsResponse } from "@pharmaceylon/shared";
import { WidgetInsightsProvider, useWidgetInsights } from "./use-widget-insights";

const apiJson = jest.fn();
jest.mock("@/lib/auth-client", () => ({
  apiJson: (...args: unknown[]) => apiJson(...args),
}));

const answer = (headline: string): WidgetInsightsResponse => ({
  asOf: "2026-12-20T10:00:00.000Z",
  scope: "branch",
  branches: 1,
  widgets: {
    priorities: [
      {
        id: "priorities.unassigned",
        tone: "attention",
        headline,
        detail: "",
        action: { label: "Assign tasks", href: "/dashboard?work=branch&filter=overdue" },
        why: "Rule.",
      },
    ],
  },
});

function Headline() {
  const notes = useWidgetInsights("priorities");
  return <p>{notes[0]?.headline ?? "none"}</p>;
}

function show(branchId = "b1") {
  return render(
    <WidgetInsightsProvider scope="branch" branchId={branchId}>
      <Headline />
    </WidgetInsightsProvider>,
  );
}

const refresh = () => act(() => void window.dispatchEvent(new Event("dashboard:refresh")));

beforeEach(() => apiJson.mockReset());

it("lets an ask on its way finish when the dashboard refreshes", async () => {
  let finish: (value: WidgetInsightsResponse) => void = () => undefined;
  apiJson.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  show();
  refresh();
  refresh();
  expect(apiJson).toHaveBeenCalledTimes(1);
  const signal = (apiJson.mock.calls[0][1] as RequestInit).signal as AbortSignal;
  await act(async () => finish(answer("3 overdue tasks have nobody assigned.")));
  expect(signal.aborted).toBe(false);
  expect(screen.getByText("3 overdue tasks have nobody assigned.")).toBeTruthy();
});

it("asks again on the next refresh once the last ask has come back", async () => {
  apiJson.mockResolvedValueOnce(answer("First.")).mockResolvedValueOnce(answer("Second."));
  show();
  await screen.findByText("First.");
  refresh();
  await screen.findByText("Second.");
  expect(apiJson).toHaveBeenCalledTimes(2);
});

it("keeps the notes it has when a later ask fails", async () => {
  apiJson.mockResolvedValueOnce(answer("Kept.")).mockRejectedValueOnce(new Error("offline"));
  show();
  await screen.findByText("Kept.");
  refresh();
  await act(async () => undefined);
  expect(screen.getByText("Kept.")).toBeTruthy();
});

it("drops the old branch's notes and its ask when the branch changes", async () => {
  apiJson.mockReturnValueOnce(new Promise(() => undefined)).mockResolvedValueOnce(answer("Branch 2."));
  const view = show("b1");
  const first = (apiJson.mock.calls[0][1] as RequestInit).signal as AbortSignal;
  view.rerender(
    <WidgetInsightsProvider scope="branch" branchId="b2">
      <Headline />
    </WidgetInsightsProvider>,
  );
  expect(first.aborted).toBe(true);
  await screen.findByText("Branch 2.");
  expect((apiJson.mock.calls[1][1] as { headers: Record<string, string> }).headers["x-branch-id"]).toBe("b2");
});
