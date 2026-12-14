import { ConfigService } from "@nestjs/config";
import { IS_PUBLIC_KEY } from "../security/decorators/public.decorator";
import { MobileReleaseController } from "./mobile-release.controller";
import { readMobileAppStatus } from "./mobile-release";

describe("readMobileAppStatus (M2 #398 Phase 4)", () => {
  it("requires no update until MOBILE_MIN_VERSION is set", () => {
    expect(readMobileAppStatus({})).toEqual({
      view: { minimumVersion: null },
      problems: [],
    });
    expect(
      readMobileAppStatus({ MOBILE_MIN_VERSION: "  " }).view.minimumVersion,
    ).toBeNull();
  });

  it("reads a plain version", () => {
    expect(readMobileAppStatus({ MOBILE_MIN_VERSION: " 1.2.0 " })).toEqual({
      view: { minimumVersion: "1.2.0" },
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
        key === "MOBILE_MIN_VERSION" ? "1.1.0" : undefined,
    };
    const controller = new MobileReleaseController(
      config as unknown as ConfigService,
    );
    expect(controller.current()).toEqual({ minimumVersion: "1.1.0" });
  });
});
