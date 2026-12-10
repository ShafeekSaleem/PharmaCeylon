import { productOperationalLinks } from "./product-routes";

describe("productOperationalLinks (P7 #53)", () => {
  it("never links the removed web till", () => {
    const links = productOperationalLinks("p1");
    expect(links.some((l) => l.id === "pos")).toBe(false);
    expect(links.some((l) => l.href.startsWith("/pos"))).toBe(false);
    expect(links.length).toBeGreaterThan(0);
  });
});
