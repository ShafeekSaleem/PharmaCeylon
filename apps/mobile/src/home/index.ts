import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";
import { createHomeOpening } from "./opening";
import { createHomeScreen, type HomeScreenNative } from "./widget";

export { homeTargetOf, type HomeTarget } from "./opening";
export { decisionsWaiting, shortcutsFor } from "./widget";

/** Shortcuts and the widget wait here for unlock, like a tapped push. */
export const homeOpening = createHomeOpening();

/** The Android home screen module (`modules/home-screen`); null elsewhere and in Expo Go. */
export const homeScreen = createHomeScreen(
  Platform.OS === "android" ? requireOptionalNativeModule<HomeScreenNative>("PharmaCeylonHome") : null,
);
