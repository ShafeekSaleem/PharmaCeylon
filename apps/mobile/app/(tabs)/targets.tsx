import type { OwnerTargetBranch } from "@pharmaceylon/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Text, TextInput, View } from "react-native";
import { api, connection, useConnection } from "../../src/api";
import { setMonthlyTarget, targetsQuery } from "../../src/api/targets";
import { t } from "../../src/i18n";
import { OwnerFrame } from "../../src/owner/OwnerFrame";
import { ownerWords } from "../../src/owner/owner.words";
import { ownerPlansWords } from "../../src/owner/ownerPlans.words";
import {
  monthName,
  paceLine,
  parseTarget,
  percentOf,
  progressLine,
} from "../../src/owner/targets";
import { useScope } from "../../src/scope";
import { makeStyles, useTheme } from "../../src/theme";
import { Button } from "../../src/ui/Button";
import { LoadProblem, useCardStyle } from "../../src/ui/bits";
import { formatMoney } from "../../src/ui/format";

/**
 * Phone plan Phase 3 item 5: each branch against this month's sales target, last month's
 * result, and next month's target, which someone allowed to manage targets can set here (the
 * web's own route). Changing this month's target stays on the web.
 */
export default function TargetsScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const { branchId, label } = useScope();
  const targets = useQuery(targetsQuery(api, branchId));

  return (
    <OwnerFrame
      title={t(ownerWords.toolTargetsTitle)}
      reference={label}
      refreshing={targets.isRefetching}
      onRefresh={() => void targets.refetch()}
      testID="owner-targets"
    >
      {targets.isPending ? (
        <ActivityIndicator color={colors.accent} />
      ) : targets.error ? (
        <LoadProblem
          message={
            targets.error instanceof Error && targets.error.message
              ? targets.error.message
              : t(ownerPlansWords.targetsLoadProblem)
          }
          onRetry={() => void targets.refetch()}
        />
      ) : targets.data.branches.length === 0 ? (
        <Text style={styles.muted}>{t(ownerPlansWords.targetsCantSee)}</Text>
      ) : (
        <>
          {targets.data.branches.map((branch) => (
            <BranchTarget key={branch.branchId} branch={branch} />
          ))}
          <Text style={styles.muted}>{t(ownerWords.salesAfterRefunds)}</Text>
        </>
      )}
    </OwnerFrame>
  );
}

function BranchTarget({ branch }: { branch: OwnerTargetBranch }) {
  const styles = useStyles();
  const card = useCardStyle();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const offline = useConnection(connection) === "offline";
  const [typed, setTyped] = useState<string | null>(null);
  const { thisMonth, lastMonth, nextMonth } = branch;
  const percent = percentOf(thisMonth.sales, thisMonth.target);
  const pace = paceLine(branch);
  const amount = typed === null ? null : parseTarget(typed);
  const save = useMutation({
    mutationFn: (value: number) =>
      setMonthlyTarget(api, branch.branchId, nextMonth.yearMonth, value),
    onSuccess: () => {
      setTyped(null);
      void queryClient.invalidateQueries({ queryKey: ["owner", "targets"] });
    },
  });
  const next = monthName(nextMonth.yearMonth, thisMonth.yearMonth);

  return (
    <View style={[card, styles.branch]}>
      <Text style={styles.branchName}>{branch.name}</Text>
      <Text style={styles.label}>
        {t(ownerPlansWords.targetsSoFar, { month: monthName(thisMonth.yearMonth) })}
      </Text>
      <Text style={styles.strong}>{progressLine(thisMonth.sales, thisMonth.target)}</Text>
      {percent !== null ? (
        <View
          style={styles.track}
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: 100, now: Math.min(percent, 100) }}
        >
          <View
            style={[
              styles.fill,
              { width: `${Math.min(percent, 100)}%`, backgroundColor: colors.accent },
            ]}
          />
        </View>
      ) : null}
      {pace ? <Text style={styles.line}>{pace}</Text> : null}

      <Text style={[styles.label, styles.gap]}>{monthName(lastMonth.yearMonth)}</Text>
      <Text style={styles.line}>{progressLine(lastMonth.sales, lastMonth.target)}</Text>

      <Text style={[styles.label, styles.gap]}>{next}</Text>
      <Text style={styles.line}>
        {nextMonth.target === null
          ? t(ownerPlansWords.targetsNoTargetYet)
          : t(ownerPlansWords.targetsTarget, { amount: formatMoney(nextMonth.target) })}
      </Text>
      {branch.maySet ? (
        typed === null ? (
          <Button
            label={t(
              nextMonth.target === null ? ownerPlansWords.targetsSet : ownerPlansWords.targetsChange,
              { month: next },
            )}
            variant="outline"
            onPress={() => {
              save.reset();
              setTyped(String(nextMonth.target ?? thisMonth.target ?? ""));
            }}
          />
        ) : (
          <View style={styles.form}>
            <TextInput
              value={typed}
              onChangeText={setTyped}
              keyboardType="decimal-pad"
              placeholder={t(ownerPlansWords.targetsAmountPlaceholder)}
              placeholderTextColor={colors.textMuted}
              accessibilityLabel={t(ownerPlansWords.targetsAmountLabel, { month: next })}
              style={styles.input}
            />
            {typed && amount === null ? (
              <Text style={styles.problem}>{t(ownerPlansWords.targetsTypeAmount)}</Text>
            ) : null}
            {save.error ? (
              <Text style={styles.problem}>
                {save.error instanceof Error && save.error.message
                  ? save.error.message
                  : t(ownerPlansWords.targetsSaveProblem)}
              </Text>
            ) : null}
            <Button
              label={
                amount !== null
                  ? t(ownerPlansWords.targetsSaveAmount, { amount: formatMoney(amount) })
                  : t(ownerPlansWords.targetsSave)
              }
              busy={save.isPending}
              disabled={amount === null || offline}
              onPress={() => amount !== null && save.mutate(amount)}
            />
            <Button label={t(ownerWords.cancel)} variant="text" onPress={() => setTyped(null)} />
          </View>
        )
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors, palette, tones }) => ({
  branch: { gap: 4 },
  branchName: { fontSize: 17, fontWeight: "700", color: colors.text, marginBottom: 4 },
  label: { fontSize: 13, color: colors.textMuted },
  gap: { marginTop: 10 },
  strong: { fontSize: 16, fontWeight: "600", color: colors.text },
  line: { fontSize: 14, color: colors.text, lineHeight: 20 },
  track: {
    height: 8,
    borderRadius: 4,
    backgroundColor: palette.info,
    overflow: "hidden",
    marginVertical: 6,
  },
  fill: { height: 8, borderRadius: 4 },
  form: { gap: 8, marginTop: 6 },
  input: {
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.field,
    paddingHorizontal: 14,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.surface,
  },
  problem: { fontSize: 13, color: tones.dangerInk },
  muted: { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
}));
