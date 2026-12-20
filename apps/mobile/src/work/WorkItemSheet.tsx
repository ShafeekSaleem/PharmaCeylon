import { Feather } from "@expo/vector-icons";
import {
  DAILY_WORK_ASSIGN_NOTE_MAX,
  type DailyWorkItem,
  isWorkTodoKind,
  parseWorkTodoItemId,
  presentWorkItem,
  STOCK_REQUEST_TEXT_MAX,
  workDueChoices,
} from "@pharmaceylon/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { api } from "../api";
import {
  type AssignExtras,
  assignWork,
  ESCALATE_REASON_MAX,
  escalateWork,
  isConflict,
  snoozeWork,
  workAssigneesQuery,
  workHistoryQuery,
} from "../api/dashboard";
import { declineStockRequest } from "../api/stock-requests";
import { deleteTodo, stopRoutine } from "../api/work-todos";
import { entityIdOf } from "../approvals/decisions";
import { localDateWords, t } from "../i18n";
import { makeStyles, useTheme } from "../theme";
import { BottomSheet } from "../ui/BottomSheet";
import { Button } from "../ui/Button";
import { WebLink } from "../ui/bits";
import { clockText } from "../ui/format";
import { dateChipLabel } from "./new-work";
import {
  assignedText,
  canEscalate,
  historyLine,
  pickerLine,
  pickerName,
  pickerRows,
  notNowUntil,
  putAwayText,
  startLabel as startLabelOf,
  startSideAction,
} from "./presentation";
import { workWords as words } from "./work.words";

type Mode = "details" | "assign" | "escalate" | "decline";

/** Read when shown, so it is in the language picked then. */
const conflictMessage = () => t(words.conflict);

/** What the Work screen needs to offer Undo after a pick: the task before and after it. */
export type Assigned = { before: DailyWorkItem; after: DailyWorkItem; text: string };

/**
 * One task, opened from Daily work (M2 #398 Phase 2): what it is, who has it, what happened to
 * it, and the two things the phone can do: assign it (owners and managers, `canAssign`) or
 * escalate it. The step itself is done on the web or at the counter, never here (D6).
 */
export function WorkItemSheet({
  item,
  branchId,
  timeZone,
  initialMode = "details",
  onClose,
  onAssigned,
  onStart,
  onGone,
  onMarkDone,
}: {
  item: DailyWorkItem | null;
  branchId: string;
  /** The branch's time zone, for "Due by" choices at 5 PM there. */
  timeZone?: string;
  initialMode?: Mode;
  onClose: () => void;
  /** Phase 2: a pick closes the sheet and the Work screen offers Undo for a few seconds. */
  onAssigned?: (assigned: Assigned) => void;
  /** Phase 3b: opens the suggestion's form ("Create order", "Send", "Review"). */
  onStart?: (item: DailyWorkItem) => void;
  /** Phase 3b: the task left this person's list ("Not now", "Decline"); the text is for a toast. */
  onGone?: (text: string) => void;
  /** Phase 4: "Mark done" on a to-do; the Work screen offers Undo. */
  onMarkDone?: (item: DailyWorkItem) => void;
}) {
  return (
    <BottomSheet visible={item !== null} onClose={onClose}>
      {item ? (
        <SheetContent
          key={`${item.id}:${initialMode}`}
          item={item}
          branchId={branchId}
          timeZone={timeZone}
          initialMode={initialMode}
          onAssigned={onAssigned}
          onStart={onStart}
          onGone={onGone}
          onMarkDone={onMarkDone}
        />
      ) : null}
    </BottomSheet>
  );
}

