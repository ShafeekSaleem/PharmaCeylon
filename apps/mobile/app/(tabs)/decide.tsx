import { Feather } from "@expo/vector-icons";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api, connection, isNetworkError, myPermissionsQuery, useConnection } from "../../src/api";
import { decidedStore } from "../../src/approvals/decided";
import {
  createApprovalIds,
  isDecisionKind,
  KIND_WORDS,
  type LoadedDecision,
  loadDecision,
  NoLongerWaitingError,
  type DecisionTarget,
  SEND_BACK_QUESTION_MAX,
  sendBackPrompt,
} from "../../src/approvals/decisions";
import {
  decisionErrorMessage,
  mayApproveOwn,
  REJECT_REASON_MAX,
  REJECT_REASONS,
  type RejectChoice,
  rejectReasonText,
  shouldReload,
  waitingText,
} from "../../src/approvals/presentation";
import { checkWithPhone } from "../../src/auth/phone-lock";
import { useBlockScreenshots } from "../../src/privacy/screen-capture";
import { useScope } from "../../src/scope";
import { makeStyles, useTheme } from "../../src/theme";
import { BottomSheet } from "../../src/ui/BottomSheet";
import { Button } from "../../src/ui/Button";
import { useCardStyle, LoadProblem, useNow, WebLink } from "../../src/ui/bits";
import { clockText } from "../../src/ui/format";
import { buzz } from "../../src/ui/haptics";

/** One approval id per document version for the life of the app, as on the web. */
const approvalIdFor = createApprovalIds(randomUUID);

type Outcome = { kind: "approved" | "rejected" | "sent back"; message: string };

function param(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

/**
 * One decision (M2 #398 Phase 3), opened from Work or an alert: the document read fresh
 * from its module, Approve after the phone's own check (D2), and Reject with a reason. Both need
 * a connection, and the server checks permission, self-approval and staleness again.
 */
export default function DecideScreen() {
  // Approval screens show amounts and names; keep them out of screenshots (Phase 4).
  useBlockScreenshots("decide");
  const params = useLocalSearchParams<{ kind: string; id: string; branch: string; who?: string }>();
  const kind = param(params.kind);
  const target: DecisionTarget | null = isDecisionKind(kind)
    ? { kind, entityId: param(params.id), branchId: param(params.branch) }
    : null;

  if (!target || !target.entityId || !target.branchId) {
    return (
      <Frame title="Approval">
        <LoadProblem message="This approval link is incomplete." onRetry={goBack} />
      </Frame>
    );
  }
  return (
    <Decision
      key={`${target.kind}:${target.entityId}`}
      target={target}
      who={param(params.who) || null}
    />
  );
}

/** Items shown before "Show all", so the decision buttons stay near the top. */
const FIRST_LINES = 8;

/** Every item of the document (Dec 14 review): a long order opens fully on the phone. */
function ItemLines({ lines }: { lines: string[] }) {
  const styles = useStyles();
  const [all, setAll] = useState(false);
  const shown = all ? lines : lines.slice(0, FIRST_LINES);
  return (
    <Section title={`Items (${lines.length})`}>
      {shown.map((line, index) => (
        <Text key={`${index}-${line}`} style={styles.line}>
          {line}
        </Text>
      ))}
      {lines.length > FIRST_LINES ? (
        <Pressable
          accessibilityRole="button"
          style={styles.moreLines}
          onPress={() => setAll((open) => !open)}
        >
          <Text style={styles.moreLinesText}>
            {all ? "Show fewer" : `Show all ${lines.length} items`}
          </Text>
        </Pressable>
      ) : null}
    </Section>
  );
}

function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace("/daily-work");
}

