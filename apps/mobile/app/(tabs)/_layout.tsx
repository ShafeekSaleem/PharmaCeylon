import { Feather } from "@expo/vector-icons";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, Tabs } from "expo-router";
import { useEffect, useSyncExternalStore } from "react";
import { type ColorValue, Text, View } from "react-native";
import { api, myPermissionsQuery } from "../../src/api";
import { useAuth } from "../../src/auth";
import { dailyWorkQuery } from "../../src/api/dashboard";
import { decisionsWaiting, homeOpening, homeScreen, shortcutsFor } from "../../src/home";
import { t, takeReopenProfile } from "../../src/i18n";
import { appWords } from "../../src/i18n/app.words";
import { shellWords } from "../../src/i18n/shell.words";
import {
  changeAlert,
  notificationKeys,
  notificationQuery,
  unreadCountQuery,
} from "../../src/api/notifications";
import {
  pendingOpen,
  pushDevice,
  pushSnoozePlan,
  routeAfterSnooze,
  routeForAlert,
} from "../../src/push";
import { visibleTabs } from "../../src/navigation/tabs";
import { workBadgeCount } from "../../src/work/presentation";
import { ScopeProvider, useScope } from "../../src/scope";
import { makeStyles, useTheme } from "../../src/theme";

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
    const styles = useStyles();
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
  const styles = useStyles();
  const { colors } = useTheme();
  const { branchId, ready, error, scopeKey, workSource, label } = useScope();
  const permissions = useQuery({ ...myPermissionsQuery(api, branchId), enabled: ready });
  const unread = useQuery({ ...unreadCountQuery(api, scopeKey), enabled: ready }).data ?? 0;
  // Work's number: decisions waiting on this person and their own late tasks (17 Dec 2026).
  const work = useQuery({
    ...dailyWorkQuery(api, workSource ?? { kind: "branch", branchId: "" }, "all"),
    enabled: ready && workSource !== null,
  });
  const workBadge = work.data ? workBadgeCount(work.data.items) : 0;
  const tabs = visibleTabs(permissions.data?.keys ?? []);
  // The tabs stay open under the lock after time away (Phase 0); a tapped push waits for unlock.
  const unlocked = useAuth().status === "unlocked";
  usePushAlerts(ready, unlocked);
  useHomeOpening(ready, unlocked, tabs);
  // Phase 4 item 1: after a language is picked the screens start again; go back to the profile.
  useEffect(() => {
    if (!takeReopenProfile()) return;
    const timer = setTimeout(() => router.navigate("/profile"), 0);
    return () => clearTimeout(timer);
  }, []);

  // Phase 4 item 4: the home screen widget shows how many decisions wait (a count only, D5) as
  // last read here, and the long-press shortcuts follow the tabs this person can open.
  const decisions = work.data ? decisionsWaiting(work.data.items) : null;
  const tabsKey = tabs.join(",");
  useEffect(() => {
    if (!ready || permissions.data === undefined) return;
    homeScreen.shortcuts(shortcutsFor(tabsKey.split(",")));
  }, [ready, permissions.data, tabsKey]);
  useEffect(() => {
    if (decisions === null) return;
    homeScreen.widget({ signedIn: true, decisions, scope: label, updatedAt: work.dataUpdatedAt });
  }, [decisions, label, work.dataUpdatedAt]);

  if (error && !ready) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>
          {error instanceof Error && error.message
            ? error.message
            : t(shellWords.branchesFailed)}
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
      <Tabs.Screen
        name="index"
        options={{ title: t(appWords.tabToday), tabBarIcon: tabIcon("grid"), tabBarButtonTestID: "tab-today" }}
      />
      <Tabs.Screen
        name="daily-work"
        options={{
          title: t(appWords.tabWork),
          tabBarButtonTestID: "tab-work",
          tabBarIcon: tabIcon("check-square"),
          tabBarBadge: workBadge > 0 ? (workBadge > 99 ? "99+" : workBadge) : undefined,
          tabBarBadgeStyle: styles.badge,
        }}
      />
      <Tabs.Screen
        name="stock"
        options={{
          title: t(appWords.tabStock),
          tabBarButtonTestID: "tab-stock",
          tabBarIcon: tabIcon("package"),
          href: tabs.includes("stock") ? undefined : null,
        }}
      />
      <Tabs.Screen
        name="alerts"
        options={{
          title: t(appWords.tabAlerts),
          tabBarButtonTestID: "tab-alerts",
          tabBarIcon: tabIcon("bell"),
          tabBarBadge: unread > 0 ? (unread > 99 ? "99+" : unread) : undefined,
          tabBarBadgeStyle: styles.badge,
        }}
      />
      <Tabs.Screen name="decide" options={{ href: null, tabBarStyle: { display: "none" } }} />
      <Tabs.Screen name="profile" options={{ href: null, tabBarStyle: { display: "none" } }} />
      <Tabs.Screen name="new-work" options={{ href: null, tabBarStyle: { display: "none" } }} />
      <Tabs.Screen name="expiry-plan" options={{ href: null, tabBarStyle: { display: "none" } }} />
      {/* Phone plan Phase 3, owner screens (one slot each, opened from "For owners" on Today) */}
      <Tabs.Screen name="digest" options={{ href: null, tabBarStyle: { display: "none" } }} />

      <Tabs.Screen name="payments" options={{ href: null, tabBarStyle: { display: "none" } }} />

      <Tabs.Screen name="cash" options={{ href: null, tabBarStyle: { display: "none" } }} />

      <Tabs.Screen name="team" options={{ href: null, tabBarStyle: { display: "none" } }} />

      <Tabs.Screen
        name="sales-lookup"
        options={{ href: null, tabBarStyle: { display: "none" } }}
      />

      <Tabs.Screen name="loyalty" options={{ href: null, tabBarStyle: { display: "none" } }} />

      <Tabs.Screen name="targets" options={{ href: null, tabBarStyle: { display: "none" } }} />

      <Tabs.Screen name="weekly" options={{ href: null, tabBarStyle: { display: "none" } }} />

      <Tabs.Screen
        name="expiry-risk"
        options={{ href: null, tabBarStyle: { display: "none" } }}
      />

      <Tabs.Screen name="cover" options={{ href: null, tabBarStyle: { display: "none" } }} />

    </Tabs>
  );
}

