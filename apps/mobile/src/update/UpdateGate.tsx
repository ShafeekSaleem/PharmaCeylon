import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import Constants from "expo-constants";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { Linking, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { createApiClient } from "../api/client";
import { resolveApiBaseUrl, setServerWebUrl } from "../api/config";
import { makeStyles, useTheme } from "../theme";
import { Button } from "../ui/Button";
import { Logo } from "../ui/Logo";
import {
  MOBILE_PLAY_STORE_URL,
  PLAY_STORE_APP_URL,
  appStatusQuery,
  updateRequired,
} from "./policy";

const statusClient = createApiClient({ baseUrl: resolveApiBaseUrl() });

/** Opens PharmaCeylon in the Play Store app, or its web page when that app can't open. */
export async function openPlayStore() {
  try {
    await Linking.openURL(PLAY_STORE_APP_URL);
  } catch {
    await Linking.openURL(MOBILE_PLAY_STORE_URL).catch(() => {});
  }
}

/** Shows the app, or "Update PharmaCeylon" when this version is below the server's minimum. */
export function UpdateGate({ children }: { children: ReactNode }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { data } = useQuery(appStatusQuery(statusClient));
  // The web back office's address, for "Open on the web" links when the build names none.
  useEffect(() => {
    if (data) setServerWebUrl(data.webUrl);
  }, [data]);
  const [currentVersion] = useState(() => Constants.expoConfig?.version ?? null);
  if (!updateRequired(data, currentVersion)) return <>{children}</>;

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.top}>
        <Logo size={64} showName={false} />
        <Text style={styles.title} accessibilityRole="header">
          Update PharmaCeylon
        </Text>
        <Text style={styles.body}>
          This version of the app no longer works with PharmaCeylon. Update it from the Play Store
          to carry on. Your pharmacy&apos;s records are not affected.
        </Text>
      </View>
      <View style={styles.middle}>
        <MaterialCommunityIcons name="cellphone-arrow-down" size={56} color={colors.accent} />
        <Text style={styles.version}>
          You have version {currentVersion}. Version {data?.minimumVersion} or newer is needed.
        </Text>
      </View>
      <View style={styles.actions}>
        <Button label="Open the Play Store" onPress={() => void openPlayStore()} />
      </View>
    </SafeAreaView>
  );
}

const useStyles = makeStyles(({ colors, palette }) => ({
  safe: { flex: 1, backgroundColor: colors.surface, paddingHorizontal: 24 },
  top: { alignItems: "center", marginTop: 56, gap: 12 },
  title: { fontSize: 24, fontWeight: "700", color: colors.text, marginTop: 16 },
  body: {
    fontSize: 16,
    color: colors.textMuted,
    textAlign: "center",
    lineHeight: 22,
  },
  middle: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  version: {
    fontSize: 14,
    color: colors.text,
    textAlign: "center",
    backgroundColor: palette.accentSoft,
    borderRadius: 12,
    padding: 12,
  },
  actions: { paddingBottom: 32 },
}));
