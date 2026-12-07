import { productOperationalLinks } from "./product-routes";

describe("productOperationalLinks (W2 #64)", () => {
  it("offers the web till while the branch still sells from the web", () => {
    const links = productOperationalLinks("p1", { posHidden: false });
    expect(links.find((l) => l.id === "pos")?.href).toBe("/pos?productId=p1");
  });

  it("drops the web till where checkout has moved to PharmaCeylon POS", () => {
    const links = productOperationalLinks("p1", { posHidden: true });
    expect(links.some((l) => l.id === "pos")).toBe(false);
    expect(links.some((l) => l.href.startsWith("/pos"))).toBe(false);
    expect(links.length).toBeGreaterThan(0);
  });
});