/**
 * Push alerts (M2 #398 Phase 3 part 2). Once the app is unlocked and the branches are known, this
 * phone gives its push token to the API (Android asks for permission the first time). A push that
 * was tapped is opened here: a decision opens the decision screen, anything else opens the Alerts
 * tab on that alert. If the alert can't be read, the Alerts tab opens. "Snooze 1 h" on a push
 * (phone phase 2) snoozes it here, after unlock, and opens Alerts with a short line.
 */
function usePushAlerts(ready: boolean, unlocked: boolean) {
  const queryClient = useQueryClient();
  const tapped = useSyncExternalStore(pendingOpen.subscribe, pendingOpen.peek, pendingOpen.peek);

  useEffect(() => {
    if (ready) void pushDevice.register(api);
  }, [ready]);

  useEffect(() => {
    if (!ready || !unlocked || !tapped) return;
    const push = pendingOpen.take();
    if (!push) return;
    const { id } = push;
    // Phone phase 2: "Snooze 1 h" on the push. Only now, unlocked and signed in, is the alert
    // read fresh and snoozed by the Alerts tab's rules; then Alerts says it was done.
    async function snooze() {
      const item = await queryClient.fetchQuery({ ...notificationQuery(api, id), staleTime: 0 });
      const plan = pushSnoozePlan(item);
      if (plan === "open") return router.navigate(routeForAlert(item));
      if (plan === "snooze") {
        try {
          await changeAlert(api, id, "snooze");
        } catch {
          return router.navigate(routeAfterSnooze(id, false));
        }
        void queryClient.invalidateQueries({ queryKey: notificationKeys.all() });
      }
      router.navigate(routeAfterSnooze(id, true));
    }
    const opened = push.snooze
      ? snooze()
      : queryClient
          .fetchQuery(notificationQuery(api, id))
          .then((item) => router.navigate(routeForAlert(item)));
    opened.catch(() => router.navigate("/alerts"));
  }, [ready, unlocked, tapped, queryClient]);
}

/**
 * Phase 4 item 4: a home screen shortcut, or a tap on the widget, opens its tab once the app is
 * unlocked and the branches are known: Approvals opens Work, Stock search opens Stock with the
 * search box ready (or Today for someone without the Stock tab).
 */
function useHomeOpening(ready: boolean, unlocked: boolean, tabs: readonly string[]) {
  const target = useSyncExternalStore(homeOpening.subscribe, homeOpening.peek, homeOpening.peek);
  const canStock = tabs.includes("stock");
  useEffect(() => {
    if (!ready || !unlocked || !target) return;
    const taken = homeOpening.take();
    if (taken === "work") router.navigate("/daily-work");
    else if (taken === "stock-search") {
      if (canStock) router.navigate({ pathname: "/stock", params: { focus: "search" } });
      else router.navigate("/");
    }
  }, [ready, unlocked, target, canStock]);
}

const useStyles = makeStyles(({ colors, palette }) => ({
  bar: {
    height: 80,
    paddingTop: 8,
    backgroundColor: colors.surface,
    borderTopColor: colors.line,
  },
  label: { fontSize: 12, fontWeight: "600", marginTop: 4 },
  // Five tabs fit a 360-wide phone with a 56-wide pill (Dec 15: Stock joined the bar).
  pill: { width: 56, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  pillActive: { backgroundColor: palette.accentSoft },
  badge: { backgroundColor: colors.accent, color: colors.accentInk, fontSize: 11 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  errorText: { color: palette.danger, fontSize: 15, textAlign: "center", lineHeight: 22 },
}));
