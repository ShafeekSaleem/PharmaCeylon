import { render, screen } from "@testing-library/react";
import SetupGuidePage from "./page";
import { SETUP_GUIDE } from "@/lib/setup-guide";

describe("Setup guide", () => {
  it("lists every stage with a contents link and its own page links", () => {
    render(<SetupGuidePage />);
    expect(
      screen.getByRole("heading", { name: "Setup guide" }),
    ).toBeInTheDocument();
    for (const section of SETUP_GUIDE) {
      expect(
        screen.getByRole("heading", { name: section.title }),
      ).toBeInTheDocument();
      expect(screen.getByRole("link", { name: section.title })).toHaveAttribute(
        "href",
        `#${section.id}`,
      );
    }
    expect(screen.getByRole("link", { name: "Go-live check" })).toHaveAttribute(
      "href",
      "/get-started/go-live",
    );
  });
});