function SheetContent({
  item,
  branchId,
  timeZone,
  initialMode,
  onAssigned,
  onStart,
  onGone,
  onMarkDone,
}: {
  item: DailyWorkItem;
  branchId: string;
  timeZone?: string;
  initialMode: Mode;
  onAssigned?: (assigned: Assigned) => void;
  onStart?: (item: DailyWorkItem) => void;
  onGone?: (text: string) => void;
  onMarkDone?: (item: DailyWorkItem) => void;
}) {
  const styles = useStyles();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [message, setMessage] = useState<string | null>(null);
  const done = (text: string) => {
    setMessage(text);
    setMode("details");
  };

  return (
    <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>{item.title}</Text>
      <Text style={styles.reference}>{item.reference}</Text>
      {message ? <Text style={styles.message}>{message}</Text> : null}
      {mode === "details" ? (
        <Details
          item={item}
          branchId={branchId}
          timeZone={timeZone}
          onMode={setMode}
          onStart={onStart}
          onGone={(text) => (onGone ? onGone(text) : done(text))}
          onMarkDone={onMarkDone}
        />
      ) : mode === "decline" ? (
        <DeclineForm
          item={item}
          branchId={branchId}
          onDone={(text) => (onGone ? onGone(text) : done(text))}
          onBack={() => setMode("details")}
        />
      ) : mode === "assign" ? (
        <AssignPicker
          item={item}
          branchId={branchId}
          timeZone={timeZone}
          onDone={done}
          onAssigned={onAssigned}
          onBack={() => setMode("details")}
        />
      ) : (
        <EscalateForm
          item={item}
          branchId={branchId}
          onDone={done}
          onBack={() => setMode("details")}
        />
      )}
    </ScrollView>
  );
}

