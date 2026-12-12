import { resolveWebBaseUrl, webUrl } from "./config";

describe("web back office links (M2 #398 Phase 2)", () => {
  it("is off until the build sets a web address", () => {
    expect(resolveWebBaseUrl(undefined)).toBeNull();
    expect(resolveWebBaseUrl("  ")).toBeNull();
    expect(resolveWebBaseUrl("https://app.example.lk/")).toBe("https://app.example.lk");
    expect(webUrl("/dashboard", null)).toBeNull();
  });

  it("opens only paths on the web back office", () => {
    const base = "https://app.example.lk";
    expect(webUrl("/purchasing?po=1", base)).toBe("https://app.example.lk/purchasing?po=1");
    expect(webUrl("https://evil.example/x", base)).toBeNull();
    expect(webUrl("//evil.example/x", base)).toBeNull();
    expect(webUrl("javascript:alert(1)", base)).toBeNull();
    expect(webUrl(null, base)).toBeNull();
  });
});
