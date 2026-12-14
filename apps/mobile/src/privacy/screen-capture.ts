import { useFocusEffect } from "expo-router";
import { allowScreenCaptureAsync, preventScreenCaptureAsync } from "expo-screen-capture";
import { useCallback } from "react";

/**
 * Screenshot blocking on approval screens (M2 #398 Phase 4). While a blocked screen is in
 * front, Android marks the window secure: screenshots and screen recordings come out blank and
 * the app switcher shows no preview. Each screen uses its own key, so leaving one screen never
 * lifts the block another still holds.
 *
 * The library also asks for photo-reading permissions (for its screenshot listener, which this
 * app doesn't use); app.json's `android.blockedPermissions` keeps them out of the build. It must
 * keep DETECT_SCREEN_CAPTURE: on Android 14 and later the library registers a screen capture
 * callback as the app opens, and without that permission Android closes the app at launch.
 */
export function blockScreenshots(key: string): () => void {
  preventScreenCaptureAsync(key).catch(() => {
    // A phone that can't block screenshots still shows the screen; nothing else to do.
  });
  return () => {
    allowScreenCaptureAsync(key).catch(() => {
      // Nothing to undo if the block never took hold.
    });
  };
}

/**
 * Blocks screenshots only while this screen is focused. Tab screens stay mounted after you move
 * to another tab, so a plain mount-time block would also cover Today and Daily work.
 */
export function useBlockScreenshots(key: string): void {
  useFocusEffect(useCallback(() => blockScreenshots(key), [key]));
}
