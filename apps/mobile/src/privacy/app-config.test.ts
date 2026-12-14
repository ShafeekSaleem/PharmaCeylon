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

  it("still leaves out the photo-reading permissions the app doesn't use", () => {
    expect(blocked).toEqual(
      expect.arrayContaining([
        "android.permission.READ_EXTERNAL_STORAGE",
        "android.permission.READ_MEDIA_IMAGES",
      ]),
    );
  });
});