function Decision({ target, who }: { target: DecisionTarget; who: string | null }) {
  const cardStyle = useCardStyle();
  const styles = useStyles();
  const { colors, tones } = useTheme();
  const queryClient = useQueryClient();
  const { me } = useScope();
  const now = useNow();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [sendingBack, setSendingBack] = useState(false);
  const words = KIND_WORDS[target.kind];

  const decision = useQuery({
    queryKey: ["decision", target.kind, target.entityId, target.branchId],
    queryFn: ({ signal }) => loadDecision({ client: api, approvalIdFor }, target, signal),
    // A decision is always read fresh; nothing is kept for offline beyond this screen.
    gcTime: 0,
    retry: (count, error) => !(error instanceof NoLongerWaitingError) && count < 1,
    enabled: outcome === null,
  });
  const permissions = useQuery(myPermissionsQuery(api, target.branchId));

  const data = decision.data;
  // Phase 0: Approve and Reject turn off as soon as the phone knows it can't reach the server,
  // not only after a read fails.
  const unreachable = useConnection(connection) === "offline";
  const offline = unreachable || isNetworkError(decision.error);
  const ownBlocked =
    data !== undefined &&
    (data.selfBlocked === true ||
      !mayApproveOwn(me?.id, data.raisedBy.id, permissions.data?.canSelfApprove ?? false));

  function decided(next: Outcome, loaded: LoadedDecision) {
    decidedStore.add({
      entityId: loaded.entityId,
      kind: loaded.kind,
      subject: loaded.subject,
      outcome: next.kind,
    });
    setOutcome(next);
    setProblem(null);
    // A short buzz once the server has taken the decision (Dec 16, option 3).
    buzz(next.kind === "approved" ? "approved" : "rejected");
    void queryClient.invalidateQueries({ queryKey: ["daily-work"] });
    void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    void queryClient.invalidateQueries({ queryKey: ["today"] });
  }

  function failed(error: unknown) {
    setProblem(decisionErrorMessage(error));
    if (shouldReload(error) || error instanceof NoLongerWaitingError) void decision.refetch();
  }

  const approve = useMutation({
    mutationFn: (loaded: LoadedDecision) => loaded.approve(),
    onSuccess: (message, loaded) => decided({ kind: "approved", message }, loaded),
    onError: failed,
  });
  const reject = useMutation({
    mutationFn: ({ loaded, reason }: { loaded: LoadedDecision; reason: string | null }) =>
      loaded.reject(reason),
    onSuccess: (message, { loaded }) => {
      setRejecting(false);
      decided({ kind: "rejected", message }, loaded);
    },
    onError: (error) => {
      setRejecting(false);
      failed(error);
    },
  });

  const sendBack = useMutation({
    mutationFn: ({ loaded, question }: { loaded: LoadedDecision; question: string }) => {
      if (!loaded.sendBack) throw new Error("This can't be sent back from the phone.");
      return loaded.sendBack(question);
    },
    onSuccess: (message, { loaded }) => {
      setSendingBack(false);
      decided({ kind: "sent back", message }, loaded);
    },
    onError: (error) => {
      setSendingBack(false);
      failed(error);
    },
  });

  async function onApprove(loaded: LoadedDecision) {
    setProblem(null);
    setChecking(true);
    // One quick look first, so a lost connection shows before the fingerprint, not after it.
    if (!(await connection.check())) {
      setChecking(false);
      return;
    }
    const check = await checkWithPhone(`Approve ${loaded.subject}`);
    setChecking(false);
    if (!check.ok) {
      if (check.reason !== "cancelled") setProblem(check.message);
      return;
    }
    approve.mutate(loaded);
  }

  const busy = checking || approve.isPending || reject.isPending || sendBack.isPending;
  const title = data?.reference ?? words.label;

  return (
    <Frame
      title={data?.subject.startsWith("Write-off") ? "Write-off" : words.label}
      reference={data?.reference ?? null}
      footer={
        outcome ? (
          <Button label="Back to work" onPress={goBack} />
        ) : data && (data.canReject || (!ownBlocked && !data.waitsOnWeb)) ? (
          <Footer
            data={data}
            offline={offline}
            ownBlocked={ownBlocked}
            busy={busy}
            approving={checking || approve.isPending}
            onApprove={() => void onApprove(data)}
            onReject={() => {
              setProblem(null);
              setRejecting(true);
            }}
            onSendBack={() => {
              setProblem(null);
              setSendingBack(true);
            }}
          />
        ) : null
      }
    >
      {outcome ? <StatusBanner outcome={outcome} /> : null}
      {offline ? (
        <View style={styles.offline}>
          <Feather name="wifi-off" size={18} color={tones.warnInk} />
          <Text style={styles.offlineText}>Offline. Approving needs a connection.</Text>
        </View>
      ) : null}
      {problem ? <Text style={styles.problem}>{problem}</Text> : null}

      {decision.isPending && !outcome ? (
        <ActivityIndicator color={colors.accent} style={styles.loading} />
      ) : !data ? (
        outcome ? null : decision.error instanceof NoLongerWaitingError ? (
          <View style={[cardStyle, styles.card]}>
            <Text style={styles.body}>{decision.error.message}</Text>
            <Button label="Back to work" variant="outline" onPress={goBack} />
          </View>
        ) : (
          <LoadProblem
            message={
              offline
                ? "No connection. This approval is read fresh, so it needs a connection to open."
                : decisionErrorMessage(decision.error)
            }
            onRetry={() => void decision.refetch()}
          />
        )
      ) : (
        <Details
          data={data}
          who={who}
          now={now}
          title={title}
          ownBlocked={ownBlocked}
          decided={outcome !== null}
        />
      )}

      <RejectSheet
        visible={rejecting}
        data={data ?? null}
        who={data?.raisedBy.name ?? who}
        busy={reject.isPending}
        offline={offline}
        onClose={() => setRejecting(false)}
        onReject={(reason) => {
          if (!data) return;
          // The sheet stays open with the reason in it if the connection is gone.
          void connection.check().then((reachable) => {
            if (reachable) reject.mutate({ loaded: data, reason });
          });
        }}
      />

      <SendBackSheet
        visible={sendingBack}
        data={data ?? null}
        who={data?.raisedBy.name ?? who}
        busy={sendBack.isPending}
        offline={offline}
        onClose={() => setSendingBack(false)}
        onSendBack={(question) => {
          if (!data) return;
          // Same as Reject: the question stays in the sheet if the connection is gone.
          void connection.check().then((reachable) => {
            if (reachable) sendBack.mutate({ loaded: data, question });
          });
        }}
      />
    </Frame>
  );
}

