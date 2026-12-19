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
 * Phone plan Phase 3 item 7: the camera reads a product's barcode in Stock and nothing else. The
 * microphone stays off, and no photo or video is kept.
 */
describe("Camera in app.json", () => {
  const blocked: string[] = appJson.expo.android.blockedPermissions ?? [];
  const camera = (appJson.expo.plugins as unknown[]).find(
    (plugin): plugin is [string, Record<string, unknown>] =>
      Array.isArray(plugin) && plugin[0] === "expo-camera",
  );

  it("asks for the camera only, with the reason shown to the person", () => {
    expect(Object.keys(packageJson.dependencies)).toContain("expo-camera");
    expect(camera?.[1].cameraPermission).toMatch(/barcode/);
    expect(camera?.[1].microphonePermission).toBe(false);
    expect(camera?.[1].recordAudioAndroid).toBe(false);
  });

  it("blocks the microphone on Android", () => {
    expect(blocked).toContain("android.permission.RECORD_AUDIO");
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
