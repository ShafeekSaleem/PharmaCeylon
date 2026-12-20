import type { OwnerWeekly, OwnerWeeklyBranch } from "@pharmaceylon/shared";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { api } from "../../src/api";
import { weeklyQuery } from "../../src/api/weekly";
import { t } from "../../src/i18n";
import { OwnerFrame } from "../../src/owner/OwnerFrame";
import { ownerWords } from "../../src/owner/owner.words";
import { ownerPlansWords } from "../../src/owner/ownerPlans.words";
import {
  changeLine,
  hasNextWeek,
  hasPreviousWeek,
  marginLine,
  salesCountLine,
  shiftWeek,
  slowMoverLine,
  slowMoverNote,
  topSellerLine,
  weekLabel,
} from "../../src/owner/weekly";
import { useScope } from "../../src/scope";
import { makeStyles, useTheme } from "../../src/theme";
import { Button } from "../../src/ui/Button";
import { LoadProblem, useCardStyle } from "../../src/ui/bits";
import { formatMoney } from "../../src/ui/format";

/**
 * Phone plan Phase 4 item 3: one Monday-to-Sunday week, the last complete one unless another is
 * picked: each branch's sales after refunds against the week before, with the margin where
 * costs may be seen, the week's top sellers and the slow movers. Read only.
 */
export default function WeeklyScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const { branchId, label } = useScope();
  const [week, setWeek] = useState<string | undefined>(undefined);
  const weekly = useQuery(weeklyQuery(api, branchId, week));

  return (
    <OwnerFrame
      title={t(ownerWords.toolWeeklyTitle)}
      reference={label}
      refreshing={weekly.isRefetching}
      onRefresh={() => void weekly.refetch()}
      testID="owner-weekly"
    >
      {weekly.isPending ? (
        <ActivityIndicator color={colors.accent} />
      ) : weekly.error ? (
        <LoadProblem
          message={
            weekly.error instanceof Error && weekly.error.message
              ? weekly.error.message
              : t(ownerPlansWords.weeklyLoadProblem)
          }
          onRetry={() => void weekly.refetch()}
        />
      ) : (
        <>
          <WeekPicker report={weekly.data} onPick={setWeek} />
          {weekly.data.branches.length === 0 ? (
            <Text style={styles.muted}>{t(ownerPlansWords.weeklyCantSee)}</Text>
          ) : (
            <>
              {weekly.data.branches.map((branch) => (
                <BranchWeek key={branch.branchId} branch={branch} />
              ))}
              <TopSellers report={weekly.data} />
              {weekly.data.slowMovers ? <SlowMovers report={weekly.data} /> : null}
              <Text style={styles.muted}>{t(ownerPlansWords.weeklyFootnote)}</Text>
            </>
          )}
        </>
      )}
    </OwnerFrame>
  );
}

function WeekPicker({ report, onPick }: { report: OwnerWeekly; onPick: (week: string) => void }) {
  const styles = useStyles();
  const previous = hasPreviousWeek(report);
  const next = hasNextWeek(report);
  return (
    <View style={styles.picker}>
      <Text style={styles.week} accessibilityRole="header">
        {weekLabel(report.weekStart, report.weekEnd)}
      </Text>
      {!report.complete ? <Text style={styles.label}>{t(ownerPlansWords.weeklyThisWeekSoFar)}</Text> : null}
      {previous || next ? (
        <View style={styles.nav}>
          {previous ? (
            <View style={styles.navButton}>
              <Button
                label={t(ownerPlansWords.weeklyPrevious)}
                variant="outline"
                onPress={() => onPick(shiftWeek(report.weekStart, -1))}
              />
            </View>
          ) : null}
          {next ? (
            <View style={styles.navButton}>
              <Button
                label={t(ownerPlansWords.weeklyNext)}
                variant="outline"
                onPress={() => onPick(shiftWeek(report.weekStart, 1))}
              />
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function BranchWeek({ branch }: { branch: OwnerWeeklyBranch }) {
  const styles = useStyles();
  const card = useCardStyle();
  const change = changeLine(branch.sales, branch.previousSales);
  return (
    <View style={[card, styles.card]}>
      <Text style={styles.branchName}>{branch.name}</Text>
      <Text style={styles.strong}>{formatMoney(branch.sales)}</Text>
      {change ? <Text style={styles.line}>{change}</Text> : null}
      <Text style={styles.line}>{salesCountLine(branch.salesCount)}</Text>
      {branch.margin ? <Text style={styles.line}>{marginLine(branch.margin)}</Text> : null}
    </View>
  );
}

function TopSellers({ report }: { report: OwnerWeekly }) {
  const styles = useStyles();
  const card = useCardStyle();
  return (
    <View style={[card, styles.card]}>
      <Text style={styles.branchName}>{t(ownerPlansWords.weeklyTopSellers)}</Text>
      {report.topSellers.length === 0 ? (
        <Text style={styles.muted}>{t(ownerPlansWords.weeklyNoSales)}</Text>
      ) : (
        report.topSellers.map((seller, index) => (
          <View key={seller.productId} style={styles.row}>
            <Text style={styles.name}>{`${index + 1}. ${seller.name}`}</Text>
            <Text style={styles.line}>{topSellerLine(seller)}</Text>
          </View>
        ))
      )}
    </View>
  );
}

function SlowMovers({ report }: { report: OwnerWeekly }) {
  const styles = useStyles();
  const card = useCardStyle();
  const movers = report.slowMovers ?? [];
  return (
    <View style={[card, styles.card]}>
      <Text style={styles.branchName}>{t(ownerPlansWords.weeklySlowMovers)}</Text>
      <Text style={styles.label}>{slowMoverNote(report.weekEnd)}</Text>
      {movers.length === 0 ? (
        <Text style={styles.muted}>{t(ownerPlansWords.weeklyAllSold)}</Text>
      ) : (
        movers.map((mover) => (
          <View key={mover.productId} style={styles.row}>
            <Text style={styles.name}>{mover.name}</Text>
            <Text style={styles.line}>{slowMoverLine(mover)}</Text>
          </View>
        ))
      )}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  picker: { gap: 6 },
  week: { fontSize: 17, fontWeight: "700", color: colors.text },
  nav: { flexDirection: "row", gap: 8, marginTop: 4 },
  navButton: { flex: 1 },
  card: { gap: 4 },
  branchName: { fontSize: 17, fontWeight: "700", color: colors.text, marginBottom: 4 },
  strong: { fontSize: 16, fontWeight: "600", color: colors.text },
  row: { gap: 2, marginTop: 6 },
  name: { fontSize: 14, fontWeight: "600", color: colors.text },
  label: { fontSize: 13, color: colors.textMuted },
  line: { fontSize: 14, color: colors.text, lineHeight: 20 },
  muted: { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
}));
