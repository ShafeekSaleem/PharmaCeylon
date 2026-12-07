import { IS_PUBLIC_KEY } from "../security/decorators/public.decorator";
import { DesktopReleaseController } from "./desktop-release.controller";
import { readDesktopRelease } from "./desktop-release";

const full = {
  DESKTOP_RELEASE_VERSION: "1.4.2",
  DESKTOP_RELEASE_URL:
    "https://downloads.example.com/PharmaCeylon-POS-Setup-1.4.2.exe",
  DESKTOP_RELEASE_SHA256: "A".repeat(64),
  DESKTOP_RELEASE_NOTES_URL: "https://downloads.example.com/notes/1.4.2",
  DESKTOP_RELEASE_PUBLISHED_AT: "2026-12-01",
};

describe("readDesktopRelease (W6 #68)", () => {
  it("is null until P7 configures a release, with nothing to complain about", () => {
    expect(readDesktopRelease({})).toEqual({
      view: { release: null },
      problems: [],
    });
  });

  it("reads a complete release, checksum in lowercase", () => {
    expect(readDesktopRelease(full)).toEqual({
      view: {
        release: {
          version: "1.4.2",
          downloadUrl: full.DESKTOP_RELEASE_URL,
          sha256: "a".repeat(64),
          releaseNotesUrl: full.DESKTOP_RELEASE_NOTES_URL,
          publishedAt: Date.parse("2026-12-01"),
        },
      },
      problems: [],
    });
  });

  it("never offers a download without a proper version and an https link", () => {
    for (const env of [
      {
        ...full,
        DESKTOP_RELEASE_URL: "http://downloads.example.com/setup.exe",
      },
      { ...full, DESKTOP_RELEASE_URL: "not a url" },
      { ...full, DESKTOP_RELEASE_URL: "" },
      { ...full, DESKTOP_RELEASE_VERSION: "latest" },
      { ...full, DESKTOP_RELEASE_VERSION: "" },
    ]) {
      const { view, problems } = readDesktopRelease(env);
      expect(view.release).toBeNull();
      expect(problems.length).toBeGreaterThan(0);
    }
  });

  it("drops a bad optional field, says why, and keeps the download", () => {
    const { view, problems } = readDesktopRelease({
      ...full,
      DESKTOP_RELEASE_SHA256: "abc",
      DESKTOP_RELEASE_NOTES_URL: "http://example.com/notes",
      DESKTOP_RELEASE_PUBLISHED_AT: "soon",
    });
    expect(view.release).toMatchObject({
      version: "1.4.2",
      sha256: null,
      releaseNotesUrl: null,
      publishedAt: null,
    });
    expect(problems).toHaveLength(3);
  });
});

describe("DesktopReleaseController (W3 #65)", () => {
  it("is public, so the sign-in page can offer the download", () => {
    expect(
      Reflect.getMetadata(IS_PUBLIC_KEY, DesktopReleaseController.prototype.current),
    ).toBe(true);
  });
});
