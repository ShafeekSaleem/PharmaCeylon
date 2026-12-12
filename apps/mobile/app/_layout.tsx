import { QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { ActivityIndicator, AppState, StyleSheet, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { createQueryClient } from "../src/api";
import { authStore, useAuth } from "../src/auth";
import { createBackgroundLock } from "../src/auth/app-lock";
import { colors } from "../src/theme";

/**
 * The app's front door (M2 #398 Phase 1). Which screens exist depends on where the person stands:
 * signed out (or still turning the phone lock on) sees sign-in, a returning person sees the
 * unlock screen, and only an unlocked person reaches the tabs.
 */
export default function RootLayout() {
  const [queryClient] = useState(createQueryClient);
  const { status } = useAuth();

  useEffect(() => {
    void authStore.start();
    const lock = createBackgroundLock({ onLock: () => authStore.lock() });
    const subscription = AppState.addEventListener("change", lock.handleAppState);
    return () => subscription.remove();
  }, []);

  // Nothing fetched for one person may show to the next.
  useEffect(() => {
    if (status === "signedOut") queryClient.clear();
  }, [status, queryClient]);

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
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
        <StatusBar style="dark" />
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
  },
});