function Frame({
  title,
  reference = null,
  footer = null,
  children,
}: {
  title: string;
  reference?: string | null;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.root}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={goBack}
          style={styles.back}
        >
          <Feather name="arrow-left" size={24} color={colors.text} />
        </Pressable>
        <View style={styles.headerTitles}>
          <Text style={styles.headerTitle} accessibilityRole="header">
            {title}
          </Text>
          {reference ? <Text style={styles.reference}>{reference}</Text> : null}
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.content}>{children}</ScrollView>
      {footer ? (
        <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>{footer}</View>
      ) : null}
    </View>
  );
}

function StatusBanner({ outcome }: { outcome: Outcome }) {
  const styles = useStyles();
  const { colors, palette, tones } = useTheme();
  const approved = outcome.kind === "approved";
  const sentBack = outcome.kind === "sent back";
  const ink = approved ? palette.success : sentBack ? colors.text : tones.dangerInk;
  return (
    <View
      style={[
        styles.banner,
        approved ? styles.bannerOk : sentBack ? styles.bannerSentBack : styles.bannerNo,
      ]}
    >
      <Feather
        name={approved ? "check-circle" : sentBack ? "corner-up-left" : "x-circle"}
        size={20}
        color={ink}
      />
      <Text style={[styles.bannerText, { color: ink }]}>{outcome.message}</Text>
    </View>
  );
}

