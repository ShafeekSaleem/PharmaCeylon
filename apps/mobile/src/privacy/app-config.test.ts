import appJson from "../../app.json";
import packageJson from "../../package.json";

/**
 * The Dec 14 preview build closed as soon as it opened on Android 14 and later: app.json blocked
 * DETECT_SCREEN_CAPTURE, and expo-screen-capture registers a screen capture callback at launch,
 * which Android refuses without that permission.
 */
describe("Android permissions in app.json", () => {
  const blocked: string[] = appJson.expo.android.blockedPermissions ?? [];

  it("keeps the permission expo-screen-capture needs to open on Android 14 and later", () => {
    expect(Object.keys(packageJson.dependencies)).toContain("expo-screen-capture");
    expect(blocked).not.toContain("android.permission.DETECT_SCREEN_CAPTURE");
  });

  it("keeps the permission expo-haptics needs to buzz (Dec 16 swipe and buzz)", () => {
    expect(Object.keys(packageJson.dependencies)).toContain("expo-haptics");
    expect(blocked).not.toContain("android.permission.VIBRATE");
  });

  it("still leaves out the photo-reading permissions the app doesn't use", () => {
    expect(blocked).toEqual(
      expect.arrayContaining([
        "android.permission.READ_EXTERNAL_STORAGE",
        "android.permission.READ_MEDIA_IMAGES",
      ]),
    );
  });
});

/**
 * Dec 14 review: Android's own backup would copy the app's files, the offline copy of the
 * pharmacy's figures included, into the phone's Google backup. A new phone signs in fresh anyway.
 */
describe("Android backup in app.json", () => {
  it("keeps the app's files out of the phone's Google backup", () => {
    expect((appJson.expo.android as { allowBackup?: boolean }).allowBackup).toBe(false);
  });
});
