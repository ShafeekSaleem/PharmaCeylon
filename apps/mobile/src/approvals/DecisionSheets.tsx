import { useState } from "react";
import { ActivityIndicator, Pressable, Text, TextInput, View } from "react-native";
import { t } from "../i18n/words";
import { makeStyles, useTheme } from "../theme";
import { BottomSheet } from "../ui/BottomSheet";
import { Button } from "../ui/Button";
import { decideWords as words } from "./decide.words";
import {
  KIND_WORDS,
  type LoadedDecision,
  SEND_BACK_QUESTION_MAX,
  sendBackPrompt,
} from "./decisions";
import {
  REJECT_REASON_MAX,
  REJECT_REASONS,
  type RejectChoice,
  rejectReasonLabel,
  rejectReasonText,
} from "./presentation";

/**
 * The decision screen's two sheets: Reject (a reason chip and a note, or a plain confirm for kinds
 * whose reject takes no reason) and Send back (a required question to whoever raised it).
 */

export function RejectSheet({
  visible,
  data,
  who,
  busy,
  offline,
  onClose,
  onReject,
}: {
  visible: boolean;
  data: LoadedDecision | null;
  who: string | null;
  busy: boolean;
  offline: boolean;
  onClose: () => void;
  onReject: (reason: string | null) => void;
}) {
  return (
    <BottomSheet visible={visible && data !== null} onClose={onClose}>
      {data && visible ? (
        <RejectForm
          data={data}
          who={who}
          busy={busy}
          offline={offline}
          onReject={onReject}
          onClose={onClose}
        />
      ) : null}
    </BottomSheet>
  );
}

