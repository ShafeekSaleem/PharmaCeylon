import type { OwnerExpiryBranch } from "@pharmaceylon/shared";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { ActivityIndicator, Text, View } from "react-native";
import { api } from "../../src/api";
import { expiryRiskQuery } from "../../src/api/expiry-risk";
import { t } from "../../src/i18n";
import { branchAtRisk, bucketLabel, figureLine } from "../../src/owner/expiry";
import { OwnerFrame } from "../../src/owner/OwnerFrame";
import { ownerWords } from "../../src/owner/owner.words";
import { ownerPlansWords } from "../../src/owner/ownerPlans.words";
import { useScope } from "../../src/scope";
import { makeStyles, useTheme } from "../../src/theme";
import { Button } from "../../src/ui/Button";
import { LoadProblem, useCardStyle } from "../../src/ui/bits";
import { formatMoney } from "../../src/ui/format";

/**
 * Phone plan Phase 3 item 5: the value of stock expiring in the next 90 days at each branch, and
 * what is already past its date, with the way into that branch's expiry plan. Read only.
 */
export default function ExpiryRiskScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const { branchId, label } = useScope();
  const risk = useQuery(expiryRiskQuery(api, branchId));

  return (
    <OwnerFrame
      title={t(ownerWords.toolExpiryTitle)}
      reference={label}
      refreshing={risk.isRefetching}
      onRefresh={() => void risk.refetch()}
      testID="owner-expiry"
    >
      {risk.isPending ? (
        <ActivityIndicator color={colors.accent} />
      ) : risk.error ? (
        <LoadProblem
          message={
            risk.error instanceof Error && risk.error.message
              ? risk.error.message
              : t(ownerPlansWords.expiryLoadProblem)
          }
          onRetry={() => void risk.refetch()}
        />
      ) : risk.data.branches.length === 0 ? (
        <Text style={styles.muted}>{t(ownerPlansWords.expiryCantSee)}</Text>
      ) : (
        <>
          {risk.data.branches.map((branch) => (
            <BranchRisk key={branch.branchId} branch={branch} />
          ))}
          <Text style={styles.muted}>{t(ownerPlansWords.expiryFootnote)}</Text>
        </>
      )}
    </OwnerFrame>
  );
}

function BranchRisk({ branch }: { branch: OwnerExpiryBranch }) {
  const styles = useStyles();
  const card = useCardStyle();
  return (
    <View style={[card, styles.branch]}>
      <Text style={styles.branchName}>{branch.name}</Text>
      <Text style={styles.strong}>{t(ownerPlansWords.expiryIn90Days, { amount: formatMoney(branchAtRisk(branch)) })}</Text>
      {branch.buckets.map((bucket) => (
        <View key={bucket.withinDays} style={styles.row}>
          <Text style={styles.label}>{bucketLabel(bucket.withinDays)}</Text>
          <Text style={styles.line}>{figureLine(bucket)}</Text>
        </View>
      ))}
      {branch.expired.batches > 0 ? (
        <View style={styles.row}>
          <Text style={[styles.label, styles.late]}>{t(ownerPlansWords.expiryAlreadyExpired)}</Text>
          <Text style={[styles.line, styles.late]}>{figureLine(branch.expired)}</Text>
        </View>
      ) : null}
      <Button
        label={t(ownerPlansWords.expiryOpenPlan)}
        variant="outline"
        onPress={() => router.push({ pathname: "/expiry-plan", params: { branch: branch.branchId } })}
      />
    </View>
  );
}

const useStyles = makeStyles(({ colors, tones }) => ({
  branch: { gap: 6 },
  branchName: { fontSize: 17, fontWeight: "700", color: colors.text },
  strong: { fontSize: 16, fontWeight: "600", color: colors.text },
  row: { gap: 2 },
  label: { fontSize: 13, color: colors.textMuted },
  line: { fontSize: 14, color: colors.text, lineHeight: 20 },
  late: { color: tones.dangerInk },
  muted: { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
}));
