import { resolveWebBaseUrl, setServerWebUrl, subscribeWebUrl, webUrl } from "./config";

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

describe("the web address from the server (Dec 14 review)", () => {
  afterEach(() => setServerWebUrl(null));

  it("is used when the build names none, and the build's own address wins", () => {
    expect(resolveWebBaseUrl(undefined, "https://web.example.lk")).toBe("https://web.example.lk");
    expect(resolveWebBaseUrl("https://build.example.lk", "https://web.example.lk")).toBe(
      "https://build.example.lk",
    );
  });

  it("keeps only an https origin and tells the screens when it changes", () => {
    const heard = jest.fn();
    const stop = subscribeWebUrl(heard);
    setServerWebUrl("https://web.example.lk/");
    expect(resolveWebBaseUrl(undefined)).toBe("https://web.example.lk");
    expect(heard).toHaveBeenCalledTimes(1);
    setServerWebUrl("https://web.example.lk");
    expect(heard).toHaveBeenCalledTimes(1);
    for (const bad of ["http://web.example.lk", "javascript:alert(1)", "not a url", ""]) {
      setServerWebUrl(bad);
      expect(resolveWebBaseUrl(undefined)).toBeNull();
    }
    stop();
  });
});