function Details({
  item,
  branchId,
  timeZone,
  onMode,
  onStart,
  onGone,
  onMarkDone,
}: {
  item: DailyWorkItem;
  branchId: string;
  timeZone?: string;
  onMode: (mode: Mode) => void;
  onStart?: (item: DailyWorkItem) => void;
  onGone: (text: string) => void;
  onMarkDone?: (item: DailyWorkItem) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const history = useQuery(workHistoryQuery(api, branchId, item.id));
  const urgentReason = item.priorityOverride?.level === 0 ? item.priorityOverride.reason : null;
  const startLabel = onStart ? startLabelOf(item.kind) : null;
  const side = startSideAction(item.kind);
  const changed = useWorkChanged(branchId, item.id);
  const [notNowProblem, setNotNowProblem] = useState<string | null>(null);
  const notNow = useMutation({
    mutationFn: (until: Date) => snoozeWork(api, branchId, item.id, until),
    onSuccess: (_row, until) => {
      changed();
      onGone(putAwayText(until, timeZone));
    },
    onError: (failure) =>
      setNotNowProblem(
        failure instanceof Error && failure.message ? failure.message : t(words.putAwayFailed),
      ),
  });

  const todo = isWorkTodoKind(item.kind);

  return (
    <View style={styles.section}>
      {item.detail ? <Text style={styles.body}>{item.detail}</Text> : null}
      {item.branchName ? <Fact icon="map-pin" text={item.branchName} /> : null}
      <Fact
        icon="user"
        text={
          item.assignee
            ? t(words.assignedTo, { name: item.assignee.name })
            : t(words.notAssigned)
        }
      />
      {item.assignmentNote ? (
        <Fact icon="message-square" text={t(words.noteFact, { note: item.assignmentNote })} />
      ) : null}
      {item.assignmentDueAt ? (
        <Fact
          icon="clock"
          text={t(words.dueByFact, {
            time: localDateWords(
              new Date(item.assignmentDueAt).toLocaleString("en-GB", {
                weekday: "short",
                hour: "numeric",
                minute: "2-digit",
                hour12: true,
                ...(timeZone ? { timeZone } : {}),
              }),
            ),
          })}
        />
      ) : null}
      {urgentReason ? (
        <Fact icon="alert-triangle" text={t(words.urgentFact, { reason: urgentReason })} />
      ) : null}
      {item.where === "counter" ? (
        <Fact icon="monitor" text={t(words.counterFact)} />
      ) : null}

      <Text style={styles.heading}>{t(words.history)}</Text>
      {history.isPending ? (
        <ActivityIndicator color={colors.accent} />
      ) : history.error ? (
        <Text style={styles.muted}>{t(words.historyFailed)}</Text>
      ) : history.data.length === 0 ? (
        <Text style={styles.muted}>{t(words.noChanges)}</Text>
      ) : (
        history.data.map((entry) => (
          <Text key={`${entry.at}-${entry.eventName}`} style={styles.historyLine}>
            {clockText(new Date(entry.at).getTime())} · {historyLine(entry)}
          </Text>
        ))
      )}

      {notNowProblem ? <Text style={styles.error}>{notNowProblem}</Text> : null}
      <View style={styles.actions}>
        {todo && onMarkDone ? (
          <Button label={t(words.buttonMarkDone)} onPress={() => onMarkDone(item)} />
        ) : null}
        {startLabel && onStart ? <Button label={startLabel} onPress={() => onStart(item)} /> : null}
        {side === "not_now" ? (
          <Button
            label={t(words.notNow)}
            variant="outline"
            busy={notNow.isPending}
            onPress={() => {
              setNotNowProblem(null);
              notNow.mutate(notNowUntil(Date.now()));
            }}
          />
        ) : side === "decline" ? (
          <Button label={t(words.decline)} variant="outline" onPress={() => onMode("decline")} />
        ) : null}
        {item.canAssign && item.where !== "counter" ? (
          <Button
            label={t(words.buttonAssign)}
            variant={startLabel || todo ? "outline" : undefined}
            onPress={() => onMode("assign")}
          />
        ) : null}
        {canEscalate(item) && !side ? (
          <Button label={t(words.escalate)} variant="outline" onPress={() => onMode("escalate")} />
        ) : null}
        {todo ? (
          <TodoRemove item={item} branchId={branchId} onGone={onGone} />
        ) : (
          <View style={styles.webLink}>
            <WebLink
              path={item.href}
              label={
                item.action
                  ? t(words.actionOnWeb, { action: item.action })
                  : t(words.openOnWeb)
              }
            />
          </View>
        )}
      </View>
    </View>
  );
}

/**
 * Phase 4: "Delete to-do" (whoever added it, or a manager) or "Stop repeating" (managers), each
 * asked twice because neither can be undone from the phone. The API checks who may.
 */
function TodoRemove({
  item,
  branchId,
  onGone,
}: {
  item: DailyWorkItem;
  branchId: string;
  onGone: (text: string) => void;
}) {
  const styles = useStyles();
  const changed = useWorkChanged(branchId, item.id);
  const ref = parseWorkTodoItemId(item.id);
  const [sure, setSure] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: () =>
      ref?.type === "routine"
        ? stopRoutine(api, branchId, ref.routineId)
        : deleteTodo(api, branchId, ref?.type === "todo" ? ref.todoId : ""),
    onSuccess: () => {
      changed();
      onGone(ref?.type === "routine" ? t(words.routineStopped) : t(words.todoDeleted));
    },
    onError: (failure) =>
      setProblem(
        isConflict(failure)
          ? t(words.alreadyDone)
          : failure instanceof Error && failure.message
            ? failure.message
            : t(words.removeFailed),
      ),
  });
  if (!ref) return null;
  const routine = ref.type === "routine";
  // Only a manager may stop a routine; a to-do's creator or a manager may delete it.
  if (routine ? !item.canAssign : !(item.mine || item.canAssign)) return null;
  const label = routine ? t(words.stopRepeating) : t(words.deleteTodo);
  return (
    <View style={styles.actions}>
      {problem ? <Text style={styles.error}>{problem}</Text> : null}
      <Button
        label={sure ? (routine ? t(words.yesStopRepeating) : t(words.yesDelete)) : label}
        variant={sure ? "outline" : "text"}
        busy={remove.isPending}
        onPress={() => {
          if (!sure) {
            setSure(true);
            return;
          }
          setProblem(null);
          remove.mutate();
        }}
      />
    </View>
  );
}

