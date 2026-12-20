import type { ApiClient } from "../api/client";
import { shellWords as words } from "../i18n/shell.words";
import { t } from "../i18n/words";

/**
 * Push alerts on this phone (M2 #398 Phase 3 part 2).
 *
 * After the app is unlocked it asks Android for permission to show notifications (once; Android
 * remembers the answer), gets this install's Expo push token and gives it to the API
 * (`POST /notifications/devices`). At sign-out the token is taken back
 * (`DELETE /notifications/devices`) before the session ends. The API also stops pushing to a phone
 * whose session ended, so a sign-out that couldn't reach the server still stops alerts.
 *
 * What the phone shows comes from the API: a generic line with no amounts, products or names
 * (D5). The alert itself is read signed in, when it is opened.
 *
 * The native calls are passed in so this can be tested without a phone.
 */

/** The Android channel the API sends decisions to (`PUSH_CHANNEL_ID` on the API). */
export const PUSH_CHANNEL_ID = "alerts";

/**
 * Phase 1: the channels the API sends to (`PUSH_CHANNELS` in notification-push-rules.ts on the
 * API). `alerts` keeps its id, so a phone that had it keeps getting decisions at high importance;
 * Android keeps the importance a person set on a channel, so only the name changes for them.
 * Names and descriptions are read in the chosen language each time the channels are made.
 */
export const PUSH_CHANNELS: readonly {
  id: string;
  name: string;
  description: string;
  importance: "HIGH" | "DEFAULT" | "LOW";
}[] = [
  {
    id: PUSH_CHANNEL_ID,
    get name() {
      return t(words.channelDecisions);
    },
    get description() {
      return t(words.channelDecisionsAbout);
    },
    importance: "HIGH",
  },
  {
    id: "stock",
    get name() {
      return t(words.alertStock);
    },
    get description() {
      return t(words.channelStockAbout);
    },
    importance: "DEFAULT",
  },
  {
    id: "general",
    get name() {
      return t(words.channelOther);
    },
    get description() {
      return t(words.channelOtherAbout);
    },
    importance: "DEFAULT",
  },
  {
    id: "quiet",
    get name() {
      return t(words.quietHours);
    },
    get description() {
      return t(words.channelQuietAbout);
    },
    importance: "LOW",
  },
];

export type PermissionAnswer = "granted" | "denied" | "undetermined";

export type PushNative = {
  platform: string;
  /** From the build's EAS project. Without it Expo can't give a push token. */
  projectId: string | null;
  createChannel(): Promise<void>;
  permission(): Promise<{ status: PermissionAnswer; canAskAgain: boolean }>;
  askPermission(): Promise<PermissionAnswer>;
  expoToken(projectId: string): Promise<string>;
};

/** Why this phone gets no pushes, or that it does. */
export type PushSetup =
  | { state: "on"; token: string }
  | { state: "unsupported" }
  | { state: "notBuilt" }
  | { state: "blocked" }
  | { state: "failed"; error: unknown };

export function createPushDevice(native: PushNative) {
  let token: string | null = null;
  let last: PushSetup | null = null;

  async function grantedToken(ask: boolean): Promise<PushSetup> {
    if (native.platform !== "android") return { state: "unsupported" };
    if (!native.projectId) return { state: "notBuilt" };
    // Android 8 and later need the channel before anything shows; Android 13 asks only once
    // a channel exists.
    await native.createChannel();
    let { status, canAskAgain } = await native.permission();
    if (status !== "granted" && ask && canAskAgain) status = await native.askPermission();
    if (status !== "granted") return { state: "blocked" };
    return { state: "on", token: await native.expoToken(native.projectId) };
  }

  return {
    /** The token this phone last registered, while the app is open. */
    currentToken: () => token,

    /** How the last registration went, for the Alerts tab's push switch. */
    lastSetup: () => last,

    /** After unlock: ask for permission if never asked, then give the token to the API. */
    async register(client: ApiClient): Promise<PushSetup> {
      let setup: PushSetup;
      try {
        setup = await grantedToken(true);
        if (setup.state === "on") {
          await client.post("/notifications/devices", { token: setup.token, platform: "android" });
          token = setup.token;
        }
      } catch (error) {
        setup = { state: "failed", error };
      }
      last = setup;
      return setup;
    },

    /**
     * Before sign-out, while the access token still works. Never asks for permission and never
     * throws: signing out must always work.
     */
    async forget(client: ApiClient, accessToken: string): Promise<void> {
      try {
        let known = token;
        if (!known) {
          const setup = await grantedToken(false);
          known = setup.state === "on" ? setup.token : null;
        }
        if (!known) return;
        await client.request("/notifications/devices", {
          method: "DELETE",
          body: { token: known },
          branchId: null,
          headers: { Authorization: `Bearer ${accessToken}` },
        });
      } catch {
        // Offline or already ended. The API stops pushing once the session is gone.
      } finally {
        token = null;
        last = null;
      }
    },
  };
}

export type PushDevice = ReturnType<typeof createPushDevice>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The notification a push is about, from the push's data. Anything else is ignored. */
export function pushNotificationId(data: unknown): string | null {
  if (!data || typeof data !== "object") return null;
  const id = (data as { notificationId?: unknown }).notificationId;
  return typeof id === "string" && UUID.test(id) ? id : null;
}
