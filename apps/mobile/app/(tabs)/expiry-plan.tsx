import { Feather } from "@expo/vector-icons";
import { type ExpiryPlanBatch, formatDayMonth, sellingPaceText } from "@pharmaceylon/shared";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, myPermissionsQuery } from "../../src/api";
import { expiryPlanQuery } from "../../src/api/work-create";
import { localDateWords, t } from "../../src/i18n";
import { useScope } from "../../src/scope";
import { stockWords as words } from "../../src/stock/stock.words";
import { makeStyles, useTheme } from "../../src/theme";
import { Button } from "../../src/ui/Button";
import { LoadProblem, useCardStyle, WebLink } from "../../src/ui/bits";
import { formatMoney } from "../../src/ui/format";
import { expiringText, sendExpiringRoute } from "../../src/work/expiry-plan";

function param(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace("/daily-work");
}

/**
 * Phone Work phase 3b, "Review" on "Plan N batches expiring by…": the batches at this branch that
 * expire in 31 to 90 days and may not sell in time at its pace. Each offers sending the extra to
 * a branch that sells more of it, or returning it to the supplier on the web. Batches that expire
 * sooner are on the expiry review task; the counter already sells the earliest batch first.
 */
export default function ExpiryPlanScreen() {
  const styles = useStyles();
  const { colors } = useTheme();
  const params = useLocalSearchParams<{ branch: string }>();
  const { branches } = useScope();
  const branch = branches.find((entry) => entry.id === param(params.branch)) ?? null;
  const plan = useQuery({ ...expiryPlanQuery(api, branch?.id ?? ""), enabled: branch !== null });
  const permissions = useQuery({
    ...myPermissionsQuery(api, branch?.id ?? ""),
    enabled: branch !== null,
  });
  const maySend = permissions.data?.keys.includes("transfers.manage") ?? false;

  return (
    <Frame title={t(words.expiryPlan)} reference={branch?.name ?? null}>
      {!branch ? (
        <LoadProblem message={t(words.linkIncomplete)} onRetry={goBack} />
      ) : plan.isPending ? (
        <ActivityIndicator color={colors.accent} />
      ) : plan.error ? (
        <LoadProblem message={t(words.planFailed)} onRetry={() => void plan.refetch()} />
      ) : plan.data.batches.length === 0 ? (
        <Text style={styles.muted}>{t(words.nothingToPlan)}</Text>
      ) : (
        <>
          <Text style={styles.muted}>{t(words.planIntro)}</Text>
          {plan.data.batches.map((batch) => (
            <BatchCard key={batch.batchId} batch={batch} branchId={branch.id} maySend={maySend} />
          ))}
        </>
      )}
    </Frame>
  );
}

function BatchCard({
  batch,
  branchId,
  maySend,
}: {
  batch: ExpiryPlanBatch;
  branchId: string;
  maySend: boolean;
}) {
  const styles = useStyles();
  const card = useCardStyle();
  const expires = localDateWords(
    formatDayMonth(`${batch.expiryDate}T00:00:00Z`, { timeZone: "UTC" }),
  );
  const value = batch.value !== null ? ` · ${formatMoney(batch.value)}` : "";
  return (
    <View style={[card, styles.card]}>
      <Text style={styles.name}>{batch.productName}</Text>
      <Text style={styles.line}>
        {t(words.batchExpires, { batch: batch.batchNo, date: expires })}
      </Text>
      <Text style={styles.strong}>{`${expiringText(batch)}${value}`}</Text>
      <Text style={styles.line}>{sellingPaceText(batch.soldLast90Days)}</Text>
      {batch.busierBranch ? (
        <Text style={styles.line}>
          {t(words.busierSold, {
            branch: batch.busierBranch.name,
            count: batch.busierBranch.soldLast90Days,
          })}
        </Text>
      ) : null}
      <View style={styles.actions}>
        {batch.busierBranch && maySend ? (
          <Button
            label={t(words.sendTo, { branch: batch.busierBranch.name })}
            onPress={() => router.push(sendExpiringRoute(batch, branchId))}
          />
        ) : null}
        {batch.supplier ? (
          <WebLink
            path={`/returns?new=1&supplier=${encodeURIComponent(batch.supplier.id)}`}
            label={t(words.returnOnWeb, { supplier: batch.supplier.name })}
          />
        ) : null}
      </View>
    </View>
  );
}

function Frame({
  title,
  reference,
  children,
}: {
  title: string;
  reference: string | null;
  children: ReactNode;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(words.back)}
          onPress={goBack}
          style={styles.back}
        >
          <Feather name="arrow-left" size={24} color={colors.text} />
        </Pressable>
        <View style={styles.headerTitles}>
          <Text style={styles.headerTitle} accessibilityRole="header" numberOfLines={1}>
            {title}
          </Text>
          {reference ? (
            <Text style={styles.reference} numberOfLines={1}>
              {reference}
            </Text>
          ) : null}
        </View>
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}>
        {children}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  root: { flex: 1, backgroundColor: colors.canvas },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 8,
    paddingBottom: 8,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  back: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  headerTitles: { flex: 1, flexDirection: "row", alignItems: "baseline", gap: 8 },
  headerTitle: { flexShrink: 1, fontSize: 20, fontWeight: "700", color: colors.text },
  reference: { flexShrink: 1, fontSize: 14, color: colors.textMuted },
  content: { padding: 16, gap: 16 },
  muted: { fontSize: 14, color: colors.textMuted, lineHeight: 20 },
  card: { padding: 16, gap: 4 },
  name: { fontSize: 17, fontWeight: "700", color: colors.text },
  line: { fontSize: 14, color: colors.textMuted, lineHeight: 20 },
  strong: { fontSize: 15, fontWeight: "600", color: colors.text, lineHeight: 21 },
  actions: { gap: 10, marginTop: 10 },
}));
