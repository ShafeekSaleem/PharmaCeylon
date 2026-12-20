import { QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Modal, useColorScheme, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { connectAppFocus, connection, createQueryClient } from "../src/api";
import { authStore, useAuth } from "../src/auth";
import { createBackgroundLock, lockView, nextOpened } from "../src/auth/app-lock";
import { securitySettings, useSecuritySettings } from "../src/auth/security-settings";
import { UnlockView } from "../src/auth/UnlockView";
import { startCrashReporting, withCrashReporting } from "../src/crash";
import { homeOpening, homeScreen } from "../src/home";
import { languageChoice, useLanguage } from "../src/i18n";
import { restoreCache, startPersisting } from "../src/offline/cache";
import { forgetOfflineKey, offlineCopyStorage } from "../src/offline/offline-cipher";
import { blockScreenshots } from "../src/privacy/screen-capture";
import { pendingOpen, startPushListeners } from "../src/push";
import { makeStyles, resolveTheme, ThemeContext, useTheme } from "../src/theme";
import { themeChoice, useThemeChoice } from "../src/theme-choice";
import { UpdateGate } from "../src/update/UpdateGate";

// Crash reporting (Phase 4) starts before anything else, so a crash at launch is reported too.
startCrashReporting();

/**
 * The app's front door (M2 #398 Phase 1). Which screens exist depends on where the person stands:
 * signed out (or still turning the phone lock on) sees sign-in, a returning person sees the
 * unlock screen, and only an unlocked person reaches the tabs. A lock after time away covers the
 * open tabs rather than closing them, so work in progress is kept (Phase 0, `lockView`).
 */
function RootLayout() {
  // Light or dark (Dec 14): the choice on the profile page, or the phone's own setting.
  const choice = useThemeChoice();
  const system = useColorScheme();
  const theme = resolveTheme(choice, system);
  useEffect(() => void themeChoice.load(), []);
  // Phase 4 item 1: English, Sinhala or Tamil, as picked on the profile page.
  useEffect(() => void languageChoice.load(), []);

  return (
    <ThemeContext value={theme}>
      <AppRoot />
    </ThemeContext>
  );
}

function AppRoot() {
  const styles = useStyles();
  const { colors, scheme } = useTheme();
  const [queryClient] = useState(createQueryClient);
  const { status } = useAuth();
  // Whether the tabs have been open since sign-in; a lock then covers them (Phase 0).
  const [opened, setOpened] = useState(false);
  const openedNow = nextOpened(status, opened);
  if (openedNow !== opened) setOpened(openedNow);
  const view = lockView(status, openedNow);
  // Phase 4 item 1: the screens are drawn again in a newly picked language. The words are read
  // as each screen draws, so the stack starts over (on Today) when the language changes.
  const language = useLanguage();

  // The minute refreshes pause in the background, and coming back reads again what is stale.
  useEffect(() => connectAppFocus(AppState), []);

  // Phase 1: "Hide in recent apps" covers the whole app, not only Work and decisions. The
  // per-screen blocks keep their own keys, so turning this off never lifts theirs.
  const { hideInRecents } = useSecuritySettings();
  useEffect(() => (hideInRecents ? blockScreenshots("whole-app") : undefined), [hideInRecents]);

  // Phase 0: know about a lost connection before a tap, not after a call fails.
  useEffect(() => connection.start(AppState), []);

  useEffect(() => {
    void authStore.start();
    void securitySettings.load();
    // The lock time is the one picked on the profile page (Phase 1), read each time.
    const lock = createBackgroundLock({
      onLock: () => authStore.lock(),
      lockAfterMs: securitySettings.lockAfterMs,
    });
    const subscription = AppState.addEventListener("change", lock.handleAppState);
    return () => subscription.remove();
  }, []);

  // Push alerts (Phase 3): one arriving while the app is open refreshes the alerts; a tap waits
  // in `pendingOpen` until the app is unlocked.
  useEffect(
    () =>
      startPushListeners(() => void queryClient.invalidateQueries({ queryKey: ["notifications"] })),
    [queryClient],
  );

  // The offline copy (Phase 2): read back only for a kept sign-in opening on the unlock screen,
  // kept up to date while signed in, and deleted on sign-out. Nothing fetched for one person may
  // show to the next.
  const persisting = useRef<ReturnType<typeof startPersisting> | null>(null);
  const restored = useRef(false);
  useEffect(() => {
    if (status === "signedOut") {
      persisting.current?.stop();
      persisting.current = null;
      restored.current = false;
      pendingOpen.clear();
      // Phase 4 item 4: the widget asks to sign in, and the long-press shortcuts go.
      homeOpening.clear();
      homeScreen.signedOut();
      queryClient.clear();
      void offlineCopyStorage.remove().catch(() => {});
      // Sign-out deleted the stored key; the next person's copy gets a new one (Phase 1).
      forgetOfflineKey();
      return;
    }
    if (status === "loading" || persisting.current) return;
    const start = () => {
      if (authStore.getState().status === "signedOut") return;
      persisting.current ??= startPersisting(queryClient, offlineCopyStorage);
    };
    if (status === "locked" && !restored.current) {
      restored.current = true;
      void restoreCache(queryClient, offlineCopyStorage).finally(start);
    } else {
      start();
    }
  }, [status, queryClient]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next !== "active") void persisting.current?.flush();
    });
    return () => {
      subscription.remove();
      persisting.current?.stop();
    };
  }, []);

  return (
    // Swipe on list rows (Dec 16, option 3) needs the gesture root around everything.
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          {/* The update policy (Phase 4): a version below the server's minimum asks to be updated. */}
          <UpdateGate>
            {status === "loading" ? (
              <View style={styles.splash}>
                <ActivityIndicator color={colors.accent} size="large" />
              </View>
            ) : (
              <Stack
                key={language}
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: colors.canvas },
                }}
              >
                <Stack.Protected guard={view.signIn}>
                  <Stack.Screen name="sign-in" />
                </Stack.Protected>
                <Stack.Protected guard={view.unlockRoute}>
                  <Stack.Screen name="unlock" />
                </Stack.Protected>
                <Stack.Protected guard={view.tabs}>
                  <Stack.Screen name="(tabs)" />
                </Stack.Protected>
              </Stack>
            )}
            {/* After time away the lock covers the open tabs (Phase 0). A Modal, so it also sits
                over an open sheet such as Reject, whose typed reason stays underneath. */}
            <Modal
              visible={view.overlay}
              animationType="none"
              statusBarTranslucent
              navigationBarTranslucent
              // Back doesn't uncover the app; only the phone's check does.
              onRequestClose={() => {}}
            >
              <View style={styles.lock}>
                <UnlockView key={language} />
              </View>
            </Modal>
          </UpdateGate>
          <StatusBar style={scheme === "dark" ? "light" : "dark"} />
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

export default withCrashReporting(RootLayout);

const useStyles = makeStyles(({ colors }) => ({
  root: { flex: 1 },
  lock: { flex: 1, backgroundColor: colors.surface },
  splash: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
  },
}));
