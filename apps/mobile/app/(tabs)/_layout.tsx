import { Feather } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { Tabs } from "expo-router";
import { type ColorValue, StyleSheet, Text, View } from "react-native";
import { api, myPermissionsQuery } from "../../src/api";
import { unreadCountQuery } from "../../src/api/notifications";
import { visibleTabs } from "../../src/navigation/tabs";
import { ScopeProvider, useScope } from "../../src/scope";
import { colors, palette } from "../../src/theme";

export default function TabsLayout() {
  return (
    <ScopeProvider>
      <AppTabs />
    </ScopeProvider>
  );
}

type IconName = React.ComponentProps<typeof Feather>["name"];

function tabIcon(name: IconName) {
  return function TabIcon({ color, focused }: { color: ColorValue; focused: boolean }) {
    return (
      <View style={[styles.pill, focused && styles.pillActive]}>
        <Feather name={name} size={22} color={typeof color === "string" ? color : undefined} />
      </View>
    );
  };
}

/**
 * The bottom tabs from the approved mockups, shown by what the person may do in the branch scope
 * they picked (`GET /tenant/my-permissions`). The API still checks every request.
 */
function AppTabs() {
  const { branchId, ready, error, scopeKey } = useScope();
  const permissions = useQuery({ ...myPermissionsQuery(api, branchId), enabled: ready });
  const unread = useQuery({ ...unreadCountQuery(api, scopeKey), enabled: ready }).data ?? 0;
  const tabs = visibleTabs(permissions.data?.keys ?? []);

  if (error && !ready) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>
          {error instanceof Error && error.message
            ? error.message
            : "Couldn't load your branches. Check the connection and open the app again."}
        </Text>
      </View>
    );
  }

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: styles.bar,
        tabBarLabelStyle: styles.label,
        sceneStyle: { backgroundColor: colors.canvas },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Today", tabBarIcon: tabIcon("grid") }} />
      <Tabs.Screen
        name="daily-work"
        options={{ title: "Daily work", tabBarIcon: tabIcon("check-square") }}
      />
      <Tabs.Screen
        name="approvals"
        options={{
          title: "Approvals",
          tabBarIcon: tabIcon("shield"),
          href: tabs.includes("approvals") ? undefined : null,
        }}
      />
      <Tabs.Screen
        name="alerts"
        options={{
          title: "Alerts",
          tabBarIcon: tabIcon("bell"),
          tabBarBadge: unread > 0 ? (unread > 99 ? "99+" : unread) : undefined,
          tabBarBadgeStyle: styles.badge,
        }}
      />
      <Tabs.Screen name="decide" options={{ href: null, tabBarStyle: { display: "none" } }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  bar: {
    height: 80,
    paddingTop: 8,
    backgroundColor: colors.surface,
    borderTopColor: colors.line,
  },
  label: { fontSize: 12, fontWeight: "600", marginTop: 4 },
  pill: { width: 64, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  pillActive: { backgroundColor: palette.accentSoft },
  badge: { backgroundColor: colors.accent, color: colors.accentInk, fontSize: 11 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  errorText: { color: palette.danger, fontSize: 15, textAlign: "center", lineHeight: 22 },
});
