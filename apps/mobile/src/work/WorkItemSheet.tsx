import { Feather } from "@expo/vector-icons";
import type { DailyWorkItem } from "@pharmaceylon/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { api } from "../api";
import {
  assignWork,
  ESCALATE_REASON_MAX,
  escalateWork,
  isConflict,
  workAssigneesQuery,
  workHistoryQuery,
} from "../api/dashboard";
import { makeStyles, useTheme } from "../theme";
import { BottomSheet } from "../ui/BottomSheet";
import { Button } from "../ui/Button";
import { WebLink } from "../ui/bits";
import { clockText } from "../ui/format";
import { canEscalate, historyLine, ineligibleReason } from "./presentation";

type Mode = "details" | "assign" | "escalate";

const CONFLICT_MESSAGE = "Someone changed this task just now. The list has been refreshed.";

/**
 * One task, opened from Daily work (M2 #398 Phase 2): what it is, who has it, what happened to
 * it, and the two things the phone can do: assign it (owners and managers, `canAssign`) or
 * escalate it. The step itself is done on the web or at the counter, never here (D6).
 */
export function WorkItemSheet({
  item,
  branchId,
  initialMode = "details",
  onClose,
}: {
  item: DailyWorkItem | null;
  branchId: string;
  initialMode?: Mode;
  onClose: () => void;
}) {
  return (
    <BottomSheet visible={item !== null} onClose={onClose}>
      {item ? (
        <SheetContent
          key={`${item.id}:${initialMode}`}
          item={item}
          branchId={branchId}
          initialMode={initialMode}
        />
      ) : null}
    </BottomSheet>
  );
}

function SheetContent({
  item,
  branchId,
  initialMode,
}: {
  item: DailyWorkItem;
  branchId: string;
  initialMode: Mode;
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
        <Details item={item} branchId={branchId} onMode={setMode} />
      ) : mode === "assign" ? (
        <AssignPicker
          item={item}
          branchId={branchId}
          onDone={done}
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
  onMode,
}: {
  item: DailyWorkItem;
  branchId: string;
  onMode: (mode: Mode) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const history = useQuery(workHistoryQuery(api, branchId, item.id));
  const urgentReason = item.priorityOverride?.level === 0 ? item.priorityOverride.reason : null;

  return (
    <View style={styles.section}>
      {item.detail ? <Text style={styles.body}>{item.detail}</Text> : null}
      {item.branchName ? <Fact icon="map-pin" text={item.branchName} /> : null}
      <Fact
        icon="user"
        text={item.assignee ? `Assigned to ${item.assignee.name}` : "Not assigned to anyone"}
      />
      {urgentReason ? <Fact icon="alert-triangle" text={`Urgent: ${urgentReason}`} /> : null}
      {item.where === "counter" ? (
        <Fact icon="monitor" text="Done at the counter, in PharmaCeylon POS." />
      ) : null}

      <Text style={styles.heading}>History</Text>
      {history.isPending ? (
        <ActivityIndicator color={colors.accent} />
      ) : history.error ? (
        <Text style={styles.muted}>History couldn&apos;t load.</Text>
      ) : history.data.length === 0 ? (
        <Text style={styles.muted}>No changes yet.</Text>
      ) : (
        history.data.map((entry) => (
          <Text key={`${entry.at}-${entry.eventName}`} style={styles.historyLine}>
            {clockText(new Date(entry.at).getTime())} · {historyLine(entry)}
          </Text>
        ))
      )}

      <View style={styles.actions}>
        {item.canAssign && item.where !== "counter" ? (
          <Button label="Assign" onPress={() => onMode("assign")} />
        ) : null}
        {canEscalate(item) ? (
          <Button label="Escalate" variant="outline" onPress={() => onMode("escalate")} />
        ) : null}
        <View style={styles.webLink}>
          <WebLink path={item.href} label={`${item.action || "Open"} on the web`} />
        </View>
      </View>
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

function AssignPicker({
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
  const candidates = useQuery(workAssigneesQuery(api, branchId, item.id));
  const changed = useWorkChanged(branchId, item.id);
  const [error, setError] = useState<string | null>(null);
  const assign = useMutation({
    mutationFn: (person: { id: string; name: string } | null) =>
      assignWork(api, branchId, item, person?.id ?? null),
    onSuccess: (_, person) => {
      changed();
      onDone(person ? `Assigned to ${person.name}.` : "No longer assigned to anyone.");
    },
    onError: (failure) => {
      if (isConflict(failure)) {
        changed();
        onDone(CONFLICT_MESSAGE);
        return;
      }
      setError(failure instanceof Error ? failure.message : "Couldn't assign this task.");
    },
  });

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Assign to</Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {candidates.isPending ? (
        <ActivityIndicator color={colors.accent} />
      ) : candidates.error ? (
        <Text style={styles.error}>
          {candidates.error instanceof Error ? candidates.error.message : "Couldn't load people."}
        </Text>
      ) : (
        candidates.data.map((person) => {
          const current = item.assignee?.id === person.id;
          const why = person.eligible ? null : ineligibleReason(person.reason);
          return (
            <Pressable
              key={person.id}
              accessibilityRole="button"
              accessibilityState={{ disabled: !person.eligible || assign.isPending }}
              disabled={!person.eligible || current || assign.isPending}
              onPress={() => assign.mutate({ id: person.id, name: person.name })}
              style={[styles.person, current && styles.personCurrent]}
            >
              <View style={styles.personText}>
                <Text style={[styles.personName, !person.eligible && styles.dim]}>
                  {person.name}
                </Text>
                <Text style={styles.muted}>{why ?? person.role}</Text>
              </View>
              {current ? <Feather name="check" size={20} color={colors.accent} /> : null}
            </Pressable>
          );
        })
      )}
      <View style={styles.actions}>
        {item.assignee ? (
          <Button
            label="Take off"
            variant="outline"
            busy={assign.isPending}
            onPress={() => assign.mutate(null)}
          />
        ) : null}
        <Button label="Back" variant="text" onPress={onBack} />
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
      onDone("Escalated. The branch's managers have been told.");
    },
    onError: (failure) => {
      if (isConflict(failure)) {
        changed();
        onDone(failure instanceof Error && failure.message ? failure.message : CONFLICT_MESSAGE);
        return;
      }
      setError(failure instanceof Error ? failure.message : "Couldn't escalate this task.");
    },
  });

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Escalate</Text>
      <Text style={styles.muted}>
        The task is marked urgent and the branch&apos;s managers get an alert with your reason.
      </Text>
      <TextInput
        value={reason}
        onChangeText={setReason}
        placeholder="Why does this need attention?"
        placeholderTextColor={colors.textMuted}
        maxLength={ESCALATE_REASON_MAX}
        multiline
        style={styles.input}
        accessibilityLabel="Reason"
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <View style={styles.actions}>
        <Button
          label="Escalate"
          busy={escalate.isPending}
          disabled={reason.trim().length === 0}
          onPress={() => {
            setError(null);
            escalate.mutate();
          }}
        />
        <Button label="Back" variant="text" onPress={onBack} />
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
