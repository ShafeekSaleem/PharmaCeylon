import { ConfigService } from "@nestjs/config";
import { IS_PUBLIC_KEY } from "../security/decorators/public.decorator";
import { MobileReleaseController } from "./mobile-release.controller";
import { publicWebUrl, readMobileAppStatus } from "./mobile-release";

describe("readMobileAppStatus (M2 #398 Phase 4)", () => {
  it("requires no update until MOBILE_MIN_VERSION is set", () => {
    expect(readMobileAppStatus({})).toEqual({
      view: { minimumVersion: null, webUrl: null },
      problems: [],
    });
    expect(
      readMobileAppStatus({ MOBILE_MIN_VERSION: "  " }).view.minimumVersion,
    ).toBeNull();
  });

  it("reads a plain version", () => {
    expect(readMobileAppStatus({ MOBILE_MIN_VERSION: " 1.2.0 " })).toEqual({
      view: { minimumVersion: "1.2.0", webUrl: null },
      problems: [],
    });
  });

  it("never locks phones out on a value it can't read, and says why", () => {
    for (const value of ["latest", "1.2", "1.2.0-beta"]) {
      const { view, problems } = readMobileAppStatus({
        MOBILE_MIN_VERSION: value,
      });
      expect(view.minimumVersion).toBeNull();
      expect(problems).toHaveLength(1);
    }
  });
});

describe("publicWebUrl (the phone's web links)", () => {
  it("gives the web back office's https origin", () => {
    expect(publicWebUrl("https://app.pharmaceylon.lk/")).toBe(
      "https://app.pharmaceylon.lk",
    );
    expect(publicWebUrl(" https://pharma.example.com/login ")).toBe(
      "https://pharma.example.com",
    );
    expect(
      readMobileAppStatus({ PUBLIC_WEB_URL: "https://app.pharmaceylon.lk" })
        .view.webUrl,
    ).toBe("https://app.pharmaceylon.lk");
  });

  it("gives nothing the phone shouldn't open", () => {
    for (const value of [
      undefined,
      "",
      "not a url",
      "http://app.pharmaceylon.lk",
      "https://localhost:3000",
      "https://127.0.0.1",
      "https://user:secret@app.pharmaceylon.lk",
      "javascript:alert(1)",
    ]) {
      expect(publicWebUrl(value)).toBeNull();
    }
  });
});

describe("MobileReleaseController", () => {
  it("is public, so the phone can check before anyone signs in", () => {
    expect(
      Reflect.getMetadata(
        IS_PUBLIC_KEY,
        MobileReleaseController.prototype.current,
      ),
    ).toBe(true);
  });

  it("answers from the server's configuration", () => {
    const config = {
      get: (key: string) =>
        ({
          MOBILE_MIN_VERSION: "1.1.0",
          PUBLIC_WEB_URL: "https://app.pharmaceylon.lk",
        })[key],
    };
    const controller = new MobileReleaseController(
      config as unknown as ConfigService,
    );
    expect(controller.current()).toEqual({
      minimumVersion: "1.1.0",
      webUrl: "https://app.pharmaceylon.lk",
    });
  });
});
