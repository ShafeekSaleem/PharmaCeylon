import { renderHook, waitFor } from "@testing-library/react";
import { useDailyWorkOverview } from "./use-daily-work-overview";

const replace = jest.fn();
let mockSearch = "";

jest.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/dashboard",
  useSearchParams: () => new URLSearchParams(mockSearch),
}));

describe("useDailyWorkOverview", () => {
  beforeEach(() => {
    replace.mockClear();
    mockSearch = "";
    sessionStorage.clear();
    sessionStorage.setItem(
      "pharmaceylon-daily-work-session",
      JSON.stringify({ filter: "all", clientFilters: {}, overview: true }),
    );
  });

  it("is false without ?work=branches even when session stored overview", () => {
    const { result } = renderHook(() => useDailyWorkOverview());
    expect(result.current.overview).toBe(false);
  });

  it("is true only when ?work=branches is present", () => {
    mockSearch = "work=branches";
    const { result } = renderHook(() => useDailyWorkOverview());
    expect(result.current.overview).toBe(true);
  });

  it("clears the query when leaving overview mode", async () => {
    mockSearch = "work=branches&foo=1";
    const { result } = renderHook(() => useDailyWorkOverview());
    result.current.setOverviewMode(false);
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/dashboard?foo=1", { scroll: false }),
    );
  });
});