function Details({
  data,
  who,
  now,
  title,
  ownBlocked,
  decided,
}: {
  data: LoadedDecision;
  who: string | null;
  now: number;
  title: string;
  ownBlocked: boolean;
  decided: boolean;
}) {
  const cardStyle = useCardStyle();
  const styles = useStyles();
  const { colors } = useTheme();
  const words = KIND_WORDS[data.kind];
  const raisedBy = data.raisedBy.name ?? who;
  const waited = data.raisedAt ? waitingText(data.raisedAt, now) : null;

  return (
    <>
      <View style={[cardStyle, styles.card]}>
        <View style={styles.pillRow}>
          <View style={styles.kindPill}>
            <Feather name={words.icon} size={14} color={colors.accent} />
            <Text style={styles.kindPillText}>{words.label}</Text>
          </View>
          {waited && !decided ? (
            <Text style={[styles.muted, waited.long && styles.longWait]}>{waited.text}</Text>
          ) : null}
        </View>
        {data.amount ? (
          <>
            <Text style={styles.amountLabel}>{data.amount.label}</Text>
            <Text
              style={styles.amount}
              accessibilityLabel={`${data.amount.label} ${data.amount.value}`}
            >
              {data.amount.value}
            </Text>
          </>
        ) : (
          <Text style={styles.subject}>{data.subject}</Text>
        )}
        {raisedBy ? (
          <Text style={styles.muted}>
            Raised by {raisedBy}
            {data.raisedAt ? ` · ${clockText(new Date(data.raisedAt).getTime(), now)}` : ""}
          </Text>
        ) : null}
      </View>

      {data.reason ? (
        <Section title="Reason">
          <Text style={styles.body}>{data.reason}</Text>
        </Section>
      ) : null}

      {data.lines.length ? <ItemLines lines={data.lines} /> : null}

      {data.facts.length || !decided ? (
        <Section title="Details">
          {data.facts.map((fact) => (
            <View key={fact.label} style={styles.fact}>
              <Text style={styles.factLabel}>{fact.label}</Text>
              <Text style={styles.factValue}>{fact.value}</Text>
            </View>
          ))}
          {!decided ? <Text style={styles.next}>{data.next}</Text> : null}
        </Section>
      ) : null}

      {!decided ? (
        <View style={styles.notes}>
          {ownBlocked ? (
            <Note
              icon="user-x"
              text={
                data.kind === "stocktake.approve"
                  ? "You counted this, so someone else has to approve it."
                  : "You raised this, so someone else has to approve it."
              }
            />
          ) : data.waitsOnWeb ? (
            <Note icon="monitor" text={data.waitsOnWeb} />
          ) : raisedBy ? (
            <Note icon="users" text="Someone else raised this, so you can decide it." />
          ) : null}
          {data.changedAt ? (
            <Note
              icon="clock"
              text={`Last changed ${clockText(new Date(data.changedAt).getTime(), now)}. If it changes before you decide, you'll be asked to look again.`}
            />
          ) : (
            <Note
              icon="clock"
              text="If this changes before you decide, you'll be asked to look again."
            />
          )}
        </View>
      ) : null}

      <View style={styles.webLink}>
        <WebLink path={data.href} label={`Open ${title} on the web`} />
      </View>
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Note({
  icon,
  text,
}: {
  icon: React.ComponentProps<typeof Feather>["name"];
  text: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.note}>
      <Feather name={icon} size={16} color={colors.textMuted} />
      <Text style={styles.noteText}>{text}</Text>
    </View>
  );
}

function Footer({
  data,
  offline,
  ownBlocked,
  busy,
  approving,
  onApprove,
  onReject,
  onSendBack,
}: {
  data: LoadedDecision;
  offline: boolean;
  ownBlocked: boolean;
  busy: boolean;
  approving: boolean;
  onApprove: () => void;
  onReject: () => void;
  onSendBack: () => void;
}) {
  const styles = useStyles();
  // Send back follows the same rules as Approve: not on your own when you may not approve it.
  const canSendBack = Boolean(data.sendBack) && !ownBlocked && !data.waitsOnWeb;
  return (
    <View style={styles.footerRow}>
      {canSendBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: offline || busy }}
          disabled={offline || busy}
          onPress={onSendBack}
          style={[styles.rejectButton, (offline || busy) && styles.dim]}
        >
          <Text style={styles.sendBackText}>Send back</Text>
        </Pressable>
      ) : null}
      {data.canReject ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: offline || busy }}
          disabled={offline || busy}
          onPress={onReject}
          style={[styles.rejectButton, (offline || busy) && styles.dim]}
        >
          <Text style={styles.rejectText}>Reject</Text>
        </Pressable>
      ) : null}
      {ownBlocked || data.waitsOnWeb ? null : (
        <View style={styles.approveWrap}>
          <Button label="Approve" busy={approving} disabled={offline || busy} onPress={onApprove} />
        </View>
      )}
    </View>
  );
}

