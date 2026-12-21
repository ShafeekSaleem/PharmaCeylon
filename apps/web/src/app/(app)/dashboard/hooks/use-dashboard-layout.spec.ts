import { act, renderHook, waitFor } from "@testing-library/react";
import { apiJson } from "@/lib/auth-client";
import { useDashboardLayout } from "./use-dashboard-layout";
import { DEFAULT_LAYOUTS } from "../widgets/default-layouts";
import type { WidgetDef } from "../widgets/types";

jest.mock("@/lib/auth-client", () => ({ apiJson: jest.fn() }));
const request = jest.mocked(apiJson);

const catalog = [
  { key: "branch.sales-trend", width: "narrow", rows: 12 },
  { key: "branch.financial", width: "wide", rows: 12 },
] as unknown as WidgetDef[];

const saved = [
  { key: "branch.sales-trend", x: 8, y: 0 },
  { key: "view:branch", x: 0, y: 0 },
  { key: "figure:branch:stock-value", x: 0, y: 0 },
  { key: "view:branches", x: 0, y: 0 },
  { key: "signal-off:branches:counters", x: 0, y: 0 },
];

beforeEach(() => {
  request.mockReset();
  request.mockImplementation(async (_path, options) =>
    options?.method === "PUT"
      ? JSON.parse(String(options.body))
      : { widgets: saved, updatedAt: "2026-12-18T00:00:00Z" },
  );
});

it("saves the All branches view without touching the Current branch layout", async () => {
  const { result } = renderHook(() => useDashboardLayout("owner", [], "branches"));
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.preferences.hiddenSignals).toEqual(["counters"]);

  act(() =>
    result.current.updatePreferences({
      ...result.current.preferences,
      figures: ["net-sales", "visits", "completed-sales", "average-sale"],
    }),
  );
  expect(result.current.isDirty).toBe(true);
  await act(() => result.current.save());

  const body = JSON.parse(String(request.mock.calls.at(-1)![1]!.body));
  expect(body.widgets.map((w: { key: string }) => w.key).sort()).toEqual(
    [
      "branch.sales-trend",
      "figure:branch:stock-value",
      "view:branch",
      "view:branches",
      "figure:branches:net-sales",
      "figure:branches:visits",
      "figure:branches:completed-sales",
      "figure:branches:average-sale",
      "signal-off:branches:counters",
      // Dec 21: All branches keeps its own canvas, saved with its settings (empty here, as this
      // catalog has none of its widgets).
      "canvas:branches",
    ].sort(),
  );
});

it("resets only its own view", async () => {
  const { result } = renderHook(() => useDashboardLayout("owner", catalog, "branch"));
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.preferences.figures).toEqual(["stock-value"]);
  await act(() => result.current.resetToDefault());

  const body = JSON.parse(String(request.mock.calls.at(-1)![1]!.body));
  expect(body.widgets.map((w: { key: string }) => w.key)).toEqual([
    "view:branches",
    "signal-off:branches:counters",
  ]);
  expect(result.current.layout).toEqual(DEFAULT_LAYOUTS.owner);
  expect(result.current.preferences.figures).toBeNull();
});

it("keeps the default canvas when only the All branches view was ever saved", async () => {
  request.mockResolvedValueOnce({
    widgets: [{ key: "view:branches", x: 0, y: 0 }],
    updatedAt: "2026-12-18T00:00:00Z",
  });
  const { result } = renderHook(() => useDashboardLayout("owner", catalog, "branch"));
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.layout).toEqual(DEFAULT_LAYOUTS.owner);
});