function RejectForm({
  data,
  who,
  busy,
  offline,
  onReject,
  onClose,
}: {
  data: LoadedDecision;
  who: string | null;
  busy: boolean;
  offline: boolean;
  onReject: (reason: string | null) => void;
  onClose: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [choice, setChoice] = useState<RejectChoice | null>(null);
  const [note, setNote] = useState("");
  const reason = rejectReasonText(choice, note);
  const noun = KIND_WORDS[data.kind].noun;
  const confirm = data.rejectConfirm;
  // Phase 0: with no connection the sheet stays open and keeps the reason, but can't send.
  const blocked = busy || offline;
  const offlineLine = offline ? (
    <Text style={styles.sheetOffline}>{t(words.rejectOffline)}</Text>
  ) : null;

  if (confirm) {
    return (
      <View style={styles.sheet}>
        <Text style={styles.sheetTitle}>{confirm.title}</Text>
        <Text style={styles.muted}>{confirm.body}</Text>
        {offlineLine}
        <View style={styles.sheetActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: blocked }}
            disabled={blocked}
            onPress={() => onReject(null)}
            style={[styles.rejectFilled, blocked && styles.dim]}
          >
            {busy ? (
              <ActivityIndicator color={colors.accentInk} />
            ) : (
              <Text style={styles.rejectFilledText}>{confirm.action}</Text>
            )}
          </Pressable>
          <Button label={t(words.keepWaiting)} variant="text" onPress={onClose} />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.sheet}>
      <Text style={styles.sheetTitle}>{t(words.rejectThis, { noun })}</Text>
      <Text style={styles.muted}>
        {who ? t(words.whoSeesReason, { name: who }) : t(words.raiserSeesReason)}
      </Text>
      <View style={styles.reasons}>
        {REJECT_REASONS.map((option) => {
          const selected = choice === option;
          return (
            <Pressable
              key={option}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => setChoice(option)}
              style={[styles.reason, selected && styles.reasonSelected]}
            >
              <Text style={[styles.reasonText, selected && styles.reasonTextSelected]}>
                {rejectReasonLabel(option)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder={choice === "Other" ? t(words.sayWhy) : t(words.addNote)}
        placeholderTextColor={colors.textMuted}
        maxLength={REJECT_REASON_MAX}
        multiline
        style={styles.input}
        accessibilityLabel={t(words.note)}
      />
      {offlineLine}
      <View style={styles.sheetActions}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: !reason || blocked }}
          disabled={!reason || blocked}
          onPress={() => onReject(reason)}
          style={[styles.rejectFilled, (!reason || blocked) && styles.dim]}
        >
          {busy ? (
            <ActivityIndicator color={colors.accentInk} />
          ) : (
            <Text style={styles.rejectFilledText}>{t(words.reject)}</Text>
          )}
        </Pressable>
        <Button label={t(words.keepWaiting)} variant="text" onPress={onClose} />
      </View>
    </View>
  );
}

export function SendBackSheet({
  visible,
  data,
  who,
  busy,
  offline,
  onClose,
  onSendBack,
}: {
  visible: boolean;
  data: LoadedDecision | null;
  who: string | null;
  busy: boolean;
  offline: boolean;
  onClose: () => void;
  onSendBack: (question: string) => void;
}) {
  return (
    <BottomSheet visible={visible && data !== null} onClose={onClose}>
      {data && visible ? (
        <SendBackForm
          who={who}
          busy={busy}
          offline={offline}
          onSendBack={onSendBack}
          onClose={onClose}
        />
      ) : null}
    </BottomSheet>
  );
}

/**
 * Phone Phase 2: a third choice beside Approve and Reject. The document goes back to whoever
 * raised it with a required question; the question shows only inside the app and the web.
 */
function SendBackForm({
  who,
  busy,
  offline,
  onSendBack,
  onClose,
}: {
  who: string | null;
  busy: boolean;
  offline: boolean;
  onSendBack: (question: string) => void;
  onClose: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [question, setQuestion] = useState("");
  const text = question.trim();
  const blocked = busy || offline || !text;
  return (
    <View style={styles.sheet}>
      <Text style={styles.sheetTitle}>{sendBackPrompt(who)}</Text>
      <Text style={styles.muted}>{t(words.sendBackNote)}</Text>
      <TextInput
        value={question}
        onChangeText={setQuestion}
        placeholder={t(words.yourQuestion)}
        placeholderTextColor={colors.textMuted}
        maxLength={SEND_BACK_QUESTION_MAX}
        multiline
        autoFocus
        style={styles.input}
        accessibilityLabel={t(words.yourQuestion)}
      />
      {offline ? <Text style={styles.sheetOffline}>{t(words.sendBackOffline)}</Text> : null}
      <View style={styles.sheetActions}>
        <Button
          label={t(words.sendBack)}
          busy={busy}
          disabled={blocked}
          onPress={() => onSendBack(text)}
        />
        <Button label={t(words.keepWaiting)} variant="text" onPress={onClose} />
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors, palette, tones }) => ({
  muted: { fontSize: 14, color: colors.textMuted, lineHeight: 20 },
  dim: { opacity: 0.5 },
  sheet: { gap: 12 },
  sheetTitle: { fontSize: 20, fontWeight: "700", color: colors.text },
  sheetOffline: { fontSize: 14, color: tones.warnInk, lineHeight: 20 },
  reasons: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  reason: {
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.line,
    justifyContent: "center",
  },
  reasonSelected: { backgroundColor: palette.dangerSoft, borderColor: tones.dangerLine },
  reasonText: { fontSize: 14, color: colors.text },
  reasonTextSelected: { color: tones.dangerInk, fontWeight: "600" },
  input: {
    minHeight: 80,
    borderWidth: 1,
    borderColor: palette.field,
    borderRadius: 12,
    padding: 12,
    fontSize: 16,
    color: colors.text,
    textAlignVertical: "top",
  },
  sheetActions: { gap: 8 },
  rejectFilled: {
    minHeight: 48,
    borderRadius: 24,
    backgroundColor: palette.danger,
    alignItems: "center",
    justifyContent: "center",
  },
  rejectFilledText: { fontSize: 16, fontWeight: "600", color: colors.accentInk },
}));