function RejectSheet({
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
    <Text style={styles.sheetOffline}>No connection. Reject once you&apos;re back online.</Text>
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
          <Button label="Keep it waiting" variant="text" onPress={onClose} />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.sheet}>
      <Text style={styles.sheetTitle}>Reject this {noun}?</Text>
      <Text style={styles.muted}>
        {who ? `${who} will see your reason.` : "The person who raised it will see your reason."}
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
                {option}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder={choice === "Other" ? "Say why" : "Add a note (optional)"}
        placeholderTextColor={colors.textMuted}
        maxLength={REJECT_REASON_MAX}
        multiline
        style={styles.input}
        accessibilityLabel="Note"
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
            <Text style={styles.rejectFilledText}>Reject</Text>
          )}
        </Pressable>
        <Button label="Keep it waiting" variant="text" onPress={onClose} />
      </View>
    </View>
  );
}

function SendBackSheet({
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
      <Text style={styles.muted}>
        It goes back to them to change and send again. Nothing is rejected.
      </Text>
      <TextInput
        value={question}
        onChangeText={setQuestion}
        placeholder="Your question"
        placeholderTextColor={colors.textMuted}
        maxLength={SEND_BACK_QUESTION_MAX}
        multiline
        autoFocus
        style={styles.input}
        accessibilityLabel="Your question"
      />
      {offline ? (
        <Text style={styles.sheetOffline}>
          No connection. Send it back once you&apos;re back online.
        </Text>
      ) : null}
      <View style={styles.sheetActions}>
        <Button label="Send back" busy={busy} disabled={blocked} onPress={() => onSendBack(text)} />
        <Button label="Keep it waiting" variant="text" onPress={onClose} />
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors, palette, tones }) => ({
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
  headerTitle: { fontSize: 20, fontWeight: "700", color: colors.text },
  reference: { fontFamily: "monospace", fontSize: 14, color: colors.textMuted },
  content: { padding: 16, gap: 12 },
  loading: { marginTop: 48 },
  offline: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    backgroundColor: tones.warnBg,
    borderColor: tones.warnLine,
  },
  offlineText: { flex: 1, fontSize: 14, color: tones.warnInk, lineHeight: 20 },
  problem: {
    fontSize: 14,
    lineHeight: 20,
    color: tones.dangerInk,
    backgroundColor: tones.dangerBg,
    borderColor: tones.dangerLine,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  bannerOk: { backgroundColor: palette.successSoft, borderColor: palette.successLine },
  bannerNo: { backgroundColor: tones.dangerBg, borderColor: tones.dangerLine },
  bannerSentBack: { backgroundColor: colors.surface, borderColor: colors.line },
  bannerText: { flex: 1, fontSize: 15, fontWeight: "600", lineHeight: 21 },
  card: { gap: 6, marginTop: 0 },
  pillRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  kindPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: palette.accentSoft,
  },
  kindPillText: { fontSize: 13, fontWeight: "600", color: colors.accent },
  amountLabel: { fontSize: 13, color: colors.textMuted, marginTop: 6 },
  amount: { fontSize: 30, fontWeight: "700", color: colors.text },
  subject: { fontSize: 18, fontWeight: "600", color: colors.text, marginTop: 6 },
  muted: { fontSize: 14, color: colors.textMuted, lineHeight: 20 },
  longWait: { color: tones.warnInk, fontWeight: "500" },
  body: { fontSize: 15, color: colors.text, lineHeight: 22 },
  section: { gap: 6 },
  sectionTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  line: { fontSize: 15, color: colors.text, lineHeight: 22 },
  moreLines: { minHeight: 44, justifyContent: "center", marginTop: 4 },
  moreLinesText: { fontSize: 15, fontWeight: "600", color: colors.accent },
  fact: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  factLabel: { fontSize: 14, color: colors.textMuted },
  factValue: { flex: 1, fontSize: 14, color: colors.text, textAlign: "right" },
  next: { fontSize: 14, color: colors.text, lineHeight: 20, marginTop: 4 },
  notes: { gap: 8 },
  note: { flexDirection: "row", gap: 8, alignItems: "flex-start" },
  noteText: { flex: 1, fontSize: 13, color: colors.textMuted, lineHeight: 19 },
  webLink: { alignItems: "center", paddingVertical: 8 },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  footerRow: { flexDirection: "row", gap: 12 },
  approveWrap: { flex: 1 },
  rejectButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
  },
  rejectText: { fontSize: 16, fontWeight: "600", color: palette.danger },
  sendBackText: { fontSize: 16, fontWeight: "600", color: colors.text },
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
