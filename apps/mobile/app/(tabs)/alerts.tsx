import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useIsFocused } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  alertActions,
  alertBody,
  ALERT_CHIPS,
  chipCount,
  decisionTargetOf,
  emptyText,
} from "../../src/alerts/presentation";
import { api, isNetworkError } from "../../src/api";
import { webUrl } from "../../src/api/config";
import { LIVE_REFRESH_MS } from "../../src/api/dashboard";
import {
  type AlertAction,
  type AlertsView,
  changeAlert,
  markAllAlertsRead,
  type NotificationItem,
  notificationKeys,
  notificationsQuery,
} from "../../src/api/notifications";
import { useScope } from "../../src/scope";
import { colors, palette } from "../../src/theme";
import { FilterChip, Footnote, LoadProblem, OfflineBanner } from "../../src/ui/bits";
import { shortWhen } from "../../src/ui/format";
import { ScreenHeader } from "../../src/ui/ScreenHeader";

/**
 * Alerts (M2 #398 Phase 2): the web's notification inbox for the scope picked at the top. Tap an
 * alert to open it on the web, snooze it for an hour or archive it. Approve and reject on an alert
 * come with Approvals (Phase 3).
 */
export default function AlertsScreen() {
  const { ready, scopeKey } = useScope();
  const queryClient = useQueryClient();
  const [view, setView] = useState<AlertsView>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const refetchInterval = useIsFocused() ? LIVE_REFRESH_MS : false;
  const list = useQuery({
    ...notificationsQuery(api, scopeKey, view),
    enabled: ready,
    refetchInterval,
  });
  const counts = useQuery({ ...notificationsQuery(api, scopeKey, "all"), enabled: ready });
  const summary = list.data ?? counts.data;
  const offline = isNetworkError(list.error) && list.data !== undefined;

  const changed = () => void queryClient.invalidateQueries({ queryKey: notificationKeys.all() });
  const failed = (error: unknown) =>
    setProblem(error instanceof Error && error.message ? error.message : "That didn't work.");

  const change = useMutation({
    mutationFn: ({ id, action }: { id: string; action: AlertAction }) =>
      changeAlert(api, id, action),
    onSuccess: (_, { action }) => {
      if (action !== "read") setOpenId(null);
      changed();
    },
    onError: failed,
  });
  const readAll = useMutation({
    mutationFn: () => markAllAlertsRead(api),
    onSuccess: changed,
    onError: failed,
  });

  function toggle(item: NotificationItem) {
    setProblem(null);
    if (openId === item.id) {
      setOpenId(null);
      return;
    }
    setOpenId(item.id);
    if (!item.readAt && !item.archivedAt) change.mutate({ id: item.id, action: "read" });
  }

  async function refresh() {
    setRefreshing(true);
    await Promise.allSettled([list.refetch(), counts.refetch()]);
    setRefreshing(false);
  }

  const header = (
    <View style={styles.headerBlock}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
      >
        {ALERT_CHIPS.map((chip) => (
          <FilterChip
            key={chip.view}
            label={chip.label}
            count={chipCount(chip.view, summary)}
            selected={view === chip.view}
            onPress={() => {
              setView(chip.view);
              setOpenId(null);
            }}
          />
        ))}
      </ScrollView>
      {offline ? <OfflineBanner at={list.dataUpdatedAt} /> : null}
      {problem ? <Text style={styles.problem}>{problem}</Text> : null}
    </View>
  );

  return (
    <View style={styles.root}>
      <ScreenHeader
        title="Alerts"
        status={
          summary && summary.unread > 0 ? (
            <Pressable
              accessibilityRole="button"
              disabled={readAll.isPending}
              onPress={() => {
                setProblem(null);
                readAll.mutate();
              }}
              style={styles.readAll}
            >
              <Text style={styles.link}>Mark all read</Text>
            </Pressable>
          ) : null
        }
      />
      {!ready || (list.isPending && !list.error) ? (
        <>
          <View style={styles.pad}>{header}</View>
          <ActivityIndicator color={colors.accent} style={styles.loading} />
        </>
      ) : !list.data ? (
        <>
          <View style={styles.pad}>{header}</View>
          <LoadProblem
            message={
              list.error instanceof Error && list.error.message
                ? list.error.message
                : "Couldn't load your alerts."
            }
            onRetry={() => void refresh()}
          />
        </>
      ) : (
        <FlatList
          data={list.data.items}
          keyExtractor={(item) => item.id}
          ListHeaderComponent={header}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void refresh()}
              colors={[colors.accent]}
            />
          }
          renderItem={({ item }) => (
            <AlertRow
              item={item}
              open={openId === item.id}
              busy={change.isPending && change.variables?.id === item.id}
              onToggle={() => toggle(item)}
              onAction={(action) => {
                setProblem(null);
                change.mutate({ id: item.id, action });
              }}
            />
          )}
          ListEmptyComponent={<Text style={styles.empty}>{emptyText(view)}</Text>}
          ListFooterComponent={
            <Footnote text="Tap an alert to open, snooze or archive it. Push alerts on your lock screen leave out amounts and names." />
          }
        />
      )}
    </View>
  );
}

