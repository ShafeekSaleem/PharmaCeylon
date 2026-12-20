import { PUSH_SNOOZE_ACTION_ID, PUSH_SNOOZE_CATEGORY_ID } from "@pharmaceylon/shared";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { AndroidImportance } from "expo-notifications";
import { Platform } from "react-native";
import { languageChoice } from "../i18n/language";
import { shellWords as words } from "../i18n/shell.words";
import { t } from "../i18n/words";
import { createPushDevice, PUSH_CHANNELS, type PushNative } from "./device";
import { createPendingOpen } from "./opening";

/**
 * The phone's push alerts (M2 #398 Phase 3 part 2), wired to the real phone. The logic lives in
 * `device.ts` and `opening.ts`, which are tested without one.
 */

function easProjectId(): string | null {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: unknown } } | undefined;
  const id = extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  return typeof id === "string" && id.length > 0 ? id : null;
}

const native: PushNative = {
  platform: Platform.OS,
  projectId: easProjectId(),
  // Phase 1: one Android channel per kind of alert, so each can sound different (or be turned
  // off) in the phone's own notification settings. The API picks the channel for each push.
  async createChannel() {
    for (const channel of PUSH_CHANNELS) {
      await Notifications.setNotificationChannelAsync(channel.id, {
        name: channel.name,
        description: channel.description,
        importance: AndroidImportance[channel.importance],
        ...(channel.importance === "LOW" ? { sound: null, enableVibrate: false } : {}),
      });
    }
  },
  async permission() {
    const { status, canAskAgain } = await Notifications.getPermissionsAsync();
    return { status, canAskAgain };
  },
  async askPermission() {
    return (await Notifications.requestPermissionsAsync()).status;
  },
  async expoToken(projectId) {
    return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  },
};

/** This phone's push token, registered after unlock and taken back at sign-out. */
export const pushDevice = createPushDevice(native);

/** A tapped push waiting for the tabs. */
export const pendingOpen = createPendingOpen();

function onTap(response: Notifications.NotificationResponse) {
  const key = response.notification.request.identifier;
  const isDefaultAction = response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER;
  pendingOpen.tapped({
    key,
    isDefaultAction,
    actionId: response.actionIdentifier,
    data: response.notification.request.content.data,
  });
  // A button press leaves the push in the shade on Android; it has been handled, so take it away.
  if (!isDefaultAction) void Notifications.dismissNotificationAsync(key).catch(() => {});
}

/**
 * Phone phase 2: the "Snooze 1 h" button the API names on a push for one alert that can be
 * snoozed (`categoryId`). It opens the app, which snoozes only after unlock (`opening.ts`).
 * Its words are the phone's, in the chosen language (Phase 4 item 1), so it is set again when
 * the language changes.
 */
async function setPushButtons() {
  await Notifications.setNotificationCategoryAsync(PUSH_SNOOZE_CATEGORY_ID, [
    {
      identifier: PUSH_SNOOZE_ACTION_ID,
      buttonTitle: t(words.pushSnoozeButton),
      options: { opensAppToForeground: true },
    },
  ]);
}

/**
 * Called once when the app starts. A push that arrives while the app is open still shows, and
 * the alerts are fetched again; a tap is kept until the app is unlocked.
 */
export function startPushListeners(onArrived: () => void): () => void {
  if (Platform.OS !== "android") return () => {};
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
  void setPushButtons().catch(() => {});
  const unsubscribeLanguage = languageChoice.subscribe(() => void setPushButtons().catch(() => {}));
  const launched = Notifications.getLastNotificationResponse();
  if (launched) onTap(launched);
  const tapped = Notifications.addNotificationResponseReceivedListener(onTap);
  const arrived = Notifications.addNotificationReceivedListener(() => onArrived());
  return () => {
    tapped.remove();
    arrived.remove();
    unsubscribeLanguage();
  };
}

export { pushNotificationId, type PushSetup } from "./device";
export { pushSnoozePlan, routeAfterSnooze, routeForAlert } from "./opening";
