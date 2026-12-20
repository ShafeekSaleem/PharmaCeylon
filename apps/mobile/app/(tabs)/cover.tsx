import { Feather } from "@expo/vector-icons";
import type { ApprovalCoverList, ApprovalCoverView } from "@pharmaceylon/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Pressable, Switch, Text, TextInput, View } from "react-native";
import { api, connection, useConnection } from "../../src/api";
import { approvalCoverQuery, endCover, giveCover } from "../../src/api/cover";
import { t } from "../../src/i18n";
import {
  coverTitle,
  dayWords,
  handOverSummary,
  rangeWords,
  shiftDay,
  stateWords,
  stepRange,
} from "../../src/owner/cover";
import { OwnerFrame } from "../../src/owner/OwnerFrame";
import { ownerWords } from "../../src/owner/owner.words";
import { ownerPlansWords } from "../../src/owner/ownerPlans.words";
import { useScope } from "../../src/scope";
import { makeStyles, useTheme } from "../../src/theme";
import { BottomSheet } from "../../src/ui/BottomSheet";
import { Button } from "../../src/ui/Button";
import { FilterChip, LoadProblem, SectionTitle, useCardStyle } from "../../src/ui/bits";

/**
 * Phone plan Phase 3 item 6: hand your approvals to a manager for set days while you travel.
 * While it runs they may also approve requests they raised themselves at those branches (the
 * API's rule beside self-approval); they already approve the rest there by their role. Ending a
 * cover early takes effect at once.
 */
export default function ApprovalCoverScreen() {
  const { colors } = useTheme();
  const styles = useStyles();
  const { me } = useScope();
  const covers = useQuery(approvalCoverQuery(api));
  const [ending, setEnding] = useState<ApprovalCoverView | null>(null);
  const queryClient = useQueryClient();
  const offline = useConnection(connection) === "offline";
  const end = useMutation({
    mutationFn: (id: string) => endCover(api, id),
    onSuccess: () => {
      setEnding(null);
      void queryClient.invalidateQueries({ queryKey: ["owner", "approval-cover"] });
    },
  });
  const current = covers.data?.covers.filter((cover) => cover.state !== "ended") ?? [];
  const past = covers.data?.covers.filter((cover) => cover.state === "ended") ?? [];

  return (
    <OwnerFrame
      title={t(ownerWords.toolCoverTitle)}
      refreshing={covers.isRefetching}
      onRefresh={() => void covers.refetch()}
      testID="owner-cover"
    >
      {covers.isPending ? (
        <ActivityIndicator color={colors.accent} />
      ) : covers.error ? (
        <LoadProblem
          message={
            covers.error instanceof Error && covers.error.message
              ? covers.error.message
              : t(ownerPlansWords.coverLoadProblem)
          }
          onRetry={() => void covers.refetch()}
        />
      ) : (
        <>
          {current.map((cover) => (
            <CoverCard
              key={cover.id}
              cover={cover}
              viewerId={me?.id ?? null}
              onEnd={
                cover.grantor.id === me?.id
                  ? () => {
                      end.reset();
                      setEnding(cover);
                    }
                  : undefined
              }
            />
          ))}
          {covers.data.candidates.length > 0 ? (
            <HandOver list={covers.data} offline={offline} />
          ) : current.length === 0 ? (
            <Text style={styles.muted}>{t(ownerPlansWords.coverOwnersOnly)}</Text>
          ) : null}
          {past.length > 0 ? (
            <>
              <SectionTitle>{t(ownerPlansWords.coverEarlier)}</SectionTitle>
              {past.map((cover) => (
                <CoverCard key={cover.id} cover={cover} viewerId={me?.id ?? null} />
              ))}
            </>
          ) : null}
        </>
      )}

      <BottomSheet visible={ending !== null} onClose={() => setEnding(null)}>
        {ending ? (
          <View style={styles.sheet}>
            <Text style={styles.sheetTitle}>
              {t(ownerPlansWords.coverEndQuestion, { name: ending.cover.name })}
            </Text>
            {end.error ? (
              <Text style={styles.problem}>
                {end.error instanceof Error && end.error.message
                  ? end.error.message
                  : t(ownerPlansWords.coverEndProblem)}
              </Text>
            ) : null}
            <Button
              label={t(ownerPlansWords.coverYesEnd)}
              busy={end.isPending}
              disabled={offline}
              onPress={() => end.mutate(ending.id)}
            />
            <Button label={t(ownerWords.cancel)} variant="outline" onPress={() => setEnding(null)} />
          </View>
        ) : null}
      </BottomSheet>
    </OwnerFrame>
  );
}

function CoverCard({
  cover,
  viewerId,
  onEnd,
}: {
  cover: ApprovalCoverView;
  viewerId: string | null;
  onEnd?: () => void;
}) {
  const styles = useStyles();
  const card = useCardStyle();
  const { colors } = useTheme();
  return (
    <View style={[card, styles.cover]}>
      <View style={styles.coverHead}>
        <Feather
          name="user-check"
          size={18}
          color={cover.state === "running" ? colors.accent : colors.textMuted}
        />
        <Text style={styles.coverTitle}>{coverTitle(cover, viewerId)}</Text>
      </View>
      <Text style={styles.line}>{rangeWords(cover.startsOn, cover.endsOn)}</Text>
      <Text style={styles.line}>{cover.branches.map((branch) => branch.name).join(", ")}</Text>
      {cover.reason ? <Text style={styles.muted}>{cover.reason}</Text> : null}
      <Text style={styles.state}>{stateWords(cover)}</Text>
      {onEnd ? <Button label={t(ownerPlansWords.coverEndNow)} variant="outline" onPress={onEnd} /> : null}
    </View>
  );
}