function AlertRow({
  item,
  open,
  busy,
  onToggle,
  onAction,
}: {
  item: NotificationItem;
  open: boolean;
  busy: boolean;
  onToggle: () => void;
  onAction: (action: AlertAction) => void;
}) {
  const unread = !item.readAt && !item.archivedAt;
  const body = alertBody(item);
  const actions = alertActions(item);
  const url = webUrl(item.actionHref);
  const decision = item.archivedAt ? null : decisionTargetOf(item);

  return (
    <View style={[styles.row, unread ? styles.rowUnread : styles.rowRead]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${unread ? "Unread. " : ""}${item.title}`}
        onPress={onToggle}
        style={styles.rowTop}
      >
        <View style={[styles.dot, !unread && styles.dotHidden]} />
        <View style={styles.rowText}>
          <Text style={[styles.rowTitle, unread && styles.rowTitleUnread]}>{item.title}</Text>
          {body ? (
            <Text style={styles.rowBody} numberOfLines={open ? undefined : 2}>
              {body}
            </Text>
          ) : null}
        </View>
        <Text style={styles.when}>{shortWhen(item.createdAt)}</Text>
      </Pressable>
      {open ? (
        <View style={styles.rowActions}>
          {busy ? <ActivityIndicator color={colors.accent} /> : null}
          {decision ? (
            <Pressable
              accessibilityRole="button"
              style={[styles.action, styles.actionFilled]}
              onPress={() =>
                router.push({
                  pathname: "/decide",
                  params: {
                    kind: decision.kind,
                    id: decision.entityId,
                    branch: decision.branchId,
                  },
                })
              }
            >
              <Text style={styles.actionFilledText}>Review and decide</Text>
            </Pressable>
          ) : url ? (
            <Pressable
              accessibilityRole="link"
              style={[styles.action, styles.actionFilled]}
              onPress={() => void Linking.openURL(url)}
            >
              <Text style={styles.actionFilledText}>{item.actionLabel || "Open"}</Text>
            </Pressable>
          ) : null}
          {actions.snooze ? (
            <ActionButton label="Snooze 1 h" disabled={busy} onPress={() => onAction("snooze")} />
          ) : null}
          {actions.archive ? (
            <ActionButton label="Archive" disabled={busy} onPress={() => onAction("archive")} />
          ) : null}
          {actions.restore ? (
            <ActionButton label="Restore" disabled={busy} onPress={() => onAction("restore")} />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function ActionButton({
  label,
  disabled,
  onPress,
}: {
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[styles.action, disabled && styles.dim]}
    >
      <Text style={styles.actionText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  pad: { padding: 16 },
  headerBlock: { gap: 12, paddingBottom: 12 },
  chips: { gap: 8, paddingVertical: 2 },
  loading: { marginTop: 48 },
  list: { padding: 16 },
  readAll: { minHeight: 40, justifyContent: "center" },
  link: { fontSize: 14, fontWeight: "600", color: colors.accent },
  problem: { fontSize: 14, color: palette.danger, lineHeight: 20 },
  row: { borderBottomWidth: 1, borderBottomColor: colors.line },
  rowUnread: { backgroundColor: colors.surface },
  rowRead: { backgroundColor: colors.canvas },
  rowTop: { flexDirection: "row", alignItems: "flex-start", gap: 10, padding: 14 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent, marginTop: 7 },
  dotHidden: { backgroundColor: "transparent" },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 15, color: colors.text, lineHeight: 21 },
  rowTitleUnread: { fontWeight: "500" },
  rowBody: { fontSize: 14, color: colors.textMuted, lineHeight: 20 },
  when: { fontSize: 13, color: colors.textMuted, marginTop: 2 },
  rowActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 32,
    paddingBottom: 14,
  },
  action: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: palette.field,
    justifyContent: "center",
    backgroundColor: colors.surface,
  },
  actionFilled: { backgroundColor: colors.accent, borderColor: colors.accent },
  actionFilledText: { fontSize: 14, fontWeight: "600", color: colors.accentInk },
  actionText: { fontSize: 14, fontWeight: "600", color: colors.text },
  dim: { opacity: 0.6 },
  empty: { fontSize: 15, color: colors.textMuted, textAlign: "center", paddingVertical: 32 },
});
