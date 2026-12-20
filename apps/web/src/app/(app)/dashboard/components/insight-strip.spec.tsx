import { fireEvent, render, screen } from "@testing-library/react";
import type { WidgetInsight, WidgetInsightsResponse } from "@pharmaceylon/shared";
import { WidgetInsightsContext } from "../hooks/use-widget-insights";
import { InsightStrip } from "./insight-strip";

jest.mock("@/lib/use-auth", () => ({
  useAuth: () => ({ user: { id: "user-1" } }),
}));
jest.mock("../lib/pos-links", () => ({
  dashboardHref: (href: string) => href,
}));

const note = (id: string, tone: WidgetInsight["tone"], headline: string): WidgetInsight => ({
  id,
  tone,
  headline,
  detail: "Detail.",
  action: { label: `Open ${id}`, href: `/go/${id}` },
  why: `Rule for ${id}.`,
});

function show(widgets: WidgetInsightsResponse["widgets"]) {
  return render(
    <WidgetInsightsContext.Provider value={widgets}>
      <InsightStrip widget="stockHealth" />
    </WidgetInsightsContext.Provider>,
  );
}

beforeEach(() => window.localStorage.clear());

describe("InsightStrip", () => {
  it("shows nothing when the widget has nothing to act on", () => {
    const { container } = show({ salesTrend: [note("a", "risk", "Other widget")] });
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the most urgent note with its button, and steps through the rest", () => {
    show({
      stockHealth: [note("a", "risk", "First note."), note("b", "info", "Second note.")],
    });
    expect(screen.getByText("First note.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open a" })).toHaveAttribute("href", "/go/a");
    expect(screen.getByText("1 of 2")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next insight" }));
    expect(screen.getByText("Second note.")).toBeInTheDocument();
    expect(screen.getByText("2 of 2")).toBeInTheDocument();
  });

  it("explains why, lists all, and hides a note for today", () => {
    show({
      stockHealth: [note("a", "attention", "First note."), note("b", "good", "Second note.")],
    });
    fireEvent.click(screen.getByRole("button", { name: "More about this insight" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Why am I seeing this?" }));
    expect(screen.getByText(/Rule for a\./)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "More about this insight" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Show all 2" }));
    expect(screen.getByRole("list", { name: "All insights for this widget" })).toHaveTextContent("Second note.");

    fireEvent.click(screen.getByRole("button", { name: "More about this insight" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Hide for today" }));
    expect(screen.queryByText("First note.")).not.toBeInTheDocument();
    expect(screen.getByText("Second note.")).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem("pc.widget-insights.hidden")!)).toMatchObject({
      user: "user-1",
      ids: ["a"],
    });
  });
});
