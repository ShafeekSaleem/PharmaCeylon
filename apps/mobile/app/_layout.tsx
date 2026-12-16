import { QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, useColorScheme, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { connectAppFocus, createQueryClient } from "../src/api";
import { authStore, useAuth } from "../src/auth";
import { createBackgroundLock } from "../src/auth/app-lock";
import { startCrashReporting, withCrashReporting } from "../src/crash";
import { restoreCache, startPersisting } from "../src/offline/cache";
import { fileCacheStorage } from "../src/offline/file-storage";
import { pendingOpen, startPushListeners } from "../src/push";
import { makeStyles, resolveTheme, ThemeContext, useTheme } from "../src/theme";
import { themeChoice, useThemeChoice } from "../src/theme-choice";
import { UpdateGate } from "../src/update/UpdateGate";

// Crash reporting (Phase 4) starts before anything else, so a crash at launch is reported too.
startCrashReporting();

/**
 * The app's front door (M2 #398 Phase 1). Which screens exist depends on where the person stands:
 * signed out (or still turning the phone lock on) sees sign-in, a returning person sees the
 * unlock screen, and only an unlocked person reaches the tabs.
 */
function RootLayout() {
  // Light or dark (Dec 14): the choice on the profile page, or the phone's own setting.
  const choice = useThemeChoice();
  const system = useColorScheme();
  const theme = resolveTheme(choice, system);
  useEffect(() => void themeChoice.load(), []);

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

  // The minute refreshes pause in the background, and coming back reads again what is stale.
  useEffect(() => connectAppFocus(AppState), []);

  useEffect(() => {
    void authStore.start();
    const lock = createBackgroundLock({ onLock: () => authStore.lock() });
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
      queryClient.clear();
      void fileCacheStorage.remove().catch(() => {});
      return;
    }
    if (status === "loading" || persisting.current) return;
    const start = () => {
      if (authStore.getState().status === "signedOut") return;
      persisting.current ??= startPersisting(queryClient, fileCacheStorage);
    };
    if (status === "locked" && !restored.current) {
      restored.current = true;
      void restoreCache(queryClient, fileCacheStorage).finally(start);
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
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: colors.canvas },
                }}
              >
                <Stack.Protected guard={status === "signedOut" || status === "needsLockSetup"}>
                  <Stack.Screen name="sign-in" />
                </Stack.Protected>
                <Stack.Protected guard={status === "locked"}>
                  <Stack.Screen name="unlock" />
                </Stack.Protected>
                <Stack.Protected guard={status === "unlocked"}>
                  <Stack.Screen name="(tabs)" />
                </Stack.Protected>
              </Stack>
            )}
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
  splash: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
  },
}));