function Fact({
  icon,
  text,
}: {
  icon: React.ComponentProps<typeof Feather>["name"];
  text: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.fact}>
      <Feather name={icon} size={16} color={colors.textMuted} />
      <Text style={styles.factText}>{text}</Text>
    </View>
  );
}

function useWorkChanged(branchId: string, itemId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ["daily-work"] });
    void queryClient.invalidateQueries({ queryKey: ["work-history", branchId, itemId] });
  };
}

/**
 * Assign v2 (17 Dec 2026, phase 2): two taps from the row. The best five people come first, you
 * at the top as "Assign to me", each with their role, whether they are on shift and how much they
 * have open. Someone who can't take the task is greyed with the reason. A note and a "due by"
 * time are optional and set before tapping a name. A pick closes the sheet; the Work screen then
 * offers Undo.
 */
function AssignPicker({
  item,
  branchId,
  timeZone,
  onDone,
  onAssigned,
  onBack,
}: {
  item: DailyWorkItem;
  branchId: string;
  timeZone?: string;
  onDone: (message: string) => void;
  onAssigned?: (assigned: Assigned) => void;
  onBack: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const candidates = useQuery(workAssigneesQuery(api, branchId, item.id));
  const changed = useWorkChanged(branchId, item.id);
  const [error, setError] = useState<string | null>(null);
  const [everyone, setEveryone] = useState(false);
  const [search, setSearch] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState("");
  const [dueAt, setDueAt] = useState<string | null>(null);
  const [choicesAt] = useState(() => Date.now());
  const dueChoices = workDueChoices(choicesAt, timeZone);
  const assign = useMutation({
    mutationFn: (pick: { person: { id: string; name: string; self?: boolean } | null }) =>
      assignWork(api, branchId, item, pick.person?.id ?? null, {
        note: noteOpen ? note : null,
        dueAt,
      } satisfies AssignExtras),
    onSuccess: (after, pick) => {
      changed();
      const text = assignedText(pick.person);
      if (onAssigned) onAssigned({ before: item, after, text });
      else onDone(`${text}.`);
    },
    onError: (failure) => {
      if (isConflict(failure)) {
        changed();
        onDone(conflictMessage());
        return;
      }
      setError(failure instanceof Error ? failure.message : t(words.assignFailed));
    },
  });
  const shown = candidates.data
    ? pickerRows(candidates.data, { everyone, search })
    : { rows: [], more: 0 };
  // Plain words for where the task stands, as on its row.
  const why = presentWorkItem(item, { now: choicesAt, timeZone }).why;

  return (
    <View style={styles.section}>
      <Text style={styles.muted}>{why}</Text>
      <Text style={styles.heading}>{t(words.assignTo)}</Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {everyone ? (
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder={t(words.searchByName)}
          placeholderTextColor={colors.textMuted}
          style={styles.search}
          accessibilityLabel={t(words.searchByName)}
          autoCorrect={false}
        />
      ) : null}
      {candidates.isPending ? (
        <ActivityIndicator color={colors.accent} />
      ) : candidates.error ? (
        <Text style={styles.error}>
          {candidates.error instanceof Error ? candidates.error.message : t(words.peopleFailed)}
        </Text>
      ) : (
        <>
          {shown.rows.length === 0 ? (
            <Text style={styles.muted}>{t(words.nobodyMatches)}</Text>
          ) : null}
          {shown.rows.map((person) => {
            const current = item.assignee?.id === person.id;
            return (
              <Pressable
                key={person.id}
                accessibilityRole="button"
                accessibilityLabel={`${pickerName(person)}. ${pickerLine(person)}`}
                accessibilityState={{
                  disabled: !person.eligible || current || assign.isPending,
                  selected: current,
                }}
                disabled={!person.eligible || current || assign.isPending}
                onPress={() =>
                  assign.mutate({
                    person: { id: person.id, name: person.name, self: person.self },
                  })
                }
                style={[styles.person, current && styles.personCurrent]}
              >
                <View style={styles.personText}>
                  <Text style={[styles.personName, !person.eligible && styles.dim]}>
                    {pickerName(person)}
                  </Text>
                  <Text style={styles.muted}>{pickerLine(person)}</Text>
                </View>
                {current ? <Feather name="check" size={20} color={colors.accent} /> : null}
              </Pressable>
            );
          })}
          {!everyone && shown.more > 0 ? (
            <Button
              label={t(words.showEveryoneAll, { count: candidates.data.length })}
              variant="text"
              onPress={() => setEveryone(true)}
            />
          ) : null}
        </>
      )}

      <Text style={styles.heading}>{t(words.dueBy)}</Text>
      <View style={styles.chipRow}>
        {dueChoices.map((choice) => {
          const selected = dueAt === choice.at;
          return (
            <Pressable
              key={choice.at}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => setDueAt(selected ? null : choice.at)}
              style={[styles.chip, selected && styles.chipOn]}
            >
              <Text style={[styles.chipText, selected && styles.chipTextOn]}>
                {dateChipLabel(choice.label)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {noteOpen ? (
        <TextInput
          value={note}
          onChangeText={setNote}
          placeholder={t(words.noteForThemShort)}
          placeholderTextColor={colors.textMuted}
          maxLength={DAILY_WORK_ASSIGN_NOTE_MAX}
          multiline
          style={styles.noteInput}
          accessibilityLabel={t(words.noteLabel)}
        />
      ) : (
        <Button label={t(words.addNote)} variant="text" onPress={() => setNoteOpen(true)} />
      )}

      <View style={styles.actions}>
        {item.assignee ? (
          <Button
            label={t(words.takeOff)}
            variant="outline"
            busy={assign.isPending}
            onPress={() => assign.mutate({ person: null })}
          />
        ) : null}
        <Button label={t(words.back)} variant="text" onPress={onBack} />
      </View>
    </View>
  );
}

function EscalateForm({
  item,
  branchId,
  onDone,
  onBack,
}: {
  item: DailyWorkItem;
  branchId: string;
  onDone: (message: string) => void;
  onBack: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const changed = useWorkChanged(branchId, item.id);
  const escalate = useMutation({
    mutationFn: () => escalateWork(api, branchId, item, reason),
    onSuccess: () => {
      changed();
      onDone(t(words.escalated));
    },
    onError: (failure) => {
      if (isConflict(failure)) {
        changed();
        onDone(
          failure instanceof Error && failure.message ? failure.message : conflictMessage(),
        );
        return;
      }
      setError(failure instanceof Error ? failure.message : t(words.escalateFailed));
    },
  });

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>{t(words.escalate)}</Text>
      <Text style={styles.muted}>{t(words.escalateNote)}</Text>
      <TextInput
        value={reason}
        onChangeText={setReason}
        placeholder={t(words.escalatePlaceholder)}
        placeholderTextColor={colors.textMuted}
        maxLength={ESCALATE_REASON_MAX}
        multiline
        style={styles.input}
        accessibilityLabel={t(words.reason)}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <View style={styles.actions}>
        <Button
          label={t(words.escalate)}
          busy={escalate.isPending}
          disabled={reason.trim().length === 0}
          onPress={() => {
            setError(null);
            escalate.mutate();
          }}
        />
        <Button label={t(words.back)} variant="text" onPress={onBack} />
      </View>
    </View>
  );
}

/**
 * Phase 3b: the branch asked for stock says no. The reason goes to whoever asked, so it is
 * required, as on the web.
 */
function DeclineForm({
  item,
  branchId,
  onDone,
  onBack,
}: {
  item: DailyWorkItem;
  branchId: string;
  onDone: (message: string) => void;
  onBack: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const changed = useWorkChanged(branchId, item.id);
  const queryClient = useQueryClient();
  const decline = useMutation({
    mutationFn: () => declineStockRequest(api, branchId, entityIdOf(item.id), reason),
    onSuccess: (request) => {
      changed();
      void queryClient.invalidateQueries({ queryKey: ["stock-requests"] });
      onDone(t(words.declined, { branch: request.toBranch.name }));
    },
    onError: (failure) =>
      setError(
        failure instanceof Error && failure.message ? failure.message : t(words.declineFailed),
      ),
  });

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>{t(words.decline)}</Text>
      <Text style={styles.muted}>{t(words.declineNote)}</Text>
      <TextInput
        value={reason}
        onChangeText={setReason}
        placeholder={t(words.declinePlaceholder)}
        placeholderTextColor={colors.textMuted}
        maxLength={STOCK_REQUEST_TEXT_MAX}
        multiline
        style={styles.input}
        accessibilityLabel={t(words.reason)}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <View style={styles.actions}>
        <Button
          label={t(words.decline)}
          busy={decline.isPending}
          disabled={reason.trim().length === 0}
          onPress={() => {
            setError(null);
            decline.mutate();
          }}
        />
        <Button label={t(words.back)} variant="text" onPress={onBack} />
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors, palette }) => ({
  scroll: { maxHeight: 560 },
  title: { fontSize: 20, fontWeight: "700", color: colors.text },
  reference: { fontFamily: "monospace", fontSize: 13, color: colors.textMuted, marginTop: 2 },
  message: {
    marginTop: 12,
    padding: 12,
    borderRadius: 12,
    backgroundColor: palette.accentSoft,
    color: colors.accent,
    fontSize: 14,
    fontWeight: "600",
  },
  section: { gap: 10, marginTop: 12 },
  body: { fontSize: 15, color: colors.text, lineHeight: 22 },
  fact: { flexDirection: "row", alignItems: "center", gap: 8 },
  factText: { flex: 1, fontSize: 14, color: colors.text },
  heading: { fontSize: 15, fontWeight: "700", color: colors.text, marginTop: 8 },
  muted: { fontSize: 14, color: colors.textMuted, lineHeight: 20 },
  historyLine: { fontSize: 14, color: colors.text, lineHeight: 20 },
  actions: { gap: 10, marginTop: 8 },
  webLink: { alignItems: "center", paddingVertical: 8 },
  person: {
    minHeight: 56,
    borderRadius: 12,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.line,
  },
  personCurrent: { backgroundColor: palette.accentSoft, borderColor: palette.accentSoft },
  personText: { flex: 1 },
  personName: { fontSize: 16, fontWeight: "600", color: colors.text },
  dim: { color: colors.textMuted },
  error: { fontSize: 14, color: palette.danger, lineHeight: 20 },
  search: {
    minHeight: 44,
    borderWidth: 1,
    borderColor: palette.field,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: 16,
    color: colors.text,
  },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.line,
    justifyContent: "center",
  },
  chipOn: { backgroundColor: palette.accentSoft, borderColor: colors.accent },
  chipText: { fontSize: 14, color: colors.text },
  chipTextOn: { color: colors.accent, fontWeight: "600" },
  noteInput: {
    minHeight: 64,
    borderWidth: 1,
    borderColor: palette.field,
    borderRadius: 12,
    padding: 12,
    fontSize: 16,
    color: colors.text,
    textAlignVertical: "top",
  },
  input: {
    minHeight: 96,
    borderWidth: 1,
    borderColor: palette.field,
    borderRadius: 12,
    padding: 12,
    fontSize: 16,
    color: colors.text,
    textAlignVertical: "top",
  },
}));