function HandOver({ list, offline }: { list: ApprovalCoverList; offline: boolean }) {
  const styles = useStyles();
  const card = useCardStyle();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const [personId, setPersonId] = useState<string | null>(null);
  const [off, setOff] = useState<string[]>([]);
  const [range, setRange] = useState(() => ({
    startsOn: list.todayKey,
    endsOn: shiftDay(list.todayKey, 6),
  }));
  const [reason, setReason] = useState("");
  const person = list.candidates.find((candidate) => candidate.userId === personId) ?? null;
  const branches = list.branches.filter((branch) => person?.branchIds.includes(branch.id));
  const picked = branches.filter((branch) => !off.includes(branch.id));
  const give = useMutation({
    mutationFn: () =>
      giveCover(api, {
        coverUserId: person!.userId,
        startsOn: range.startsOn,
        endsOn: range.endsOn,
        branchIds: picked.map((branch) => branch.id),
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      }),
    onSuccess: () => {
      setPersonId(null);
      setReason("");
      void queryClient.invalidateQueries({ queryKey: ["owner", "approval-cover"] });
    },
  });

  return (
    <View style={[card, styles.form]}>
      <Text style={styles.formTitle}>{t(ownerPlansWords.coverHandOverTitle)}</Text>
      <Text style={styles.muted}>{t(ownerPlansWords.coverHandOverNote)}</Text>
      <View style={styles.chips}>
        {list.candidates.map((candidate) => (
          <FilterChip
            key={candidate.userId}
            label={candidate.name}
            selected={candidate.userId === personId}
            onPress={() => {
              give.reset();
              setOff([]);
              setPersonId(candidate.userId);
            }}
          />
        ))}
      </View>
      {person ? (
        <>
          {branches.map((branch) => (
            <View key={branch.id} style={styles.switchRow}>
              <Text style={styles.line}>{branch.name}</Text>
              <Switch
                accessibilityLabel={t(ownerPlansWords.coverAtBranch, { branch: branch.name })}
                value={!off.includes(branch.id)}
                onValueChange={(on) =>
                  setOff(on ? off.filter((id) => id !== branch.id) : [...off, branch.id])
                }
                trackColor={{ true: colors.accent }}
              />
            </View>
          ))}
          <DayStepper
            label={t(ownerPlansWords.coverFirstDay)}
            day={range.startsOn}
            onStep={(by) => setRange(stepRange(range, "start", by, list.todayKey))}
          />
          <DayStepper
            label={t(ownerPlansWords.coverLastDay)}
            day={range.endsOn}
            onStep={(by) => setRange(stepRange(range, "end", by, list.todayKey))}
          />
          <TextInput
            value={reason}
            onChangeText={setReason}
            maxLength={200}
            placeholder={t(ownerPlansWords.coverReasonPlaceholder)}
            placeholderTextColor={colors.textMuted}
            accessibilityLabel={t(ownerPlansWords.coverReasonLabel)}
            style={styles.input}
          />
          {picked.length > 0 ? (
            <Text style={styles.line}>
              {handOverSummary(
                person.name,
                picked.map((branch) => branch.name),
                range.startsOn,
                range.endsOn,
              )}
            </Text>
          ) : (
            <Text style={styles.problem}>{t(ownerPlansWords.coverPickBranch)}</Text>
          )}
          {give.error ? (
            <Text style={styles.problem}>
              {give.error instanceof Error && give.error.message
                ? give.error.message
                : t(ownerPlansWords.coverHandOverProblem)}
            </Text>
          ) : null}
          <Button
            label={t(ownerPlansWords.coverHandOverTo, { name: person.name })}
            busy={give.isPending}
            disabled={offline || picked.length === 0}
            onPress={() => give.mutate()}
          />
        </>
      ) : null}
    </View>
  );
}

function DayStepper({
  label,
  day,
  onStep,
}: {
  label: string;
  day: string;
  onStep: (by: number) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.stepper}>
      <Text style={styles.stepLabel}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(ownerPlansWords.coverDayEarlier, { label })}
        onPress={() => onStep(-1)}
        style={styles.stepButton}
      >
        <Feather name="minus" size={18} color={colors.text} />
      </Pressable>
      <Text style={styles.stepDay} accessibilityLabel={`${label} ${dayWords(day)}`}>
        {dayWords(day)}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(ownerPlansWords.coverDayLater, { label })}
        onPress={() => onStep(1)}
        style={styles.stepButton}
      >
        <Feather name="plus" size={18} color={colors.text} />
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles(({ colors, palette, tones }) => ({
  cover: { gap: 4 },
  coverHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  coverTitle: { fontSize: 16, fontWeight: "600", color: colors.text, flex: 1 },
  state: { fontSize: 13, fontWeight: "600", color: colors.accent, marginBottom: 4 },
  line: { fontSize: 14, color: colors.text, lineHeight: 20 },
  muted: { fontSize: 13, color: colors.textMuted, lineHeight: 18 },
  form: { gap: 10 },
  formTitle: { fontSize: 17, fontWeight: "700", color: colors.text },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 44,
  },
  stepper: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48 },
  stepLabel: { fontSize: 14, color: colors.textMuted, width: 72 },
  stepButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: palette.field,
    alignItems: "center",
    justifyContent: "center",
  },
  stepDay: { flex: 1, textAlign: "center", fontSize: 15, fontWeight: "600", color: colors.text },
  input: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.field,
    paddingHorizontal: 14,
    fontSize: 15,
    color: colors.text,
    backgroundColor: colors.surface,
  },
  sheet: { gap: 12, padding: 4 },
  sheetTitle: { fontSize: 17, fontWeight: "600", color: colors.text, lineHeight: 24 },
  problem: { fontSize: 13, color: tones.dangerInk },
}));
